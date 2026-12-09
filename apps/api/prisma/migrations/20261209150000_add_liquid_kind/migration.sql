-- Built-in liquids for the viscosity correction: water, glycol mixtures or another liquid
ALTER TABLE "pump_configuration" ADD COLUMN "liquid_kind" VARCHAR(30);
ALTER TABLE "pump_configuration" ADD COLUMN "glycol_pct" DECIMAL(5,1);
