-- Impeller and volute (casing, diffuser) pairings per pump model, and user-assigned
-- part numbers on impellers and volutes. Additive only.

-- AlterTable
ALTER TABLE "impeller_geometry" ADD COLUMN "part_number" VARCHAR(100);

-- AlterTable
ALTER TABLE "volute_geometry" ADD COLUMN "part_number" VARCHAR(100),
ADD COLUMN "component_kind" VARCHAR(20) NOT NULL DEFAULT 'volute';

-- AlterTable
ALTER TABLE "performance_curve_set" ADD COLUMN "hydraulic_id" TEXT;

-- AlterTable
ALTER TABLE "pump_configuration" ADD COLUMN "hydraulic_id" TEXT;

-- CreateTable
CREATE TABLE "model_hydraulic" (
    "id" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "impeller_id" TEXT NOT NULL,
    "volute_id" TEXT NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100),
    "min_trim_mm" DECIMAL(8,2),
    "max_trim_mm" DECIMAL(8,2),
    "status" VARCHAR(20) NOT NULL DEFAULT 'development',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "model_hydraulic_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "model_hydraulic_model_id_impeller_id_volute_id_key" ON "model_hydraulic"("model_id", "impeller_id", "volute_id");

-- CreateIndex
CREATE UNIQUE INDEX "model_hydraulic_model_id_code_key" ON "model_hydraulic"("model_id", "code");

-- AddForeignKey
ALTER TABLE "performance_curve_set" ADD CONSTRAINT "performance_curve_set_hydraulic_id_fkey" FOREIGN KEY ("hydraulic_id") REFERENCES "model_hydraulic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pump_configuration" ADD CONSTRAINT "pump_configuration_hydraulic_id_fkey" FOREIGN KEY ("hydraulic_id") REFERENCES "model_hydraulic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_hydraulic" ADD CONSTRAINT "model_hydraulic_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "pump_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_hydraulic" ADD CONSTRAINT "model_hydraulic_impeller_id_fkey" FOREIGN KEY ("impeller_id") REFERENCES "impeller_geometry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_hydraulic" ADD CONSTRAINT "model_hydraulic_volute_id_fkey" FOREIGN KEY ("volute_id") REFERENCES "volute_geometry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
