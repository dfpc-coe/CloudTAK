ALTER TABLE "video_lease" ADD COLUMN IF NOT EXISTS "channel_bitpos" integer;--> statement-breakpoint
UPDATE "video_lease" SET "channel_bitpos" = groups.bitpos
	FROM (SELECT name, MIN(bitpos) AS bitpos FROM "scim_group" WHERE bitpos IS NOT NULL GROUP BY name) groups
	WHERE groups.name = "video_lease"."channel" AND "video_lease"."channel_bitpos" IS NULL;
