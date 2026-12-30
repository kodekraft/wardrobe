use app::jobs::CatalogCaptureBatch;
use app::models::{CaptureBatch, User};
use laravel::model::update;
use laravel::testing::prelude::*;

#[laravel::test]
async fn running_the_job_twice_marks_the_batch_once(app: Application) -> laravel::Result<()> {
    let batch = complete_batch().await?;

    app.job(CatalogCaptureBatch {
        capture_batch_id: batch.id,
    })
    .await
    .assert_succeeded();
    let first = batch.fresh().await?.expect("batch").ready_for_cataloging_at;

    app.travel(5.minutes());

    app.job(CatalogCaptureBatch {
        capture_batch_id: batch.id,
    })
    .attempt(2)
    .await
    .assert_succeeded();
    let second = batch.fresh().await?.expect("batch").ready_for_cataloging_at;

    assert!(first.is_some());
    assert_eq!(first, second);

    Ok(())
}

#[laravel::test]
async fn the_job_leaves_an_incomplete_batch_alone(app: Application) -> laravel::Result<()> {
    let batch = CaptureBatch::factory().create().await?;

    app.job(CatalogCaptureBatch {
        capture_batch_id: batch.id,
    })
    .await
    .assert_succeeded();

    assert!(batch.fresh().await?.expect("batch").ready_for_cataloging_at.is_none());

    Ok(())
}

#[laravel::test]
async fn the_job_ignores_a_deleted_batch(app: Application) -> laravel::Result<()> {
    let batch = CaptureBatch::factory().create().await?;
    let id = batch.id;
    batch.delete().await?;

    app.job(CatalogCaptureBatch { capture_batch_id: id })
        .await
        .assert_succeeded();

    Ok(())
}

async fn complete_batch() -> laravel::Result<CaptureBatch> {
    let user = User::factory().create().await?;
    let mut batch = CaptureBatch::factory().for_(CaptureBatch::user, &user).create().await?;
    let keys: Vec<laravel::str::Uuid> = Vec::new();

    update!(batch {
        done_at: laravel::now(),
        completed_at: laravel::now(),
        expected_photos: 1_u32,
        expected_client_keys: &keys,
    })
    .await?;

    Ok(batch)
}
