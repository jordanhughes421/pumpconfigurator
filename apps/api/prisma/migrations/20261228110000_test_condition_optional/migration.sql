-- A geometry test may be saved without its speed or diameter when they were not recorded.
-- Its comparison with the predicted curve is then marked approximate.

-- AlterTable
ALTER TABLE "geometry_test_result" ALTER COLUMN "D2_actual_mm" DROP NOT NULL,
ALTER COLUMN "speed_rpm" DROP NOT NULL;
