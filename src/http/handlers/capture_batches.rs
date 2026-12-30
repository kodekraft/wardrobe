pub mod completion;
pub mod photos;

use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;

use crate::models::{CaptureBatch, CaptureBatchPolicy, Photo, User};

#[laravel::auth::page(home)]
pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let batches = user
        .capture_batches()
        .with_count(CaptureBatch::photos)
        .order_by(CaptureBatch::created_at.desc())
        .order_by(CaptureBatch::id.desc())
        .limit(50)
        .get()
        .await?;

    Ok(inertia::render("CaptureBatches/Index", props! { batches }))
}

pub async fn store(Authenticated(user): Authenticated<User>) -> laravel::Result<Redirect> {
    let batch = create!(CaptureBatch { user: &user }).await?;

    tracing::info!(capture_batch_id = batch.id, "capture batch started");

    Ok(redirect!(show, &batch))
}

pub async fn show(user: Authenticated<User>, capture_batch: CaptureBatch) -> laravel::Result<Page> {
    user.authorize(CaptureBatchPolicy::view, &capture_batch).await?;

    let photos = capture_batch.photos().order_by(Photo::position).get().await?;

    Ok(inertia::render(
        "CaptureBatches/Show",
        props! { batch => capture_batch, photos },
    ))
}
