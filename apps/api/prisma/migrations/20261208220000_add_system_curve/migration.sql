-- The system a pump runs against: static head, friction loss, pumps in parallel or series, variable speed
ALTER TABLE "pump_configuration" ADD COLUMN "system_curve" JSONB;
