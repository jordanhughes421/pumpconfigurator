-- Bought-in and wrought parts of OH1 and BB1 pumps (bearings, gasket, coupling, guard, shaft,
-- sleeve, seal, key and nut) were offered in casting grades such as "Carbon Steel (Cast)".
-- Give them believable materials, on the standard types and on custom types made from them.
-- A new database is filled by the seed instead, so nothing here applies to it.
BEGIN;

CREATE TEMP TABLE new_option (base_type text, component_key text, material_code text, is_default boolean, cost_tier int) ON COMMIT DROP;
INSERT INTO new_option VALUES
  ('OH1', 'shaft', 'CS_1045', true, 1),
  ('OH1', 'shaft', 'AS_4140', false, 2),
  ('OH1', 'shaft', 'SS_410', false, 2),
  ('OH1', 'shaft', 'SS_316', false, 3),
  ('OH1', 'shaft', 'DSS_2205', false, 4),
  ('OH1', 'shaft_sleeve', 'SS_316', true, 3),
  ('OH1', 'shaft_sleeve', 'SS_410', false, 2),
  ('OH1', 'shaft_sleeve', 'NITRONIC_60', false, 4),
  ('OH1', 'shaft_sleeve', 'DSS_2205', false, 4),
  ('OH1', 'bearing_radial_de', 'BRG_STEEL_52100', true, 1),
  ('OH1', 'bearing_radial_nde', 'BRG_STEEL_52100', true, 1),
  ('OH1', 'bearing_thrust', 'BRG_STEEL_52100', true, 1),
  ('OH1', 'mechanical_seal', 'SS_316', true, 3),
  ('OH1', 'mechanical_seal', 'DSS_2205', false, 4),
  ('OH1', 'mechanical_seal', 'SDSS_2507', false, 5),
  ('OH1', 'mechanical_seal', 'NI_C276', false, 5),
  ('OH1', 'mechanical_seal', 'PKG_GRAPHITE', false, 1),
  ('OH1', 'mechanical_seal', 'PKG_FOOD_GRADE', false, 2),
  ('OH1', 'casing_gasket', 'GSK_COMPRESSED_FIBER', true, 1),
  ('OH1', 'casing_gasket', 'GSK_PTFE_ENVELOPE', false, 2),
  ('OH1', 'casing_gasket', 'GSK_SPIRAL_316_GRAPH', false, 3),
  ('OH1', 'casing_gasket', 'GSK_GRAPHITE_SHEET', false, 2),
  ('OH1', 'impeller_key', 'CS_1045', true, 1),
  ('OH1', 'impeller_key', 'SS_316', false, 3),
  ('OH1', 'impeller_nut', 'CS_1045', true, 1),
  ('OH1', 'impeller_nut', 'SS_316', false, 3),
  ('OH1', 'coupling', 'CS_1045', true, 1),
  ('OH1', 'coupling', 'AS_4140', false, 2),
  ('OH1', 'coupling', 'SS_316', false, 3),
  ('OH1', 'coupling_guard', 'CS_A36', true, 1),
  ('OH1', 'coupling_guard', 'SS_316', false, 3),
  ('BB1', 'shaft', 'CS_1045', true, 1),
  ('BB1', 'shaft', 'AS_4140', false, 2),
  ('BB1', 'shaft', 'SS_410', false, 2),
  ('BB1', 'shaft', 'SS_316', false, 3),
  ('BB1', 'shaft', 'DSS_2205', false, 4);

CREATE TEMP TABLE old_option (base_type text, component_key text, material_code text) ON COMMIT DROP;
INSERT INTO old_option VALUES
  ('OH1', 'shaft', 'CS_WCB'),
  ('OH1', 'shaft', 'SS_CF8M'),
  ('OH1', 'shaft', 'DSS_4A'),
  ('OH1', 'shaft_sleeve', 'SS_CF8M'),
  ('OH1', 'shaft_sleeve', 'DSS_4A'),
  ('OH1', 'bearing_radial_de', 'CS_WCB'),
  ('OH1', 'bearing_radial_nde', 'CS_WCB'),
  ('OH1', 'bearing_thrust', 'CS_WCB'),
  ('OH1', 'mechanical_seal', 'SS_CF8M'),
  ('OH1', 'mechanical_seal', 'DSS_4A'),
  ('OH1', 'casing_gasket', 'CS_WCB'),
  ('OH1', 'casing_gasket', 'SS_CF8M'),
  ('OH1', 'impeller_key', 'CS_WCB'),
  ('OH1', 'impeller_key', 'SS_CF8M'),
  ('OH1', 'impeller_nut', 'CS_WCB'),
  ('OH1', 'impeller_nut', 'SS_CF8M'),
  ('OH1', 'coupling', 'CS_WCB'),
  ('OH1', 'coupling_guard', 'CS_WCB'),
  ('BB1', 'shaft', 'CS_WCB'),
  ('BB1', 'shaft', 'SS_CF8M'),
  ('BB1', 'shaft', 'DSS_4A');

-- The component rows meant: the standard type and every custom type based on it
CREATE TEMP TABLE affected_def ON COMMIT DROP AS
SELECT cd."id", cd."hi_type_code", cd."component_key", t.base_type
FROM (SELECT DISTINCT base_type, component_key FROM new_option) t
JOIN "component_definition" cd ON cd."component_key" = t.component_key
 AND (cd."hi_type_code" = t.base_type
      OR cd."hi_type_code" IN (SELECT "code" FROM "custom_pump_type" WHERE "base_type_code" = t.base_type));

