-- Saved versions of a configured pump. A new table only: no existing row is read or changed.

-- CreateTable
CREATE TABLE "configuration_version" (
    "id" TEXT NOT NULL,
    "configuration_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "source" VARCHAR(10) NOT NULL DEFAULT 'manual',
    "author" VARCHAR(100),
    "note" VARCHAR(300),
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "company_id" TEXT NOT NULL DEFAULT current_company(),

    CONSTRAINT "configuration_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "configuration_version_configuration_id_version_key" ON "configuration_version"("configuration_id", "version");

-- CreateIndex
CREATE INDEX "configuration_version_company_id_idx" ON "configuration_version"("company_id");

-- AddForeignKey
ALTER TABLE "configuration_version" ADD CONSTRAINT "configuration_version_configuration_id_fkey" FOREIGN KEY ("configuration_id") REFERENCES "pump_configuration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security, as on every company table (see the migration company_accounts)
DO $$
DECLARE
  app_role text := left(current_database(), 59) || '_app';
BEGIN
  ALTER TABLE "configuration_version" ENABLE ROW LEVEL SECURITY;
  CREATE POLICY company_rows ON "configuration_version"
    USING (company_id = (SELECT current_company()) OR (SELECT current_setting('app.all_companies', true)) = 'on')
    WITH CHECK (company_id = (SELECT current_company()) OR (SELECT current_setting('app.all_companies', true)) = 'on');
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON "configuration_version" TO %I', app_role);
  ELSE
    ALTER TABLE "configuration_version" FORCE ROW LEVEL SECURITY;
  END IF;
END $$;
