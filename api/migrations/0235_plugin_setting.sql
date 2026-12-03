ALTER TABLE "plugin" ADD COLUMN IF NOT EXISTS "cloudtak" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "plugin_setting" (
	"plugin" uuid NOT NULL,
	"key" text NOT NULL,
	"created" timestamp with time zone DEFAULT Now() NOT NULL,
	"updated" timestamp with time zone DEFAULT Now() NOT NULL,
	"value" jsonb NOT NULL,
	"size" integer NOT NULL,
	"username" text,
	CONSTRAINT "plugin_setting_plugin_key_pk" PRIMARY KEY("plugin","key")
);
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'plugin_setting_plugin_plugin_id_fk'
			AND conrelid = to_regclass('public.plugin_setting')
	) THEN
		ALTER TABLE "plugin_setting" ADD CONSTRAINT "plugin_setting_plugin_plugin_id_fk" FOREIGN KEY ("plugin") REFERENCES "public"."plugin"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'plugin_setting_username_profile_username_fk'
			AND conrelid = to_regclass('public.plugin_setting')
	) THEN
		ALTER TABLE "plugin_setting" ADD CONSTRAINT "plugin_setting_username_profile_username_fk" FOREIGN KEY ("username") REFERENCES "public"."profile"("username") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;
