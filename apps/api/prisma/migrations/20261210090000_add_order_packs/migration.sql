-- Order packs: what engineering builds from, frozen when a quote is won
CREATE TABLE "order_pack" (
    "id" TEXT NOT NULL,
    "quote_id" TEXT NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "quote_revision" INTEGER NOT NULL,
    "customer_po" VARCHAR(50),
    "ordered_by" VARCHAR(100),
    "source" VARCHAR(10) NOT NULL DEFAULT 'manual',
    "created_by" VARCHAR(100),
    "notes" TEXT,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_pack_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "order_pack_quote_id_key" ON "order_pack"("quote_id");
CREATE UNIQUE INDEX "order_pack_number_key" ON "order_pack"("number");
ALTER TABLE "order_pack" ADD CONSTRAINT "order_pack_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
