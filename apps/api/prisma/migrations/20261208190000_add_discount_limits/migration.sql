-- AlterTable
ALTER TABLE "company_settings" ADD COLUMN     "max_discount_engineering_pct" DECIMAL(5,2),
ADD COLUMN     "max_discount_sales_pct" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "quote" ADD COLUMN     "discount_approved_at" TIMESTAMPTZ,
ADD COLUMN     "discount_approved_by" VARCHAR(100),
ADD COLUMN     "discount_approved_pct" DECIMAL(5,2);
