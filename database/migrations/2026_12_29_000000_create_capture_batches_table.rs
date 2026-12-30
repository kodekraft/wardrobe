use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("capture_batches", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.timestamps();

            table.index(["user_id", "created_at"]);
        })
        .await
}
