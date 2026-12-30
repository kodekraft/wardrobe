use app::jobs::CatalogCaptureBatch;
use app::models::{CaptureBatch, User};
use laravel::http::client::Attachment;
use laravel::queue;
use laravel::storage;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;

#[laravel::test]
async fn sending_done_twice_queues_the_batch_once(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    for position in 1..=6 {
        upload(&app, &user, &batch, position).await.assert_created();
    }

    finish(&app, &user, &batch, 1..=6)
        .await
        .assert_ok()
        .assert_json_path("expected_photos", 6)
        .assert_json_missing_path("expected_client_keys");
    finish(&app, &user, &batch, 1..=6).await.assert_ok();

    queue.assert_pushed_times::<CatalogCaptureBatch>(1);
    queue.assert_pushed_where::<CatalogCaptureBatch>(|job| job.capture_batch_id == batch.id);

    let batch = batch.fresh().await?.expect("batch");
    assert!(batch.done_at.is_some());
    assert!(batch.completed_at.is_some());

    Ok(())
}

#[laravel::test]
async fn an_interrupted_shot_retried_after_done_queues_the_batch_once(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    for position in [1, 2, 3, 5, 6] {
        upload(&app, &user, &batch, position).await.assert_created();
    }

    finish(&app, &user, &batch, 1..=6).await.assert_ok();
    finish(&app, &user, &batch, 1..=6)
        .await
        .assert_ok()
        .assert_json_path("completed_at", serde_json::Value::Null);

    queue.assert_nothing_pushed();

    upload(&app, &user, &batch, 4).await.assert_created();
    upload(&app, &user, &batch, 4).await.assert_ok();
    finish(&app, &user, &batch, 1..=6).await.assert_ok();

    app.assert_database_count("photos", 6).await;
    queue.assert_pushed_times::<CatalogCaptureBatch>(1);

    Ok(())
}

#[laravel::test]
async fn done_with_missing_shots_queues_nothing(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    for position in 1..=4 {
        upload(&app, &user, &batch, position).await.assert_created();
    }

    finish(&app, &user, &batch, 1..=6)
        .await
        .assert_ok()
        .assert_json_path("expected_photos", 6)
        .assert_json_path("completed_at", serde_json::Value::Null);

    queue.assert_nothing_pushed();

    Ok(())
}

#[laravel::test]
async fn another_account_cannot_finish_the_batch(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let queue = queue::fake();
    let owner = User::factory().create().await?;
    let other = User::factory().create().await?;
    let batch = CaptureBatch::factory()
        .for_(CaptureBatch::user, &owner)
        .create()
        .await?;

    upload(&app, &owner, &batch, 1).await.assert_created();

    finish(&app, &other, &batch, 1..=1).await.assert_not_found();

    app.post(format!("/capture-batches/{}/completion", batch.id))
        .json(json!({ "client_keys": [key(1)] }))
        .await
        .assert_unauthorized();

    queue.assert_nothing_pushed();
    assert!(batch.fresh().await?.expect("batch").done_at.is_none());

    Ok(())
}

#[laravel::test]
async fn done_needs_a_list_of_distinct_shot_keys(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    for (client_keys, field) in [
        (json!([]), "client_keys"),
        (json!([key(1), key(1)]), "client_keys"),
        (json!(["not-a-uuid"]), "client_keys.0"),
    ] {
        app.post(format!("/capture-batches/{}/completion", batch.id))
            .acting_as(&user)
            .json(json!({ "client_keys": client_keys }))
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    queue.assert_nothing_pushed();
    assert!(batch.fresh().await?.expect("batch").done_at.is_none());

    Ok(())
}

#[laravel::test]
async fn done_must_list_every_shot_the_server_holds(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, 1).await.assert_created();
    upload(&app, &user, &batch, 2).await.assert_created();

    finish(&app, &user, &batch, 1..=1)
        .await
        .assert_unprocessable()
        .assert_invalid(&["client_keys"]);

    queue.assert_nothing_pushed();
    assert!(batch.fresh().await?.expect("batch").done_at.is_none());

    Ok(())
}

