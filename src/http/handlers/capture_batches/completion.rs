use std::collections::HashSet;

use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::invalid;

use crate::actions::capture_batches::queue_if_complete;
use crate::models::{CaptureBatch, CaptureBatchPolicy, CaptureFinished, Photo};

#[laravel::input]
#[validate(authorize(CaptureBatchPolicy::update, route))]
pub struct FinishCapture {
    #[validate(required, max_items(1000), distinct)]
    client_keys: Vec<Uuid>,
}

/// Record Done with the shots the device kept. The batch is queued now, or when its last shot arrives.
pub async fn store(
    capture_batch: CaptureBatch,
    Valid(input): Valid<FinishCapture>,
) -> laravel::Result<Json<CaptureBatch>> {
    let declared: HashSet<Uuid> = input.client_keys.iter().copied().collect();

    let finished = db::transaction(async |_| {
        let mut batch = CaptureBatch::lock_exclusive(capture_batch.id).await?;

        if batch.is_done() {
            return if declares_same_shots(&batch, &declared) {
                Ok(false)
            } else {
                Err(CaptureFinished.into())
            };
        }

        let stored = batch.photos().pluck(Photo::client_key).await?;

        if stored.iter().any(|key| !declared.contains(key)) {
            invalid!(client_keys => "The server holds a shot that this device does not list. Reload the capture, then try again.");
        }

        let expected_photos = u32::try_from(declared.len())?;

        update!(batch {
            done_at: laravel::now(),
            expected_photos: expected_photos,
            expected_client_keys: &input.client_keys,
        })
        .await?;

        Ok(true)
    })
    .await?;

    if finished {
        tracing::info!(
            capture_batch_id = capture_batch.id,
            expected_photos = declared.len(),
            "capture batch done"
        );
    }

    queue_if_complete(capture_batch.id).await?;

    let batch = CaptureBatch::find_or_fail(capture_batch.id).await?;

    Ok(Json(batch))
}

fn declares_same_shots(batch: &CaptureBatch, declared: &HashSet<Uuid>) -> bool {
    batch
        .expected_client_keys
        .as_ref()
        .is_some_and(|keys| keys.len() == declared.len() && keys.iter().all(|key| declared.contains(key)))
}
