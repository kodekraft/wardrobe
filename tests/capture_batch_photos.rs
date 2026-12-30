use app::models::{CaptureBatch, Photo, User};
use laravel::http::client::Attachment;
use laravel::storage;
use laravel::stream::TryStreamExt;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_owner_stores_five_shots_and_reads_them_back_in_order(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    for position in [3, 1, 5, 2, 4] {
        upload(&app, &user, &batch, &key(position), position)
            .await
            .assert_created()
            .assert_json_path("position", position)
            .assert_json_missing_path("path");
    }

    app.get(format!("/capture-batches/{}", batch.id))
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("CaptureBatches/Show")
        .equals("batch.id", batch.id)
        .has_count("photos", 5)
        .equals("photos.0.position", 1)
        .equals("photos.1.position", 2)
        .equals("photos.2.position", 3)
        .equals("photos.3.position", 4)
        .equals("photos.4.position", 5)
        .equals("photos.0.client_key", key(1))
        .missing("photos.0.path");

    let first = first_photo(&batch).await?;

    let image = app
        .get(format!("/capture-batches/{}/photos/{}", batch.id, first.client_key))
        .acting_as(&user)
        .await;
    image
        .assert_ok()
        .assert_header("content-type", "image/png")
        .assert_header_contains("cache-control", "private");
    assert!(image.bytes().starts_with(b"\x89PNG"));

    Ok(())
}

#[laravel::test]
async fn a_second_account_cannot_read_or_add_to_the_batch(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let batch = CaptureBatch::factory()
        .for_(CaptureBatch::user, &owner)
        .create()
        .await?;

    upload(&app, &owner, &batch, &key(1), 1).await.assert_created();
    let photo = first_photo(&batch).await?;

    app.get(format!("/capture-batches/{}", batch.id))
        .acting_as(&other)
        .await
        .assert_not_found();

    app.get(format!("/capture-batches/{}/photos/{}", batch.id, photo.client_key))
        .acting_as(&other)
        .await
        .assert_not_found();

    upload(&app, &other, &batch, &key(2), 2).await.assert_not_found();

    remove(&app, &other, &batch, &key(1)).await.assert_not_found();

    app.assert_database_count("photos", 1).await;

    Ok(())
}

#[laravel::test]
async fn a_photo_is_not_served_through_another_batch(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let owners_batch = CaptureBatch::factory()
        .for_(CaptureBatch::user, &owner)
        .create()
        .await?;
    let others_batch = CaptureBatch::factory()
        .for_(CaptureBatch::user, &other)
        .create()
        .await?;

    upload(&app, &owner, &owners_batch, &key(1), 1).await.assert_created();
    let photo = first_photo(&owners_batch).await?;

    app.get(format!(
        "/capture-batches/{}/photos/{}",
        others_batch.id, photo.client_key
    ))
    .acting_as(&other)
    .await
    .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn retrying_an_upload_with_the_same_key_does_not_duplicate_the_shot(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    let first = upload(&app, &user, &batch, &key(1), 1).await;
    first.assert_created();

    let retry = upload(&app, &user, &batch, &key(1), 1).await;
    retry.assert_ok();

    assert_eq!(first.json()["id"], retry.json()["id"]);
    app.assert_database_count("photos", 1).await;

    assert_eq!(stored_files(&batch).await?.len(), 1);

    Ok(())
}

#[laravel::test]
async fn a_different_shot_cannot_take_an_occupied_position(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, &key(1), 1).await.assert_created();

    upload(&app, &user, &batch, &key(2), 1)
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);

    app.assert_database_count("photos", 1).await;

    Ok(())
}

#[laravel::test]
async fn a_file_that_is_not_an_allowed_image_is_rejected(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    let svg = br#"<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>"#;

    for attachment in [
        Attachment::from_data(b"plain text renamed".to_vec(), "shot.jpg"),
        Attachment::from_data(svg.to_vec(), "shot.svg"),
    ] {
        app.post(format!("/capture-batches/{}/photos", batch.id))
            .acting_as(&user)
            .header("accept", "application/json")
            .attach("photo", attachment)
            .form([("client_key", key(1).as_str()), ("position", "1")])
            .await
            .assert_unprocessable()
            .assert_invalid(&["photo"]);
    }

    app.assert_database_count("photos", 0).await;

    Ok(())
}

