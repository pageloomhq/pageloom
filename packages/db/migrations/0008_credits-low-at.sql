ALTER TABLE "workspace_settings" ADD COLUMN "credits_low_at" integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_credits_low_at_check" CHECK ("credits_low_at" >= 0);
