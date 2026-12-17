-- Table owners obey row-level security too, so no connection skips a workspace policy by accident.
ALTER TABLE "workspace_settings" FORCE ROW LEVEL SECURITY;
