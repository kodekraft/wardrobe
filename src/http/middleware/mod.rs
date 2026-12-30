mod handle_inertia_requests;
mod local_owner;

use laravel::http::{Next, middleware};
use laravel::prelude::*;

pub use handle_inertia_requests::HandleInertiaRequests;
pub use local_owner::sign_in_local_owner;

#[middleware]
pub async fn example_middleware(request: Request, next: Next) -> Response {
    next.run(request).await
}
