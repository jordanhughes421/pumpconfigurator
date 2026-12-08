-- The customer's acceptance of a quote through the customer link
ALTER TABLE "quote" ADD COLUMN "accepted_at" TIMESTAMPTZ,
ADD COLUMN "accepted_by" VARCHAR(100),
ADD COLUMN "accepted_email" VARCHAR(200),
ADD COLUMN "accepted_po" VARCHAR(50),
ADD COLUMN "accepted_note" VARCHAR(1000),
ADD COLUMN "accepted_revision" INTEGER;

-- The customer link of a quote
CREATE TABLE "quote_share" (
    "id" TEXT NOT NULL,
    "quote_id" TEXT NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "show_prices" BOOLEAN NOT NULL DEFAULT true,
    "created_by" VARCHAR(100),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "last_viewed_at" TIMESTAMPTZ,

    CONSTRAINT "quote_share_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "quote_share_quote_id_key" ON "quote_share"("quote_id");
CREATE UNIQUE INDEX "quote_share_token_key" ON "quote_share"("token");

ALTER TABLE "quote_share" ADD CONSTRAINT "quote_share_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
