ALTER TABLE "asset" ADD COLUMN "font_weight" integer;--> statement-breakpoint
ALTER TABLE "asset" ADD COLUMN "font_style" text;--> statement-breakpoint
CREATE INDEX "asset_font_family_idx" ON "asset" USING btree ("tenant_id","kind","name");--> statement-breakpoint
ALTER TABLE "asset" DROP CONSTRAINT "asset_source_check";--> statement-breakpoint
ALTER TABLE "asset" ADD CONSTRAINT "asset_source_check" CHECK ("source" IN ('upload', 'url-import', 'google'));--> statement-breakpoint
ALTER TABLE "asset" ADD CONSTRAINT "asset_font_check" CHECK ("kind" <> 'font' OR ("font_weight" BETWEEN 1 AND 1000 AND "font_style" IN ('normal', 'italic')));
