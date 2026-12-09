-- US DOE pump standard: equipment class, basic model and PEI entered per model, with
-- optional values of a size's own. Entered by the manufacturer, never calculated.
ALTER TABLE "pump_model" ADD COLUMN "doe_class" VARCHAR(20),
  ADD COLUMN "doe_basic_model" VARCHAR(100),
  ADD COLUMN "pei_cl" DECIMAL(4,2),
  ADD COLUMN "pei_vl" DECIMAL(4,2);
ALTER TABLE "pump_size" ADD COLUMN "doe_basic_model" VARCHAR(100),
  ADD COLUMN "pei_cl" DECIMAL(4,2),
  ADD COLUMN "pei_vl" DECIMAL(4,2);
