use app::http::handlers::capture_batches;
use app::models::{CaptureBatch, User};
use laravel::testing::prelude::*;

#[laravel::test]
async fn guests_are_sent_to_the_login_page(app: Application) {
    app.get("/capture-batches").await.assert_redirect_to("/login");
}

#[laravel::test]
async fn a_user_starts_a_capture_batch(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    let response = app.post("/capture-batches").acting_as(&user).await;

    let batch = CaptureBatch::query()
        .filter(CaptureBatch::user_id.eq(user.id))
        .first_or_fail()
        .await?;
    response.assert_redirect_to_route(capture_batches::show, &batch);

    Ok(())
}

#[laravel::test]
async fn the_index_lists_only_the_users_own_batches(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let mine = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;
    CaptureBatch::factory().create().await?;

    app.get("/capture-batches")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("CaptureBatches/Index")
        .has_count("batches", 1)
        .equals("batches.0.id", mine.id)
        .equals("batches.0.photos_count", 0);

    Ok(())
}

#[laravel::test]
async fn an_empty_batch_shows_no_photos(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;
    let batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;

    app.get(format!("/capture-batches/{}", batch.id))
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("CaptureBatches/Show")
        .has_count("photos", 0);

    Ok(())
}
