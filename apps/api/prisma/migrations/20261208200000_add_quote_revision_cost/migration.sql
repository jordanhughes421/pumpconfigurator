-- AlterTable
ALTER TABLE "quote_revision" ADD COLUMN     "total_cost" DECIMAL(14,2);

-- Internal cost of a miscellaneous item, so pumps with hardware lines still get a margin
ALTER TABLE "misc_item" ADD COLUMN "unit_cost" DECIMAL(12,2);
