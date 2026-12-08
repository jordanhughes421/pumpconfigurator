-- The sample project of the guided tour, and the sample price book it put in use
ALTER TABLE "project" ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "demo_price_book_id" TEXT;
