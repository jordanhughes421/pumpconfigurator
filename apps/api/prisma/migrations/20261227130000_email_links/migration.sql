-- Links sent by email: confirm a sign-up, reset a password, confirm an address.
-- These are accounts tables, shared by all companies, so they carry no row level security.

-- AlterTable
ALTER TABLE "app_user" ADD COLUMN     "email_verified_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "app_invite" ADD COLUMN     "emailed" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "app_email_link" (
    "id" TEXT NOT NULL,
    "purpose" VARCHAR(10) NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "user_id" TEXT,
    "company" VARCHAR(100),
    "name" VARCHAR(100),
    "expires_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_email_link_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_email_link_token_hash_key" ON "app_email_link"("token_hash");

-- CreateIndex
CREATE INDEX "app_email_link_user_id_idx" ON "app_email_link"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "app_email_link_purpose_email_key" ON "app_email_link"("purpose", "email");

-- AddForeignKey
ALTER TABLE "app_email_link" ADD CONSTRAINT "app_email_link_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
