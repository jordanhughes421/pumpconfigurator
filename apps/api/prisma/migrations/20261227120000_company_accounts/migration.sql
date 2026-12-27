-- Company accounts: every company sees and changes only its own rows.
--
-- All data that exists now goes to the company "main", and so does everyone who already
-- has an account. Each company table gets a company_id that fills itself in from the
-- setting app.company_id, which the API sets for every statement (src/lib/prisma.ts).

CREATE TABLE "company" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'customer',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_pkey" PRIMARY KEY ("id")
);

INSERT INTO "company" ("id", "name", "kind") VALUES
  ('main', COALESCE((SELECT NULLIF(TRIM(LEFT("name", 100)), '') FROM "company_settings" LIMIT 1), 'My company'), 'main'),
  ('template', 'Sample catalog', 'template');

-- The company the current statement works for, or null when none is set
CREATE FUNCTION current_company() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.company_id', true), '') $$;

-- Adding a column with this default writes the setting's value into the rows that exist
SELECT set_config('app.company_id', 'main', false);

ALTER TABLE "app_user" ADD COLUMN "company_id" TEXT NOT NULL DEFAULT 'main';
ALTER TABLE "app_user" ALTER COLUMN "company_id" DROP DEFAULT;

-- DropIndex
DROP INDEX "certification_code_key";

-- DropIndex
DROP INDEX "component_definition_hi_type_code_component_key_key";

-- DropIndex
DROP INDEX "material_material_code_key";

-- DropIndex
DROP INDEX "numbering_scheme_scope_key";

-- DropIndex
DROP INDEX "order_pack_number_key";

-- DropIndex
DROP INDEX "part_generated_number_key";

-- DropIndex
DROP INDEX "quote_number_key";

-- AlterTable
ALTER TABLE "baseplate_option" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "certification" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "certification_baseplate_constraint" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "certification_motor_constraint" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "company_settings" DROP CONSTRAINT "company_settings_pkey",
ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company(),
ALTER COLUMN "id" SET DATA TYPE TEXT,
ADD CONSTRAINT "company_settings_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "component_definition" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "component_drawing" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "component_material_option" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "component_material_selection" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "component_part_number" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "component_property_def" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "component_property_value" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "component_wetted_area" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "configuration_bearing_lubrication" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "configuration_rule" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "curve_data" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "custom_pump_type" DROP CONSTRAINT "custom_pump_type_pkey",
ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company(),
ADD CONSTRAINT "custom_pump_type_pkey" PRIMARY KEY ("company_id", "code");

-- AlterTable
ALTER TABLE "document_link" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "drive_option" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "geometry_modification" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "geometry_test_result" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "impeller_geometry" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "material" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "material_certification" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "misc_item" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "model_construction" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "model_construction_material" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "model_dimension" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "model_hydraulic" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "model_part" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "model_part_material" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "model_revision" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "motor_option" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "numbering_scheme" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "order_pack" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "part" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "performance_curve_set" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "price_book" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "price_entry" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "project" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "pump_configuration" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "pump_family" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "pump_model" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "pump_model_baseplate" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "pump_model_motor" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "pump_size" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "pump_test" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "quote" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "quote_line" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "quote_revision" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "quote_share" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "special_request" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- AlterTable
ALTER TABLE "volute_geometry" ADD COLUMN     "company_id" TEXT NOT NULL DEFAULT current_company();

-- CreateTable
CREATE TABLE "app_invite" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "created_by" VARCHAR(100),
    "expires_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_invite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_invite_token_hash_key" ON "app_invite"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "app_invite_company_id_email_key" ON "app_invite"("company_id", "email");

-- CreateIndex
CREATE INDEX "baseplate_option_company_id_idx" ON "baseplate_option"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "certification_company_id_code_key" ON "certification"("company_id", "code");

-- CreateIndex
CREATE INDEX "certification_baseplate_constraint_company_id_idx" ON "certification_baseplate_constraint"("company_id");

-- CreateIndex
CREATE INDEX "certification_motor_constraint_company_id_idx" ON "certification_motor_constraint"("company_id");

-- CreateIndex
CREATE INDEX "company_settings_company_id_idx" ON "company_settings"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "component_definition_company_id_hi_type_code_component_key_key" ON "component_definition"("company_id", "hi_type_code", "component_key");

-- CreateIndex
CREATE INDEX "component_drawing_company_id_idx" ON "component_drawing"("company_id");

-- CreateIndex
CREATE INDEX "component_material_option_company_id_idx" ON "component_material_option"("company_id");

-- CreateIndex
CREATE INDEX "component_material_selection_company_id_idx" ON "component_material_selection"("company_id");

-- CreateIndex
CREATE INDEX "component_part_number_company_id_idx" ON "component_part_number"("company_id");

-- CreateIndex
CREATE INDEX "component_property_def_company_id_idx" ON "component_property_def"("company_id");

-- CreateIndex
CREATE INDEX "component_property_value_company_id_idx" ON "component_property_value"("company_id");

-- CreateIndex
CREATE INDEX "component_wetted_area_company_id_idx" ON "component_wetted_area"("company_id");

-- CreateIndex
CREATE INDEX "configuration_bearing_lubrication_company_id_idx" ON "configuration_bearing_lubrication"("company_id");

-- CreateIndex
CREATE INDEX "configuration_rule_company_id_idx" ON "configuration_rule"("company_id");

-- CreateIndex
CREATE INDEX "curve_data_company_id_idx" ON "curve_data"("company_id");