-- 1. Offer the new materials
INSERT INTO "component_material_option" ("id", "component_def_id", "material_id", "model_id", "is_default", "is_standard", "cost_tier")
SELECT gen_random_uuid(), d."id", m."id", NULL, false, true, n.cost_tier
FROM affected_def d
JOIN new_option n ON n.base_type = d.base_type AND n.component_key = d."component_key"
JOIN "material" m ON m."material_code" = n.material_code
WHERE NOT EXISTS (SELECT 1 FROM "component_material_option" o WHERE o."component_def_id" = d."id" AND o."material_id" = m."id" AND o."model_id" IS NULL);

-- 2. Move the default, only where it is still one of the replaced castings
CREATE TEMP TABLE moved_default ON COMMIT DROP AS
SELECT d."id" AS def_id, d."hi_type_code", d."component_key", o."id" AS old_option_id, new_o."id" AS new_option_id
FROM affected_def d
JOIN "component_material_option" o ON o."component_def_id" = d."id" AND o."is_default" AND o."model_id" IS NULL
JOIN "material" om ON om."id" = o."material_id"
JOIN old_option old ON old.base_type = d.base_type AND old.component_key = d."component_key" AND old.material_code = om."material_code"
JOIN new_option n ON n.base_type = d.base_type AND n.component_key = d."component_key" AND n.is_default
JOIN "material" nm ON nm."material_code" = n.material_code
JOIN "component_material_option" new_o ON new_o."component_def_id" = d."id" AND new_o."material_id" = nm."id" AND new_o."model_id" IS NULL;
UPDATE "component_material_option" SET "is_default" = false WHERE "id" IN (SELECT old_option_id FROM moved_default);
UPDATE "component_material_option" SET "is_default" = true WHERE "id" IN (SELECT new_option_id FROM moved_default);

-- 3. Pumps that still have the old casting on a bearing, gasket, coupling or guard get the new
--    default: that casting was filled in by the app. Pumps on a quote that was issued, and parts
--    the model has numbered in the old material, are left as they are.
UPDATE "component_material_selection" s
SET "material_id" = new_o."material_id"
FROM "pump_configuration" c
JOIN "pump_size" z ON z."id" = c."pump_size_id"
JOIN "pump_model" pm ON pm."id" = z."model_id"
JOIN "pump_family" f ON f."id" = pm."family_id"
JOIN moved_default d ON d."hi_type_code" = f."hi_type_code"
JOIN "component_material_option" old_o ON old_o."id" = d.old_option_id
JOIN "component_material_option" new_o ON new_o."id" = d.new_option_id
WHERE s."configuration_id" = c."id"
  AND s."component_key" = d."component_key"
  AND s."material_id" = old_o."material_id"
  AND (s."component_key" LIKE 'bearing\_%' OR s."component_key" IN ('casing_gasket', 'coupling', 'coupling_guard'))
  AND NOT EXISTS (SELECT 1 FROM "quote_line" l JOIN "quote_revision" r ON r."quote_id" = l."quote_id" WHERE l."configuration_id" = c."id")
  AND NOT EXISTS (SELECT 1 FROM "order_pack" p JOIN "quote_line" l ON l."quote_id" = p."quote_id" WHERE l."configuration_id" = c."id")
  AND NOT EXISTS (
    SELECT 1 FROM "model_part" mp WHERE mp."model_id" = pm."id" AND mp."component_def_id" = d.def_id
      AND (mp."materials_customized" OR EXISTS (SELECT 1 FROM "part" n WHERE n."model_part_id" = mp."id" AND n."material_id" = old_o."material_id"))
  );

-- 4. Withdraw a replaced casting where nothing uses it; where something does, keep it as non-standard
CREATE TEMP TABLE withdrawn ON COMMIT DROP AS
SELECT o."id",
  EXISTS (SELECT 1 FROM "component_material_selection" s
          JOIN "pump_configuration" c ON c."id" = s."configuration_id"
          JOIN "pump_size" z ON z."id" = c."pump_size_id"
          JOIN "pump_model" pm ON pm."id" = z."model_id"
          JOIN "pump_family" f ON f."id" = pm."family_id"
          WHERE f."hi_type_code" = d."hi_type_code" AND s."component_key" = d."component_key" AND s."material_id" = o."material_id")
  OR EXISTS (SELECT 1 FROM "model_part" mp JOIN "part" n ON n."model_part_id" = mp."id"
             WHERE mp."component_def_id" = d."id" AND n."material_id" = o."material_id")
  OR EXISTS (SELECT 1 FROM "model_part" mp JOIN "model_construction_material" x ON x."model_part_id" = mp."id"
             WHERE mp."component_def_id" = d."id" AND x."material_id" = o."material_id") AS in_use
FROM affected_def d
JOIN "component_material_option" o ON o."component_def_id" = d."id" AND NOT o."is_default" AND o."model_id" IS NULL
JOIN "material" m ON m."id" = o."material_id"
JOIN old_option old ON old.base_type = d.base_type AND old.component_key = d."component_key" AND old.material_code = m."material_code"
-- Never leave a part without a material
WHERE EXISTS (SELECT 1 FROM "component_material_option" k WHERE k."component_def_id" = d."id" AND k."is_default" AND k."model_id" IS NULL);
UPDATE "component_material_option" SET "is_standard" = false WHERE "id" IN (SELECT "id" FROM withdrawn WHERE in_use);
DELETE FROM "component_material_option" WHERE "id" IN (SELECT "id" FROM withdrawn WHERE NOT in_use);
COMMIT;
