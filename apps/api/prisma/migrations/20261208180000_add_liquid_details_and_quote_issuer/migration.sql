-- AlterTable
ALTER TABLE "pump_configuration" ADD COLUMN     "fluid_name" VARCHAR(100),
ADD COLUMN     "fluid_viscosity_cst" DECIMAL(10,2),
ADD COLUMN     "suction_pressure_bar" DECIMAL(8,2),
ADD COLUMN     "vapor_pressure_bar" DECIMAL(8,3);

-- AlterTable
ALTER TABLE "quote_revision" ADD COLUMN     "issued_by" VARCHAR(100);
