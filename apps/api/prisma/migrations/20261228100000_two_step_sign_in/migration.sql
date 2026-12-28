-- Two-step sign-in: a code from an authenticator app after the password.
-- Accounts tables, shared by all companies, so no row level security is involved.

-- AlterTable
ALTER TABLE "app_user" ADD COLUMN     "two_step_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "two_step_last_used" INTEGER,
ADD COLUMN     "two_step_on_at" TIMESTAMPTZ,
ADD COLUMN     "two_step_secret" VARCHAR(64);

-- AlterTable
ALTER TABLE "company" ADD COLUMN     "two_step_required" BOOLEAN NOT NULL DEFAULT false;
