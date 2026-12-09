-- Special requests: asks outside the standard options, approved by engineering with adders
CREATE TABLE "special_request" (
    "id" TEXT NOT NULL,
    "configuration_id" TEXT NOT NULL,
    "category" VARCHAR(20) NOT NULL DEFAULT 'other',
    "title" VARCHAR(200) NOT NULL,
    "details" TEXT,
    "status" VARCHAR(10) NOT NULL DEFAULT 'pending',
    "requested_by" VARCHAR(100),
    "decided_by" VARCHAR(100),
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "price_adder" DECIMAL(12,2),
    "cost_adder" DECIMAL(12,2),
    "lead_time_adder_weeks" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "special_request_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "special_request_configuration_id_idx" ON "special_request"("configuration_id");
CREATE INDEX "special_request_status_idx" ON "special_request"("status");
ALTER TABLE "special_request" ADD CONSTRAINT "special_request_configuration_id_fkey" FOREIGN KEY ("configuration_id") REFERENCES "pump_configuration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
