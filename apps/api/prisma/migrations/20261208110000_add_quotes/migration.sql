-- CreateTable
CREATE TABLE "quote" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "number" VARCHAR(20) NOT NULL,
    "customer_name" VARCHAR(200),
    "customer_ref" VARCHAR(100),
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "discount_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "validity_days" INTEGER NOT NULL DEFAULT 30,
    "lead_time" VARCHAR(100),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_line" (
    "id" TEXT NOT NULL,
    "quote_id" TEXT NOT NULL,
    "configuration_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "quote_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_revision" (
    "id" TEXT NOT NULL,
    "quote_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "note" VARCHAR(300),
    "snapshot" JSONB NOT NULL,
    "issued_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quote_revision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quote_number_key" ON "quote"("number");

-- CreateIndex
CREATE INDEX "quote_project_id_idx" ON "quote"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "quote_line_quote_id_configuration_id_key" ON "quote_line"("quote_id", "configuration_id");

-- CreateIndex
CREATE UNIQUE INDEX "quote_revision_quote_id_revision_key" ON "quote_revision"("quote_id", "revision");

-- AddForeignKey
ALTER TABLE "quote" ADD CONSTRAINT "quote_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_line" ADD CONSTRAINT "quote_line_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_line" ADD CONSTRAINT "quote_line_configuration_id_fkey" FOREIGN KEY ("configuration_id") REFERENCES "pump_configuration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_revision" ADD CONSTRAINT "quote_revision_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;


