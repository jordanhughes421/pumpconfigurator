-- Generated part numbers: one part per model part and material, numbered from a
-- user-configurable pattern. Additive only.

-- AlterTable
ALTER TABLE "component_definition" ADD COLUMN "item_code" VARCHAR(12);

-- AlterTable
ALTER TABLE "material" ADD COLUMN "short_code" VARCHAR(12);

-- CreateTable
CREATE TABLE "part" (
    "id" TEXT NOT NULL,
    "model_part_id" TEXT NOT NULL,
    "material_id" TEXT NOT NULL,
    "variant" VARCHAR(20) NOT NULL DEFAULT '',
    "generated_number" VARCHAR(100) NOT NULL,
    "external_number" VARCHAR(100),
    "pattern_number" VARCHAR(50),
    "revision" VARCHAR(10) NOT NULL DEFAULT 'A',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "part_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "numbering_scheme" (
    "id" TEXT NOT NULL,
    "scope" VARCHAR(20) NOT NULL,
    "segments" JSONB NOT NULL,
    "separator" VARCHAR(3) NOT NULL DEFAULT '-',
    "next_sequence" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "numbering_scheme_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "part_generated_number_key" ON "part"("generated_number");

-- CreateIndex
CREATE UNIQUE INDEX "part_model_part_id_material_id_variant_key" ON "part"("model_part_id", "material_id", "variant");

-- CreateIndex
CREATE INDEX "idx_part_pattern_number" ON "part"("pattern_number");

-- CreateIndex
CREATE UNIQUE INDEX "numbering_scheme_scope_key" ON "numbering_scheme"("scope");

-- AddForeignKey
ALTER TABLE "part" ADD CONSTRAINT "part_model_part_id_fkey" FOREIGN KEY ("model_part_id") REFERENCES "model_part"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part" ADD CONSTRAINT "part_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "material"("id") ON DELETE CASCADE ON UPDATE CASCADE;
