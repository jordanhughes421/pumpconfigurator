-- AlterTable
ALTER TABLE "pump_configuration" ADD COLUMN     "data_sheet_format" VARCHAR(20);

-- AlterTable
ALTER TABLE "pump_model" ADD COLUMN     "data_sheet_formats" JSONB;

-- CreateTable
CREATE TABLE "model_dimension" (
    "id" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "key" VARCHAR(60) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "kind" VARCHAR(10) NOT NULL DEFAULT 'length',
    "value_mm" DECIMAL(10,2),
    "value_text" VARCHAR(100),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "model_dimension_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "model_dimension_model_id_key_key" ON "model_dimension"("model_id", "key");

-- AddForeignKey
ALTER TABLE "model_dimension" ADD CONSTRAINT "model_dimension_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "pump_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;
