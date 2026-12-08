-- CreateTable
CREATE TABLE "document_link" (
    "id" TEXT NOT NULL,
    "owner_kind" VARCHAR(20) NOT NULL,
    "owner_id" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'drawing',
    "number" VARCHAR(100),
    "title" VARCHAR(200),
    "url" VARCHAR(1000),
    "revision" VARCHAR(10),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_link_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "document_link_owner_kind_owner_id_idx" ON "document_link"("owner_kind", "owner_id");
