CREATE INDEX "generation_job_status_idx" ON "generation_job" USING btree ("tenant_id","status","created_at");--> statement-breakpoint
CREATE INDEX "rum_metric_created_idx" ON "rum_metric" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "webhook_delivery_pending_idx" ON "webhook_delivery" USING btree ("tenant_id","status","next_attempt_at");