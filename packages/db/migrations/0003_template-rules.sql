-- Owners obey row-level security too (see 0001).
ALTER TABLE "template" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "template_version" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "template_deployment" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "template_deployment" ADD CONSTRAINT "template_deployment_environment_check" CHECK ("environment" IN ('staging', 'production'));--> statement-breakpoint
-- A published version and a deployment are history: written once, never changed (they go only when
-- their template or workspace is deleted).
CREATE FUNCTION "refuse_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are never changed', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END
$$;--> statement-breakpoint
CREATE TRIGGER "template_version_immutable" BEFORE UPDATE ON "template_version" FOR EACH ROW EXECUTE FUNCTION "refuse_update"();--> statement-breakpoint
CREATE TRIGGER "template_deployment_immutable" BEFORE UPDATE ON "template_deployment" FOR EACH ROW EXECUTE FUNCTION "refuse_update"();
