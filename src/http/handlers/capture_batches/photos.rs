use laravel::config::Section;
use laravel::db;
use laravel::http::{Created, NoContent, UploadedFile};
use laravel::model::create;
use laravel::prelude::*;
use laravel::storage;
use laravel::str::Uuid;
use laravel::validation::invalid;
use serde::Deserialize;

use crate::config::capture::Capture;
use crate::models::{CaptureBatch, CaptureBatchPolicy, Photo, User};

#[derive(Deserialize)]
pub struct PhotoParams {
    photo: Uuid,
}

#[laravel::input]
#[validate(authorize(CaptureBatchPolicy::update, route))]
pub struct StorePhoto {
    #[validate(required)]
    client_key: Uuid,
    #[validate(required, min_value(1), max_value(1000))]
    position: u32,
    #[validate(required, mimes("image/jpeg", "image/png", "image/webp"), max_kilobytes(12288))]
    photo: UploadedFile,
}

pub async fn store(
    capture: Section<Capture>,
    capture_batch: CaptureBatch,
    Valid(input): Valid<StorePhoto>,
) -> laravel::Result<Response> {
    if let Some(photo) = find_by_key(&capture_batch, input.client_key).await? {
        return Ok(Json(photo).into_response());
    }

    if position_taken(&capture_batch, input.position).await? {
        invalid!(position => "Another shot already holds this position.");
    }

    let Some(content_type) = input.photo.content_type().map(str::to_owned) else {
        invalid!(photo => "The photo must be a JPEG, PNG or WebP image.");
    };
    let byte_size = input.photo.size();

    let path = input
        .photo
        .store(format!("capture-batches/{}", capture_batch.id))
        .disk(&capture.disk)
        .await?;

    let created = create!(capture_batch.photos() {
        client_key: input.client_key,
        position: input.position,
        path: &path,
        content_type: content_type,
        byte_size: byte_size,
    })
    .await;

    match created {
        Ok(photo) => {
            tracing::info!(
                capture_batch_id = capture_batch.id,
                photo_id = photo.id,
                position = photo.position,
                byte_size = photo.byte_size,
                "capture photo stored"
            );

            Ok(Created(photo).into_response())
        }
        Err(error) => {
            discard(&capture.disk, &path).await;

            if !db::is_unique_violation(&error) {
                return Err(error);
            }

            // A concurrent retry with the same key won the insert...
            match find_by_key(&capture_batch, input.client_key).await? {
                Some(photo) => Ok(Json(photo).into_response()),
                None => invalid!(position => "Another shot already holds this position."),
            }
        }
    }
}

pub async fn show(
    capture: Section<Capture>,
    user: Authenticated<User>,
    capture_batch: CaptureBatch,
    photo: Photo,
) -> laravel::Result<Response> {
    user.authorize(CaptureBatchPolicy::view, &capture_batch).await?;

    let file = storage::disk(&capture.disk)?.response(&photo.path)?;

    Ok(file.with_header("cache-control", "private, max-age=86400"))
}

// Undo repeats safely, so a shot that is already gone still answers 204...
pub async fn destroy(
    capture: Section<Capture>,
    user: Authenticated<User>,
    capture_batch: CaptureBatch,
    Params(params): Params<PhotoParams>,
) -> laravel::Result<NoContent> {
    user.authorize(CaptureBatchPolicy::update, &capture_batch).await?;

    let Some(photo) = find_by_key(&capture_batch, params.photo).await? else {
        return Ok(NoContent);
    };

    let deleted = Photo::query().filter(Photo::id.eq(photo.id)).delete().await?;

    if deleted > 0 {
        discard(&capture.disk, &photo.path).await;

        tracing::info!(
            capture_batch_id = capture_batch.id,
            photo_id = photo.id,
            position = photo.position,
            "capture photo removed"
        );
    }

    Ok(NoContent)
}

async fn find_by_key(batch: &CaptureBatch, client_key: Uuid) -> laravel::Result<Option<Photo>> {
    batch.photos().filter(Photo::client_key.eq(client_key)).first().await
}

async fn position_taken(batch: &CaptureBatch, position: u32) -> laravel::Result<bool> {
    batch.photos().filter(Photo::position.eq(position)).exists().await
}

async fn discard(disk: &str, path: &str) {
    let deleted = async { storage::disk(disk)?.delete(path).await }.await;

    if let Err(error) = deleted {
        tracing::warn!(path, "could not delete an unused capture photo: {error:#}");
    }
}
