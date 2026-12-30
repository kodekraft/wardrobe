use app::models::User;
use laravel::model::create;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_login_page_renders(app: Application) {
    app.get("/login")
        .await
        .assert_ok()
        .assert_inertia()
        .component("Auth/Login");
}

#[laravel::test]
async fn a_user_logs_in_and_lands_on_their_batches(app: Application) -> laravel::Result<()> {
    let user = create!(User::factory() {
        email: "owner@example.com",
        password: "password",
    })
    .await?;

    app.post("/login")
        .form([("email", "owner@example.com"), ("password", "password")])
        .await
        .assert_redirect_to("/capture-batches")
        .assert_authenticated_as(&user);

    Ok(())
}

#[laravel::test]
async fn a_wrong_password_does_not_log_in(app: Application) -> laravel::Result<()> {
    create!(User::factory() {
        email: "owner@example.com",
        password: "password",
    })
    .await?;

    app.post("/login")
        .from("/login")
        .form([("email", "owner@example.com"), ("password", "wrong")])
        .await
        .assert_redirect_back_with_errors(&["email"])
        .assert_guest();

    Ok(())
}

#[laravel::test]
async fn a_user_logs_out(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    app.post("/logout")
        .acting_as(&user)
        .await
        .assert_redirect_to("/login")
        .assert_guest();

    Ok(())
}
