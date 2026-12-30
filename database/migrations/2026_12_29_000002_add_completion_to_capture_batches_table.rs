use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("capture_batches", |table| {
            table.integer("expected_photos").nullable();
            table.jsonb("expected_client_keys").nullable();
            table.timestamp("done_at").nullable();
            table.timestamp("completed_at").nullable();
            table.timestamp("ready_for_cataloging_at").nullable();

            table.check(
                "capture_batches_expected_photos_check",
                col("expected_photos").between(1, 1000),
            );
            table.check(
                "capture_batches_done_check",
                (col("done_at").is_null() & col("expected_photos").is_null() & col("expected_client_keys").is_null())
                    | (col("done_at").is_not_null()
                        & col("expected_photos").is_not_null()
                        & col("expected_client_keys").is_not_null()),
            );
            table.check(
                "capture_batches_completed_check",
                col("completed_at").is_null() | col("done_at").is_not_null(),
            );
            table.check(
                "capture_batches_ready_check",
                col("ready_for_cataloging_at").is_null() | col("completed_at").is_not_null(),
            );
        })
        .await
}
