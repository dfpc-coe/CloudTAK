ALTER TABLE "profile" ADD COLUMN "oidc_sub" text;--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_oidc_sub_unique" UNIQUE("oidc_sub");