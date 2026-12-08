-- Life cycle cost inputs of one pump (running hours, energy price, years, ...); null = defaults
ALTER TABLE "pump_configuration" ADD COLUMN "lcc_inputs" JSONB;
