-- Company details and logo shown on printed documents. One row, id "company".
CREATE TABLE "company_settings" (
    "id" VARCHAR(20) NOT NULL,
    "name" VARCHAR(200),
    "contact_line" VARCHAR(300),
    "logo_data_url" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_settings_pkey" PRIMARY KEY ("id")
);
