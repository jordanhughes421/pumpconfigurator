-- Inputs for the v4.1 compliance rules:
--   NSF 372 wetted-area-weighted lead  -> component_wetted_area
--   BABA manufactured-product test     -> pump_configuration.manufactured_in_us,
--                                         component_material_selection.component_cost / is_domestic
--   API 610 material class             -> project.api610_material_class

-- CreateTable
CREATE TABLE "component_wetted_area" (
    "size_id" TEXT NOT NULL,
    "component_key" VARCHAR(50) NOT NULL,
    "wetted_area_cm2" DECIMAL(12,2) NOT NULL,
    "source" VARCHAR(20) NOT NULL DEFAULT 'cad',

    CONSTRAINT "component_wetted_area_pkey" PRIMARY KEY ("size_id","component_key"),
    CONSTRAINT "component_wetted_area_wetted_area_cm2_check" CHECK ("wetted_area_cm2" >= 0)
);

-- AlterTable
ALTER TABLE "project" ADD COLUMN "api610_material_class" VARCHAR(10);

-- AlterTable
ALTER TABLE "pump_configuration" ADD COLUMN "manufactured_in_us" BOOLEAN;

-- AlterTable
ALTER TABLE "component_material_selection" ADD COLUMN "component_cost" DECIMAL(12,2),
ADD COLUMN "is_domestic" BOOLEAN;

-- AddForeignKey
ALTER TABLE "component_wetted_area" ADD CONSTRAINT "component_wetted_area_size_id_fkey" FOREIGN KEY ("size_id") REFERENCES "pump_size"("id") ON DELETE CASCADE ON UPDATE CASCADE;
