-- Shop performance tests of built pumps
CREATE TABLE "pump_test" (
    "id" TEXT NOT NULL,
    "configuration_id" TEXT NOT NULL,
    "serial_number" VARCHAR(60),
    "test_date" DATE,
    "tested_by" VARCHAR(100),
    "notes" TEXT,
    "grade" VARCHAR(4) NOT NULL DEFAULT '2B',
    "also" VARCHAR(12) NOT NULL DEFAULT 'efficiency',
    "rated_speed_rpm" DECIMAL(8,1) NOT NULL,
    "guarantee" JSONB NOT NULL,
    "points" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pump_test_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pump_test_configuration_id_idx" ON "pump_test"("configuration_id");
CREATE INDEX "pump_test_serial_number_idx" ON "pump_test"("serial_number");

ALTER TABLE "pump_test" ADD CONSTRAINT "pump_test_configuration_id_fkey" FOREIGN KEY ("configuration_id") REFERENCES "pump_configuration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
