use laravel::auth::{Access, policy};
use laravel::model::{BelongsTo, Faker, HasMany, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{Photo, User};

#[model]
pub struct CaptureBatch {
    pub id: u64,
    pub user_id: u64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub user: BelongsTo<User>,
    #[has_many]
    pub photos: HasMany<Photo>,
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
