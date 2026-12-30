use laravel::db;

use crate::jobs::CatalogCaptureBatch;

/// Queue the batch for cataloging once Done has arrived and every declared shot is stored.
///
/// Uploads, upload replays and Done all call this, so whichever request lands last queues the
/// batch. The conditional update lets exactly one caller claim the batch.
pub async fn queue_if_complete(batch_id: u64) -> laravel::Result<bool> {
    let now = laravel::now().timestamp();

    // Uploads and Done keep stored photos within the declared keys, so equal counts mean every declared shot is stored...
    let claimed = db::query!(
        "UPDATE capture_batches SET completed_at = {now}, updated_at = {now} \
         WHERE id = {batch_id} AND done_at IS NOT NULL AND completed_at IS NULL \
         AND expected_photos = (SELECT count(*) FROM photos WHERE capture_batch_id = {batch_id})"
    )
    .update()
    .await?;

    if claimed == 0 {
        return Ok(false);
    }

    tracing::info!(capture_batch_id = batch_id, "capture batch complete");

    if let Err(error) = (CatalogCaptureBatch {
        capture_batch_id: batch_id,
    })
    .dispatch()
    .await
    {
        release_claim(batch_id).await;

        return Err(error);
    }

    Ok(true)
}

// The next upload replay or Done retry claims the batch again. A job that was pushed despite the error is unique and idempotent...
async fn release_claim(batch_id: u64) {
    let released = db::query!(
        "UPDATE capture_batches SET completed_at = NULL \
         WHERE id = {batch_id} AND ready_for_cataloging_at IS NULL"
    )
    .update()
    .await;

    match released {
        Ok(_) => tracing::warn!(capture_batch_id = batch_id, "could not queue a complete capture batch"),
        Err(error) => tracing::error!(
            capture_batch_id = batch_id,
            "could not queue a complete capture batch or release its claim: {error:#}"
        ),
    }
}