#[laravel::test]
async fn a_second_done_with_other_shots_is_rejected(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, 1).await.assert_created();

    finish(&app, &user, &batch, 1..=2).await.assert_ok();
    finish(&app, &user, &batch, 1..=3).await.assert_status(409);

    let batch = batch.fresh().await?.expect("batch");
    assert_eq!(batch.expected_photos, Some(2));
    queue.assert_nothing_pushed();

    Ok(())
}

#[laravel::test]
async fn after_done_only_declared_shots_are_accepted(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, 1).await.assert_created();
    finish(&app, &user, &batch, 1..=2).await.assert_ok();

    upload(&app, &user, &batch, 3).await.assert_status(409);
    upload(&app, &user, &batch, 2).await.assert_created();

    app.assert_database_count("photos", 2).await;
    queue.assert_pushed_times::<CatalogCaptureBatch>(1);

    Ok(())
}

#[laravel::test]
async fn a_complete_batch_rejects_new_shots_and_replays_saved_ones(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, 1).await.assert_created();
    upload(&app, &user, &batch, 2).await.assert_created();
    finish(&app, &user, &batch, 1..=2).await.assert_ok();

    upload(&app, &user, &batch, 3).await.assert_status(409);
    upload(&app, &user, &batch, 2)
        .await
        .assert_ok()
        .assert_json_path("client_key", key(2));

    app.assert_database_count("photos", 2).await;
    queue.assert_pushed_times::<CatalogCaptureBatch>(1);

    Ok(())
}

#[laravel::test]
async fn undo_after_done_keeps_declared_shots(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let _queue = queue::fake();
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, 1).await.assert_created();
    upload(&app, &user, &batch, 2).await.assert_created();
    finish(&app, &user, &batch, 1..=2).await.assert_ok();

    remove(&app, &user, &batch, 2).await.assert_status(409);
    remove(&app, &user, &batch, 9).await.assert_no_content();

    app.assert_database_count("photos", 2).await;

    Ok(())
}

#[laravel::test]
async fn a_complete_batch_becomes_ready_for_cataloging(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake("local")?;
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    upload(&app, &user, &batch, 1).await.assert_created();
    finish(&app, &user, &batch, 1..=1).await.assert_ok();

    let batch = batch.fresh().await?.expect("batch");
    assert!(batch.ready_for_cataloging_at.is_some());

    app.get("/capture-batches")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("batches.0.expected_photos", 1)
        .equals("batches.0.photos_count", 1)
        .missing("batches.0.expected_client_keys");

    Ok(())
}

async fn upload(app: &Application, user: &User, batch: &CaptureBatch, position: u32) -> TestResponse {
    let client_key = key(position);
    let position = position.to_string();

    app.post(format!("/capture-batches/{}/photos", batch.id))
        .acting_as(user)
        .header("accept", "application/json")
        .attach("photo", Attachment::fake_image("shot.png", 64, 48))
        .form([("client_key", client_key.as_str()), ("position", position.as_str())])
        .await
}

async fn remove(app: &Application, user: &User, batch: &CaptureBatch, position: u32) -> TestResponse {
    app.delete(format!("/capture-batches/{}/photos/{}", batch.id, key(position)))
        .acting_as(user)
        .header("accept", "application/json")
        .await
}

async fn finish(
    app: &Application,
    user: &User,
    batch: &CaptureBatch,
    positions: impl IntoIterator<Item = u32>,
) -> TestResponse {
    let client_keys: Vec<String> = positions.into_iter().map(key).collect();

    app.post(format!("/capture-batches/{}/completion", batch.id))
        .acting_as(user)
        .json(json!({ "client_keys": client_keys }))
        .await
}

fn key(n: u32) -> String {
    format!("00000000-0000-4000-8000-{n:012}")
}
