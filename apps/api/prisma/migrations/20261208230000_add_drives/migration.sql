-- Motor full load current, variable speed drives, and the drive chosen on a pump
ALTER TABLE "motor_option" ADD COLUMN "full_load_amps" DECIMAL(8,1);

CREATE TABLE "drive_option" (
    "id" TEXT NOT NULL,
    "manufacturer" VARCHAR(100),
    "model_number" VARCHAR(100) NOT NULL,
    "power_kw" DECIMAL(10,2) NOT NULL,
    "output_current_a" DECIMAL(8,1) NOT NULL,
    "voltage" VARCHAR(20) NOT NULL,
    "phase_in" INTEGER NOT NULL DEFAULT 3,
    "enclosure" VARCHAR(30) NOT NULL,
    "has_bypass" BOOLEAN NOT NULL DEFAULT false,
    "harmonic_mitigation" VARCHAR(50),
    "efficiency_pct" DECIMAL(5,2),
    "weight_kg" DECIMAL(10,2),
    "ul_listed" BOOLEAN NOT NULL DEFAULT false,
    "domestic_manufactured" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,

    CONSTRAINT "drive_option_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "pump_configuration" ADD COLUMN "drive_option_id" TEXT;
ALTER TABLE "pump_configuration" ADD CONSTRAINT "pump_configuration_drive_option_id_fkey" FOREIGN KEY ("drive_option_id") REFERENCES "drive_option"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Sample motor and drive ranges, only for a database that already holds the sample catalog.
-- The same rows are in the seed (fixtures/driveOptions.ts); both skip rows that exist.
INSERT INTO "motor_option" ("id", "manufacturer", "model_number", "power_kw", "power_hp", "speed_rpm", "poles", "voltage", "phase", "frequency_hz", "enclosure", "frame", "efficiency_class", "full_load_efficiency", "full_load_amps", "service_factor", "is_inverter_duty", "domestic_manufactured")
SELECT gen_random_uuid(), v.* FROM (VALUES
  ('[SAMPLE] Motors Inc', 'SM-1HP-4P-PE', 0.75, 1, 1780, 4, '460V', 3, 60, 'TEFC', '143T', 'IE3', 85.5, 1.5, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-1.5HP-4P-PE', 1.12, 1.5, 1780, 4, '460V', 3, 60, 'TEFC', '145T', 'IE3', 86.5, 2.2, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-2HP-4P-PE', 1.49, 2, 1780, 4, '460V', 3, 60, 'TEFC', '145T', 'IE3', 86.5, 2.9, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-3HP-4P-PE', 2.24, 3, 1780, 4, '460V', 3, 60, 'TEFC', '182T', 'IE3', 89.5, 4.2, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-5HP-4P-PE', 3.73, 5, 1780, 4, '460V', 3, 60, 'TEFC', '184T', 'IE3', 89.5, 6.7, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-7.5HP-4P-PE', 5.6, 7.5, 1780, 4, '460V', 3, 60, 'TEFC', '213T', 'IE3', 91.7, 9.7, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-10HP-4P-PE', 7.46, 10, 1780, 4, '460V', 3, 60, 'TEFC', '215T', 'IE3', 91.7, 12.6, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-15HP-4P-PE', 11.19, 15, 1780, 4, '460V', 3, 60, 'TEFC', '254T', 'IE3', 92.4, 18.7, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-20HP-4P-PE', 14.92, 20, 1780, 4, '460V', 3, 60, 'TEFC', '256T', 'IE3', 93, 24.8, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-25HP-4P-PE', 18.65, 25, 1780, 4, '460V', 3, 60, 'TEFC', '284T', 'IE3', 93.6, 30.5, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-30HP-4P-PE', 22.38, 30, 1780, 4, '460V', 3, 60, 'TEFC', '286T', 'IE3', 93.6, 36.5, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-40HP-4P-PE', 29.84, 40, 1780, 4, '460V', 3, 60, 'TEFC', '324T', 'IE3', 94.1, 48, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-50HP-4P-PE', 37.3, 50, 1780, 4, '460V', 3, 60, 'TEFC', '326T', 'IE3', 94.5, 60, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-60HP-4P-PE', 44.76, 60, 1780, 4, '460V', 3, 60, 'TEFC', '364T', 'IE3', 95, 71, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-75HP-4P-PE', 55.95, 75, 1780, 4, '460V', 3, 60, 'TEFC', '365T', 'IE3', 95.4, 88, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-100HP-4P-PE', 74.6, 100, 1780, 4, '460V', 3, 60, 'TEFC', '405T', 'IE3', 95.4, 118, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-125HP-4P-PE', 93.25, 125, 1780, 4, '460V', 3, 60, 'TEFC', '444T', 'IE3', 95.4, 147, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-150HP-4P-PE', 111.9, 150, 1780, 4, '460V', 3, 60, 'TEFC', '445T', 'IE3', 95.8, 174, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-200HP-4P-PE', 149.2, 200, 1780, 4, '460V', 3, 60, 'TEFC', '447T', 'IE3', 96.2, 230, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-250HP-4P-PE', 186.5, 250, 1780, 4, '460V', 3, 60, 'TEFC', '449T', 'IE3', 96.2, 288, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-5HP-2P-PE', 3.73, 5, 3560, 2, '460V', 3, 60, 'TEFC', '184T', 'IE3', 88.5, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-7.5HP-2P-PE', 5.6, 7.5, 3560, 2, '460V', 3, 60, 'TEFC', '213T', 'IE3', 89.5, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-10HP-2P-PE', 7.46, 10, 3560, 2, '460V', 3, 60, 'TEFC', '215T', 'IE3', 90.2, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-15HP-2P-PE', 11.19, 15, 3560, 2, '460V', 3, 60, 'TEFC', '254T', 'IE3', 91, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-20HP-2P-PE', 14.92, 20, 3560, 2, '460V', 3, 60, 'TEFC', '256T', 'IE3', 91, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-25HP-2P-PE', 18.65, 25, 3560, 2, '460V', 3, 60, 'TEFC', '284TS', 'IE3', 91.7, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-30HP-2P-PE', 22.38, 30, 3560, 2, '460V', 3, 60, 'TEFC', '286TS', 'IE3', 91.7, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-40HP-2P-PE', 29.84, 40, 3560, 2, '460V', 3, 60, 'TEFC', '324TS', 'IE3', 92.4, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-50HP-2P-PE', 37.3, 50, 3560, 2, '460V', 3, 60, 'TEFC', '326TS', 'IE3', 93, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-60HP-2P-PE', 44.76, 60, 3560, 2, '460V', 3, 60, 'TEFC', '364TS', 'IE3', 93.6, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-75HP-2P-PE', 55.95, 75, 3560, 2, '460V', 3, 60, 'TEFC', '365TS', 'IE3', 93.6, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-100HP-2P-PE', 74.6, 100, 3560, 2, '460V', 3, 60, 'TEFC', '405TS', 'IE3', 94.1, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-5HP-6P-PE', 3.73, 5, 1180, 6, '460V', 3, 60, 'TEFC', '215T', 'IE3', 89.5, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-7.5HP-6P-PE', 5.6, 7.5, 1180, 6, '460V', 3, 60, 'TEFC', '254T', 'IE3', 91, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-10HP-6P-PE', 7.46, 10, 1180, 6, '460V', 3, 60, 'TEFC', '256T', 'IE3', 91, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-15HP-6P-PE', 11.19, 15, 1180, 6, '460V', 3, 60, 'TEFC', '284T', 'IE3', 91.7, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-20HP-6P-PE', 14.92, 20, 1180, 6, '460V', 3, 60, 'TEFC', '286T', 'IE3', 91.7, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-25HP-6P-PE', 18.65, 25, 1180, 6, '460V', 3, 60, 'TEFC', '324T', 'IE3', 93, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-30HP-6P-PE', 22.38, 30, 1180, 6, '460V', 3, 60, 'TEFC', '326T', 'IE3', 93, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-40HP-6P-PE', 29.84, 40, 1180, 6, '460V', 3, 60, 'TEFC', '364T', 'IE3', 94.1, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-50HP-6P-PE', 37.3, 50, 1180, 6, '460V', 3, 60, 'TEFC', '365T', 'IE3', 94.1, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-60HP-6P-PE', 44.76, 60, 1180, 6, '460V', 3, 60, 'TEFC', '404T', 'IE3', 94.5, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-75HP-6P-PE', 55.95, 75, 1180, 6, '460V', 3, 60, 'TEFC', '405T', 'IE3', 94.5, NULL::numeric, 1.15, true, true),
  ('[SAMPLE] Motors Inc', 'SM-100HP-6P-PE', 74.6, 100, 1180, 6, '460V', 3, 60, 'TEFC', '444T', 'IE3', 95, NULL::numeric, 1.15, true, true)
) AS v("manufacturer", "model_number", "power_kw", "power_hp", "speed_rpm", "poles", "voltage", "phase", "frequency_hz", "enclosure", "frame", "efficiency_class", "full_load_efficiency", "full_load_amps", "service_factor", "is_inverter_duty", "domestic_manufactured")
WHERE EXISTS (SELECT 1 FROM "motor_option" WHERE "manufacturer" LIKE '[SAMPLE]%')
  AND NOT EXISTS (SELECT 1 FROM "motor_option" m WHERE m."model_number" = v."model_number");

INSERT INTO "drive_option" ("id", "manufacturer", "model_number", "power_kw", "output_current_a", "voltage", "phase_in", "enclosure", "has_bypass", "harmonic_mitigation", "efficiency_pct", "ul_listed", "domestic_manufactured")
SELECT gen_random_uuid(), v.* FROM (VALUES
  ('[SAMPLE] Drives Co', 'SD-1HP-480-N1', 0.75, 2.1, '480V', 3, 'NEMA 1', false, NULL::text, 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-2HP-480-N1', 1.49, 3.4, '480V', 3, 'NEMA 1', false, NULL::text, 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-3HP-480-N1', 2.24, 4.8, '480V', 3, 'NEMA 1', false, NULL::text, 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-5HP-480-N1', 3.73, 7.6, '480V', 3, 'NEMA 1', false, NULL::text, 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-7.5HP-480-N1', 5.6, 11, '480V', 3, 'NEMA 1', false, NULL::text, 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-10HP-480-N1', 7.46, 14, '480V', 3, 'NEMA 1', false, '5% line reactor', 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-15HP-480-N1', 11.19, 21, '480V', 3, 'NEMA 1', false, '5% line reactor', 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-20HP-480-N1', 14.92, 27, '480V', 3, 'NEMA 1', false, '5% line reactor', 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-25HP-480-N1', 18.65, 34, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-30HP-480-N1', 22.38, 40, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-40HP-480-N1', 29.84, 52, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-50HP-480-N1', 37.3, 65, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-60HP-480-N1', 44.76, 77, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-75HP-480-N1', 55.95, 96, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-100HP-480-N1', 74.6, 124, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-125HP-480-N1', 93.25, 156, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-150HP-480-N1', 111.9, 180, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-200HP-480-N1', 149.2, 240, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-250HP-480-N1', 186.5, 302, '480V', 3, 'NEMA 1', false, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-10HP-480-N12B', 7.46, 14, '480V', 3, 'NEMA 12', true, '5% line reactor', 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-15HP-480-N12B', 11.19, 21, '480V', 3, 'NEMA 12', true, '5% line reactor', 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-20HP-480-N12B', 14.92, 27, '480V', 3, 'NEMA 12', true, '5% line reactor', 97, true, true),
  ('[SAMPLE] Drives Co', 'SD-25HP-480-N12B', 18.65, 34, '480V', 3, 'NEMA 12', true, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-30HP-480-N12B', 22.38, 40, '480V', 3, 'NEMA 12', true, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-40HP-480-N12B', 29.84, 52, '480V', 3, 'NEMA 12', true, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-50HP-480-N12B', 37.3, 65, '480V', 3, 'NEMA 12', true, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-60HP-480-N12B', 44.76, 77, '480V', 3, 'NEMA 12', true, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-75HP-480-N12B', 55.95, 96, '480V', 3, 'NEMA 12', true, '5% line reactor', 97.5, true, true),
  ('[SAMPLE] Drives Co', 'SD-100HP-480-N12B', 74.6, 124, '480V', 3, 'NEMA 12', true, '5% line reactor', 97.5, true, true)
) AS v("manufacturer", "model_number", "power_kw", "output_current_a", "voltage", "phase_in", "enclosure", "has_bypass", "harmonic_mitigation", "efficiency_pct", "ul_listed", "domestic_manufactured")
WHERE EXISTS (SELECT 1 FROM "motor_option" WHERE "manufacturer" LIKE '[SAMPLE]%');

-- Give the sample price book prices for the motors and drives it does not have yet, by the
-- same rules as sampleFormulas in pricing.ts. Real books are not touched.
INSERT INTO "price_entry" ("id", "price_book_id", "kind", "ref_id", "price", "cost", "lead_time_weeks")
SELECT gen_random_uuid(), b."id", 'motor', m."id", p."price", ROUND(p."price" * 0.62, 2), CASE WHEN p."price" >= 8000 THEN 10 ELSE 6 END
FROM "price_book" b
CROSS JOIN "motor_option" m
CROSS JOIN LATERAL (SELECT ROUND((400 + 95 * m."power_kw") / 10) * 10 AS "price") p
WHERE b."is_sample" = true
  AND NOT EXISTS (SELECT 1 FROM "price_entry" e WHERE e."price_book_id" = b."id" AND e."kind" = 'motor' AND e."ref_id" = m."id");

INSERT INTO "price_entry" ("id", "price_book_id", "kind", "ref_id", "price", "cost", "lead_time_weeks")
SELECT gen_random_uuid(), b."id", 'drive', d."id", p."price", ROUND(p."price" * 0.62, 2), CASE WHEN p."price" >= 8000 THEN 8 ELSE 4 END
FROM "price_book" b
CROSS JOIN "drive_option" d
CROSS JOIN LATERAL (SELECT ROUND((700 + 120 * d."power_kw") * (CASE WHEN d."has_bypass" THEN 1.6 ELSE 1 END) / 10) * 10 AS "price") p
WHERE b."is_sample" = true;
