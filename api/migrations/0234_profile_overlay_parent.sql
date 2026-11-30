ALTER TABLE "profile_overlays" ADD COLUMN IF NOT EXISTS "parent" integer;--> statement-breakpoint
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'profile_overlays_parent_profile_overlays_id_fk'
            AND conrelid = to_regclass('public.profile_overlays')
    ) THEN
        ALTER TABLE "profile_overlays" ADD CONSTRAINT "profile_overlays_parent_profile_overlays_id_fk" FOREIGN KEY ("parent") REFERENCES "public"."profile_overlays"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "profile_overlays_parent_idx" ON "profile_overlays" USING btree ("parent");
