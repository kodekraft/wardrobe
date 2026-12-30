use laravel::auth::{Access, policy};
use laravel::db::{self, Json, col};
use laravel::errors::Status;
use laravel::model::{BelongsTo, Faker, HasMany, IntoCreate, create, factory, model};
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::{Photo, User};

#[model]
pub struct CaptureBatch {
    pub id: u64,
    pub user_id: u64,
    pub expected_photos: Option<u32>,
    #[serde(skip)]
    pub expected_client_keys: Option<Json<Vec<Uuid>>>,
    pub done_at: Option<Timestamp>,
    pub completed_at: Option<Timestamp>,
    pub ready_for_cataloging_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub user: BelongsTo<User>,
    #[has_many]
    pub photos: HasMany<Photo>,
}

/// Done fixed the batch's shots, so they can no longer be added or removed.
#[derive(Debug, thiserror::Error, Status)]
#[error("This capture is finished, so its shots cannot change.")]
#[status(409)]
pub struct CaptureFinished;

impl CaptureBatch {
    /// Read the batch while holding a lock that uploads and Undo share and Done does not.
    pub async fn lock_shared(id: u64) -> laravel::Result<CaptureBatch> {
        db::table("capture_batches")
            .filter(col("id").eq(id))
            .shared_lock()
            .first_or_fail()
            .await
    }

    /// Read the batch while holding a lock that keeps every upload and Undo waiting.
    pub async fn lock_exclusive(id: u64) -> laravel::Result<CaptureBatch> {
        db::table("capture_batches")
            .filter(col("id").eq(id))
            .lock_for_update()
            .first_or_fail()
            .await
    }

    pub fn is_done(&self) -> bool {
        self.done_at.is_some()
    }

    pub fn expects(&self, client_key: Uuid) -> bool {
        self.expected_client_keys
            .as_ref()
            .is_some_and(|keys| keys.contains(&client_key))
    }
}

pub struct CaptureBatchPolicy;

#[policy]
impl CaptureBatchPolicy {
    pub fn view(user: &User, batch: &CaptureBatch) -> Access {
        Self::owner_only(user, batch)
    }

    pub fn update(user: &User, batch: &CaptureBatch) -> Access {
        Self::owner_only(user, batch)
    }
}

impl CaptureBatchPolicy {
    // Another account must not learn that the batch exists...
    fn owner_only(user: &User, batch: &CaptureBatch) -> Access {
        if user.id == batch.user_id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}

#[factory(CaptureBatch)]
pub struct CaptureBatchFactory;

impl CaptureBatchFactory {
    fn definition(_fake: &mut Faker) -> impl IntoCreate<CaptureBatch> {
        create!(CaptureBatch { user: User::factory() })
    }
}
