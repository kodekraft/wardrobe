use laravel::model::{BelongsTo, model};
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::CaptureBatch;

// The client key is the shot's public identifier, so Undo works even if the upload response was lost...
#[model(route_key = "client_key")]
pub struct Photo {
    pub id: u64,
    pub capture_batch_id: u64,
    pub client_key: Uuid,
    pub position: u32,
    #[serde(skip)]
    pub path: String,
    pub content_type: String,
    pub byte_size: u64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub capture_batch: BelongsTo<CaptureBatch>,
}
