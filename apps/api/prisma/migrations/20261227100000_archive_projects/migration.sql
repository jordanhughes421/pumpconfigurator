-- An archived project stays out of the project list; everything in it is kept
ALTER TABLE "project" ADD COLUMN "archived_at" TIMESTAMPTZ;