-- CreateIndex
CREATE INDEX "document_link_company_id_idx" ON "document_link"("company_id");

-- CreateIndex
CREATE INDEX "drive_option_company_id_idx" ON "drive_option"("company_id");

-- CreateIndex
CREATE INDEX "geometry_modification_company_id_idx" ON "geometry_modification"("company_id");

-- CreateIndex
CREATE INDEX "geometry_test_result_company_id_idx" ON "geometry_test_result"("company_id");

-- CreateIndex
CREATE INDEX "impeller_geometry_company_id_idx" ON "impeller_geometry"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "material_company_id_material_code_key" ON "material"("company_id", "material_code");

-- CreateIndex
CREATE INDEX "material_certification_company_id_idx" ON "material_certification"("company_id");

-- CreateIndex
CREATE INDEX "misc_item_company_id_idx" ON "misc_item"("company_id");

-- CreateIndex
CREATE INDEX "model_construction_company_id_idx" ON "model_construction"("company_id");

-- CreateIndex
CREATE INDEX "model_construction_material_company_id_idx" ON "model_construction_material"("company_id");

-- CreateIndex
CREATE INDEX "model_dimension_company_id_idx" ON "model_dimension"("company_id");

-- CreateIndex
CREATE INDEX "model_hydraulic_company_id_idx" ON "model_hydraulic"("company_id");

-- CreateIndex
CREATE INDEX "model_part_company_id_idx" ON "model_part"("company_id");

-- CreateIndex
CREATE INDEX "model_part_material_company_id_idx" ON "model_part_material"("company_id");

-- CreateIndex
CREATE INDEX "model_revision_company_id_idx" ON "model_revision"("company_id");

-- CreateIndex
CREATE INDEX "motor_option_company_id_idx" ON "motor_option"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "numbering_scheme_company_id_scope_key" ON "numbering_scheme"("company_id", "scope");

-- CreateIndex
CREATE UNIQUE INDEX "order_pack_company_id_number_key" ON "order_pack"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "part_company_id_generated_number_key" ON "part"("company_id", "generated_number");

-- CreateIndex
CREATE INDEX "performance_curve_set_company_id_idx" ON "performance_curve_set"("company_id");

-- CreateIndex
CREATE INDEX "price_book_company_id_idx" ON "price_book"("company_id");

-- CreateIndex
CREATE INDEX "price_entry_company_id_idx" ON "price_entry"("company_id");

-- CreateIndex
CREATE INDEX "project_company_id_idx" ON "project"("company_id");

-- CreateIndex
CREATE INDEX "pump_configuration_company_id_idx" ON "pump_configuration"("company_id");

-- CreateIndex
CREATE INDEX "pump_family_company_id_idx" ON "pump_family"("company_id");

-- CreateIndex
CREATE INDEX "pump_model_company_id_idx" ON "pump_model"("company_id");

-- CreateIndex
CREATE INDEX "pump_model_baseplate_company_id_idx" ON "pump_model_baseplate"("company_id");

-- CreateIndex
CREATE INDEX "pump_model_motor_company_id_idx" ON "pump_model_motor"("company_id");

-- CreateIndex
CREATE INDEX "pump_size_company_id_idx" ON "pump_size"("company_id");

-- CreateIndex
CREATE INDEX "pump_test_company_id_idx" ON "pump_test"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "quote_company_id_number_key" ON "quote"("company_id", "number");

-- CreateIndex
CREATE INDEX "quote_line_company_id_idx" ON "quote_line"("company_id");

-- CreateIndex
CREATE INDEX "quote_revision_company_id_idx" ON "quote_revision"("company_id");

-- CreateIndex
CREATE INDEX "quote_share_company_id_idx" ON "quote_share"("company_id");

-- CreateIndex
CREATE INDEX "special_request_company_id_idx" ON "special_request"("company_id");

-- CreateIndex
CREATE INDEX "volute_geometry_company_id_idx" ON "volute_geometry"("company_id");

UPDATE "company_settings" SET "id" = "company_id";

-- AddForeignKey
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_invite" ADD CONSTRAINT "app_invite_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

SELECT set_config('app.company_id', '', false);

-- Row level security: the database itself hides and protects other companies' rows, so a
-- forgotten filter in the code cannot leak them. With no company set, nothing is visible.
-- A migration that changes rows of these tables runs SET app.all_companies = 'on' first.
--
-- Security applies to everyone but superusers and the owner of the tables. The API connects
-- as one of those, so it takes on the role <database>_app, which is neither, for every
-- company statement. Where the database user may not create roles, the policies are forced
-- on the owner instead.
DO $$
DECLARE
  t text;
  app_role text := left(current_database(), 59) || '_app';
  has_role boolean := true;
BEGIN
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN', app_role);
    END IF;
    EXECUTE format('GRANT %I TO CURRENT_USER', app_role);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', current_schema(), app_role);
  EXCEPTION WHEN insufficient_privilege THEN
    has_role := false;
  END;

  FOR t IN
    SELECT table_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND column_name = 'company_id' AND table_name NOT IN ('app_user', 'app_invite')
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY company_rows ON %I
      USING (company_id = (SELECT current_company()) OR (SELECT current_setting('app.all_companies', true)) = 'on')
      WITH CHECK (company_id = (SELECT current_company()) OR (SELECT current_setting('app.all_companies', true)) = 'on')$p$, t);
    IF has_role THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO %I', t, app_role);
    ELSE
      EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    END IF;
  END LOOP;
END $$;
