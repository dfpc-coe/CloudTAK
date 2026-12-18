CREATE TABLE IF NOT EXISTS "core_blob" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created" timestamp with time zone DEFAULT Now() NOT NULL,
	"updated" timestamp with time zone DEFAULT Now() NOT NULL,
	"username" text,
	"connection" integer,
	"layer" integer,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"size" bigint NOT NULL,
	"hash" text NOT NULL,
	"remarks" text DEFAULT '' NOT NULL,
	"captured" timestamp with time zone,
	"geometry" GEOMETRY(POINT, 4326),
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "core_entity_blob" (
	"entity" uuid NOT NULL,
	"blob" uuid NOT NULL,
	CONSTRAINT "core_entity_blob_entity_blob_pk" PRIMARY KEY("entity","blob")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "core_blob" ADD CONSTRAINT "core_blob_username_profile_username_fk" FOREIGN KEY ("username") REFERENCES "public"."profile"("username") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "core_blob" ADD CONSTRAINT "core_blob_connection_connections_id_fk" FOREIGN KEY ("connection") REFERENCES "public"."connections"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "core_blob" ADD CONSTRAINT "core_blob_layer_layers_id_fk" FOREIGN KEY ("layer") REFERENCES "public"."layers"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "core_entity_blob" ADD CONSTRAINT "core_entity_blob_entity_core_entity_id_fk" FOREIGN KEY ("entity") REFERENCES "public"."core_entity"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "core_entity_blob" ADD CONSTRAINT "core_entity_blob_blob_core_blob_id_fk" FOREIGN KEY ("blob") REFERENCES "public"."core_blob"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "core_entity_blob_blob_idx" ON "core_entity_blob" USING btree ("blob");