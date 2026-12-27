-- Data of a pump model that NSF 372 and BABA need. Wetted areas already have a table (component_wetted_area).
ALTER TABLE "pump_model" ADD COLUMN "manufactured_in_us" BOOLEAN;
ALTER TABLE "model_part" ADD COLUMN "component_cost" DECIMAL(12,2), ADD COLUMN "is_domestic" BOOLEAN;
