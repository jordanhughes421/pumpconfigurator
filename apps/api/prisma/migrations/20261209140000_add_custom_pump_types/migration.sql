-- CreateTable
CREATE TABLE "custom_pump_type" (
    "code" VARCHAR(10) NOT NULL,
    "base_type_code" VARCHAR(10) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_pump_type_pkey" PRIMARY KEY ("code")
);
