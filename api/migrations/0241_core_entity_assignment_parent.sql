ALTER TABLE "core_entity_assignment" ADD COLUMN IF NOT EXISTS "parent" uuid;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "core_entity_assignment" ADD CONSTRAINT "core_entity_assignment_parent_core_entity_assignment_id_fk" FOREIGN KEY ("parent") REFERENCES "public"."core_entity_assignment"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
