use laravel::auth::Auth;
use laravel::config::Section;
use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::config::local_owner::LocalOwner;
use crate::models::User;

#[middleware]
pub async fn sign_in_local_owner(
    auth: Auth<User>,
    owner: Section<LocalOwner>,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if owner.is_enabled() && !auth.check().await? {
        let email = owner.email.as_deref().unwrap_or_default();

        match User::first_where(User::email.eq(email)).await? {
            Some(user) => auth.login(&user).await?,
            None => tracing::warn!(email, "AUTO_LOGIN_EMAIL names no user; run `laravel db:seed`..."),
        }
    }

    Ok(next.run(request).await)
}
