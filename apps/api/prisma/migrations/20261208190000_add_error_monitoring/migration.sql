-- CreateTable
CREATE TABLE "error_group" (
    "id" TEXT NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "message" TEXT NOT NULL,
    "stack" TEXT,
    "location" VARCHAR(300),
    "release" VARCHAR(40),
    "user_agent" VARCHAR(300),
    "user_name" VARCHAR(200),
    "count" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ,
    "alerted_at" TIMESTAMPTZ,

    CONSTRAINT "error_group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitoring_settings" (
    "id" VARCHAR(20) NOT NULL,
    "webhook_url" VARCHAR(500),
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "monitoring_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "error_group_fingerprint_key" ON "error_group"("fingerprint");

-- CreateIndex
CREATE INDEX "idx_error_group_open" ON "error_group"("resolved_at", "last_seen_at");
