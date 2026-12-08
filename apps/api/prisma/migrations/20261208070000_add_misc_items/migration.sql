-- Miscellaneous BOM items (hardware, gaskets, plugs ...): defaults per pump model and
-- lines added on a configured pump. Additive only.

-- AlterTable
ALTER TABLE "pump_configuration" ADD COLUMN "excluded_misc_item_ids" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "misc_item" (
    "id" TEXT NOT NULL,
    "model_id" TEXT,
    "configuration_id" TEXT,
    "part_number" VARCHAR(100),
    "description" VARCHAR(200) NOT NULL,
    "material" VARCHAR(100),
    "quantity" DECIMAL(10,2) NOT NULL DEFAULT 1,
    "unit" VARCHAR(10) NOT NULL DEFAULT 'ea',
    "unit_price" DECIMAL(12,2),
    "notes" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "misc_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "misc_item_model_id_idx" ON "misc_item"("model_id");

-- CreateIndex
CREATE INDEX "misc_item_configuration_id_idx" ON "misc_item"("configuration_id");

-- AddForeignKey
ALTER TABLE "misc_item" ADD CONSTRAINT "misc_item_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "pump_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "misc_item" ADD CONSTRAINT "misc_item_configuration_id_fkey" FOREIGN KEY ("configuration_id") REFERENCES "pump_configuration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
