DELETE FROM "core_form_column" AS attachment
    USING "core_entity_board_column" AS col, "core_entity_board" AS board
    WHERE attachment."column" = col.id
        AND col.board = board.id
        AND NOT EXISTS (
            SELECT 1
                FROM "core_form_channel" AS shared
                WHERE shared.form = attachment.form
                    AND shared.channel = board.channel
        );
--> statement-breakpoint
ALTER TABLE "core_entity_timeline" ADD COLUMN IF NOT EXISTS "connection" integer;
--> statement-breakpoint
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'core_entity_timeline_connection_connections_id_fk' AND conrelid = to_regclass('public.core_entity_timeline')) THEN
        ALTER TABLE "core_entity_timeline" ADD CONSTRAINT "core_entity_timeline_connection_connections_id_fk" FOREIGN KEY ("connection") REFERENCES "public"."connections"("id") ON DELETE set null ON UPDATE no action;
    END IF;
END $$;
--> statement-breakpoint
UPDATE "core_entity_timeline" AS entry
    SET "connection" = layer.connection
    FROM "layers" AS layer
    WHERE entry.layer = layer.id
        AND entry.connection IS NULL;
