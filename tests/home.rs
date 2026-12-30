use laravel::testing::prelude::*;

#[laravel::test]
async fn the_home_page_opens_the_capture_batches(app: Application) {
    app.get("/").await.assert_redirect_to("/capture-batches");
}
