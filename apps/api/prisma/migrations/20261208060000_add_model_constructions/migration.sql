-- Construction presets: named sets of materials per pump model, and the preset last
-- applied to a configured pump. Additive only.

-- AlterTable
ALTER TABLE "pump_configuration" ADD COLUMN "construction_id" TEXT;

-- CreateTable
CREATE TABLE "model_construction" (
    "id" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "model_construction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "model_construction_material" (
    "id" TEXT NOT NULL,
    "construction_id" TEXT NOT NULL,
    "model_part_id" TEXT NOT NULL,
    "material_id" TEXT NOT NULL,

    CONSTRAINT "model_construction_material_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "model_construction_model_id_code_key" ON "model_construction"("model_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "model_construction_material_construction_id_model_part_id_key" ON "model_construction_material"("construction_id", "model_part_id");

-- AddForeignKey
ALTER TABLE "pump_configuration" ADD CONSTRAINT "pump_configuration_construction_id_fkey" FOREIGN KEY ("construction_id") REFERENCES "model_construction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_construction" ADD CONSTRAINT "model_construction_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "pump_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_construction_material" ADD CONSTRAINT "model_construction_material_construction_id_fkey" FOREIGN KEY ("construction_id") REFERENCES "model_construction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_construction_material" ADD CONSTRAINT "model_construction_material_model_part_id_fkey" FOREIGN KEY ("model_part_id") REFERENCES "model_part"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_construction_material" ADD CONSTRAINT "model_construction_material_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "material"("id") ON DELETE CASCADE ON UPDATE CASCADE;
