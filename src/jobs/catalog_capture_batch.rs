use laravel::model::update;
use laravel::queue::{Attempt, Queueable, job};

use crate::models::CaptureBatch;

// Holds the place of REV-01 grouping. It only marks the batch, so it never calls an AI provider...
#[derive(Queueable)]
pub struct CatalogCaptureBatch {
    pub capture_batch_id: u64,
}

#[job(
    name = "capture_batches.catalog",
    tries = 5,
    backoff = [10.seconds(), 1.minutes(), 5.minutes()],
    timeout = 1.minutes(),
    unique_for = 1.hours(),
)]
impl CatalogCaptureBatch {
    fn unique_id(&self) -> u64 {
        self.capture_batch_id
    }

    async fn handle(self, attempt: &Attempt) -> laravel::Result<()> {
        let marked = update!(CaptureBatch::query().filter(
            CaptureBatch::id.eq(self.capture_batch_id)
                & CaptureBatch::completed_at.is_not_null()
                & CaptureBatch::ready_for_cataloging_at.is_null()
        ) {
            ready_for_cataloging_at: laravel::now(),
        })
        .await?;

        tracing::info!(
            capture_batch_id = self.capture_batch_id,
            job_id = %attempt.id(),
            attempt = attempt.number(),
            marked = marked > 0,
            "capture batch ready for cataloging"
        );

        Ok(())
    }
}
