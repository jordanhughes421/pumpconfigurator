-- Price books and their entries. Additive only.

-- CreateTable
CREATE TABLE "price_book" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "is_sample" BOOLEAN NOT NULL DEFAULT false,
    "effective_from" DATE,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_book_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_entry" (
    "id" TEXT NOT NULL,
    "price_book_id" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "ref_id" VARCHAR(60) NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "cost" DECIMAL(12,2),
    "lead_time_weeks" INTEGER,

    CONSTRAINT "price_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "price_entry_price_book_id_kind_ref_id_key" ON "price_entry"("price_book_id", "kind", "ref_id");

-- AddForeignKey
ALTER TABLE "price_entry" ADD CONSTRAINT "price_entry_price_book_id_fkey" FOREIGN KEY ("price_book_id") REFERENCES "price_book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
