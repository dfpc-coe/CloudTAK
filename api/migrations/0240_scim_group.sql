DROP TABLE IF EXISTS "channel" CASCADE;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "profile_agency" (
	"username" text NOT NULL,
	"agency" integer NOT NULL,
	CONSTRAINT "profile_agency_username_agency_pk" PRIMARY KEY("username","agency")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "profile_agency" ADD CONSTRAINT "profile_agency_username_profile_username_fk" FOREIGN KEY ("username") REFERENCES "public"."profile"("username") ON DELETE cascade ON UPDATE cascade;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "profile_agency_agency_idx" ON "profile_agency" USING btree ("agency");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scim_group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created" timestamp with time zone DEFAULT Now() NOT NULL,
	"updated" timestamp with time zone DEFAULT Now() NOT NULL,
	"display_name" text NOT NULL,
	"external_id" text,
	"name" text NOT NULL,
	"direction" text DEFAULT 'BOTH' NOT NULL,
	"provisioned" boolean DEFAULT false NOT NULL,
	"bitpos" integer,
	"type" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	CONSTRAINT "scim_group_display_name_unique" UNIQUE("display_name"),
	CONSTRAINT "scim_group_external_id_unique" UNIQUE("external_id")
);
--> statement-breakpoint
ALTER TABLE "scim_group" ADD COLUMN IF NOT EXISTS "provisioned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scim_group_member" (
	"group" uuid NOT NULL,
	"username" text NOT NULL,
	CONSTRAINT "scim_group_member_group_username_pk" PRIMARY KEY("group","username")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "scim_group_member" ADD CONSTRAINT "scim_group_member_group_scim_group_id_fk" FOREIGN KEY ("group") REFERENCES "public"."scim_group"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "scim_group_member" ADD CONSTRAINT "scim_group_member_username_profile_username_fk" FOREIGN KEY ("username") REFERENCES "public"."profile"("username") ON DELETE cascade ON UPDATE cascade;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scim_group_name_idx" ON "scim_group" USING btree ("name");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scim_group_member_username_idx" ON "scim_group_member" USING btree ("username");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "scim_group_bitpos_idx" ON "scim_group" USING btree ("bitpos");