#[laravel::test]
async fn an_upload_needs_a_valid_key_and_position(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    app.post(format!("/capture-batches/{}/photos", batch.id))
        .acting_as(&user)
        .header("accept", "application/json")
        .attach("photo", Attachment::fake_image("shot.png", 64, 48))
        .form([("client_key", "not-a-uuid"), ("position", "0")])
        .await
        .assert_unprocessable()
        .assert_invalid(&["client_key", "position"]);

    app.assert_database_count("photos", 0).await;

    Ok(())
}

#[laravel::test]
async fn guests_cannot_upload_photos(app: Application) -> laravel::Result<()> {
    let batch = CaptureBatch::factory().create().await?;

    app.post(format!("/capture-batches/{}/photos", batch.id))
        .header("accept", "application/json")
        .attach("photo", Attachment::fake_image("shot.png", 64, 48))
        .form([("client_key", key(1).as_str()), ("position", "1")])
        .await
        .assert_unauthorized();

    Ok(())
}

#[laravel::test]
async fn undoing_the_last_shot_removes_it_and_frees_its_position(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, &key(1), 1).await.assert_created();
    upload(&app, &user, &batch, &key(2), 2).await.assert_created();

    remove(&app, &user, &batch, &key(2)).await.assert_no_content();

    app.assert_database_count("photos", 1).await;
    app.assert_database_missing("photos", json!({ "client_key": key(2) }))
        .await;
    assert_eq!(stored_files(&batch).await?.len(), 1);

    upload(&app, &user, &batch, &key(3), 2)
        .await
        .assert_created()
        .assert_json_path("position", 2);

    app.get(format!("/capture-batches/{}", batch.id))
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .has_count("photos", 2)
        .equals("photos.0.client_key", key(1))
        .equals("photos.1.client_key", key(3));

    Ok(())
}

#[laravel::test]
async fn repeating_an_undo_is_harmless(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, &key(1), 1).await.assert_created();
    upload(&app, &user, &batch, &key(2), 2).await.assert_created();

    remove(&app, &user, &batch, &key(2)).await.assert_no_content();
    remove(&app, &user, &batch, &key(2)).await.assert_no_content();
    remove(&app, &user, &batch, &key(9)).await.assert_no_content();

    app.assert_database_count("photos", 1).await;
    app.assert_database_has("photos", json!({ "client_key": key(1), "position": 1 }))
        .await;

    Ok(())
}

#[laravel::test]
async fn a_photo_is_not_removed_through_another_batch(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let first = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;
    let second = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &first, &key(1), 1).await.assert_created();

    remove(&app, &user, &second, &key(1)).await.assert_no_content();

    app.assert_database_count("photos", 1).await;

    Ok(())
}

#[laravel::test]
async fn an_undo_needs_a_signed_in_owner_and_a_valid_key(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, &key(1), 1).await.assert_created();

    app.delete(format!("/capture-batches/{}/photos/{}", batch.id, key(1)))
        .header("accept", "application/json")
        .await
        .assert_unauthorized();

    app.delete(format!("/capture-batches/{}/photos/not-a-uuid", batch.id))
        .acting_as(&user)
        .header("accept", "application/json")
        .await
        .assert_not_found();

    app.assert_database_count("photos", 1).await;

    Ok(())
}

async fn upload(app: &Application, user: &User, batch: &CaptureBatch, client_key: &str, position: u32) -> TestResponse {
    let position = position.to_string();

    app.post(format!("/capture-batches/{}/photos", batch.id))
        .acting_as(user)
        .header("accept", "application/json")
        .attach("photo", Attachment::fake_image("shot.png", 64, 48))
        .form([("client_key", client_key), ("position", position.as_str())])
        .await
}

async fn remove(app: &Application, user: &User, batch: &CaptureBatch, client_key: &str) -> TestResponse {
    app.delete(format!("/capture-batches/{}/photos/{}", batch.id, client_key))
        .acting_as(user)
        .header("accept", "application/json")
        .await
}

async fn stored_files(batch: &CaptureBatch) -> laravel::Result<Vec<String>> {
    storage::disk("local")?
        .files(&format!("capture-batches/{}", batch.id))
        .try_collect()
        .await
}

async fn first_photo(batch: &CaptureBatch) -> laravel::Result<Photo> {
    batch
        .photos()
        .order_by(Photo::position)
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))
}

fn key(n: u32) -> String {
    format!("00000000-0000-4000-8000-{n:012}")
}
