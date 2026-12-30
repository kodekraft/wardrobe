use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::LimitUploads;
use laravel::prelude::*;
use laravel::routing::{Action, resource};

use crate::http::handlers::{capture_batches, sessions};

pub fn routes(route: &mut Router) {
    route.redirect("/", "/capture-batches");

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", sessions::create);
        route.post("/login", sessions::store);
    });

    route.middleware(Authenticate).group(|route| {
        route.post("/logout", sessions::destroy);

        resource!(capture_batches::{index, store, show});
        resource!(capture_batches::completion::{store}).single();
        resource!(capture_batches::photos::{store, show, destroy})
            .scope_bindings()
            .middleware_for([Action::Store], LimitUploads::megabytes(16));
    });

    route.fallback(async || laravel::abort(404));
}
