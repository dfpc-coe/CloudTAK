ALTER TABLE "profile_sessions" ADD COLUMN IF NOT EXISTS "push_token" text;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'profile_sessions_push_token_unique'
			AND conrelid = to_regclass('public.profile_sessions')
	) THEN
		ALTER TABLE "profile_sessions" ADD CONSTRAINT "profile_sessions_push_token_unique" UNIQUE("push_token");
	END IF;
END $$;
--> statement-breakpoint
DELETE FROM "profile_paging" WHERE "type" = 'push';
