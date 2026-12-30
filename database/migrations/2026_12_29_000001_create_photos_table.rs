use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("photos", |table| {
            table.id();
            table
                .foreign_id("capture_batch_id")
                .constrained()
                .cascade_on_delete();
            table.uuid("client_key");
            table.integer("position");
            table.string("path");
            table.string("content_type").length(100);
            table.big_integer("byte_size");
            table.timestamps();

            table.unique(["capture_batch_id", "client_key"]);
            table.unique(["capture_batch_id", "position"]);
            table.check("photos_position_check", col("position").ge(1));
            table.check("photos_byte_size_check", col("byte_size").gt(0));
        })
        .await
}
