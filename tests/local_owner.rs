use app::models::User;
use laravel::model::create;
use laravel::testing::prelude::*;

fn with_owner() -> Application {
    app::testing::configure()
        .with_env("AUTO_LOGIN_EMAIL", "owner@example.com")
        .create()
}

#[laravel::test(app = with_owner)]
async fn the_owner_is_signed_in_automatically(app: Application) -> laravel::Result<()> {
    let owner = create!(User::factory() { email: "owner@example.com" }).await?;

    app.get("/capture-batches")
        .await
        .assert_ok()
        .assert_authenticated_as(&owner);

    Ok(())
}

#[laravel::test(app = with_owner)]
async fn the_login_page_sends_the_owner_to_their_batches(app: Application) -> laravel::Result<()> {
    create!(User::factory() { email: "owner@example.com" }).await?;

    app.get("/login").await.assert_redirect_to("/capture-batches");

    Ok(())
}

#[laravel::test(app = with_owner)]
async fn an_unknown_owner_email_still_requires_login(app: Application) {
    app.get("/capture-batches")
        .await
        .assert_redirect_to("/login")
        .assert_guest();
}

#[laravel::test]
async fn without_an_owner_email_login_is_required(app: Application) {
    app.get("/capture-batches").await.assert_redirect_to("/login");
}
