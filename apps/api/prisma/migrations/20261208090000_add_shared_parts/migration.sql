-- Parts shared between pump models: a model's part can point at the part of another
-- model that owns the number, pattern number, revision and price. Additive only.

-- AlterTable
ALTER TABLE "part" ADD COLUMN "shared_part_id" TEXT;

-- CreateIndex
CREATE INDEX "part_shared_part_id_idx" ON "part"("shared_part_id");

-- AddForeignKey
ALTER TABLE "part" ADD CONSTRAINT "part_shared_part_id_fkey" FOREIGN KEY ("shared_part_id") REFERENCES "part"("id") ON DELETE SET NULL ON UPDATE CASCADE;
