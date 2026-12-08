-- Parts list per pump model, built from the component definitions of its HI type,
-- with an optional model-specific list of allowed materials per part. Additive only.

-- CreateTable
CREATE TABLE "model_part" (
    "id" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "component_def_id" TEXT NOT NULL,
    "usage" VARCHAR(20) NOT NULL DEFAULT 'standard',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "spare_class" VARCHAR(20),
    "materials_customized" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "reviewed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "model_part_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "model_part_material" (
    "id" TEXT NOT NULL,
    "model_part_id" TEXT NOT NULL,
    "material_id" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_standard" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "model_part_material_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "model_part_model_id_component_def_id_key" ON "model_part"("model_id", "component_def_id");

-- CreateIndex
CREATE UNIQUE INDEX "model_part_material_model_part_id_material_id_key" ON "model_part_material"("model_part_id", "material_id");

-- AddForeignKey
ALTER TABLE "model_part" ADD CONSTRAINT "model_part_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "pump_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_part" ADD CONSTRAINT "model_part_component_def_id_fkey" FOREIGN KEY ("component_def_id") REFERENCES "component_definition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_part_material" ADD CONSTRAINT "model_part_material_model_part_id_fkey" FOREIGN KEY ("model_part_id") REFERENCES "model_part"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_part_material" ADD CONSTRAINT "model_part_material_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "material"("id") ON DELETE CASCADE ON UPDATE CASCADE;
