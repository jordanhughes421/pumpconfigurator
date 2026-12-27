-- Why a revision was issued although a pump on it failed its checks, and what those checks said
ALTER TABLE "quote_revision" ADD COLUMN "override_reason" VARCHAR(500);
ALTER TABLE "quote_revision" ADD COLUMN "override_blocks" JSONB;

-- These corrections reach the pumps and motors of every company
SELECT set_config('app.all_companies', 'on', false);

-- The sample 60 Hz motors were listed at 50 Hz speeds
UPDATE "motor_option" SET "speed_rpm" = 1765
  WHERE "manufacturer" LIKE '[SAMPLE]%' AND "frequency_hz" = 60 AND "speed_rpm" = 1450;
UPDATE "motor_option" SET "speed_rpm" = 3530
  WHERE "manufacturer" LIKE '[SAMPLE]%' AND "frequency_hz" = 60 AND "speed_rpm" = 2900;

-- A multistage pump was saved with one stage. Pumps on an issued quote stay as they were sold.
UPDATE "pump_configuration" c SET "num_stages" = s."num_stages"
  FROM "pump_size" s
  WHERE s."id" = c."pump_size_id" AND c."num_stages" = 1 AND s."num_stages" > 1
    AND NOT EXISTS (
      SELECT 1 FROM "quote_line" l JOIN "quote_revision" r ON r."quote_id" = l."quote_id"
      WHERE l."configuration_id" = c."id"
    );

SELECT set_config('app.all_companies', '', false);
