-- The sample BB1 family was saved with the pump type "BB", which is not a type, so its models
-- had no parts list and no certification could be checked. Its type goes back to BB1.
-- Only that family of the main company changes; anywhere else this does nothing.
SELECT set_config('app.all_companies', 'on', false);

UPDATE "pump_family"
SET "hi_type_code" = 'BB1', "updated_at" = now()
WHERE "company_id" = 'main'
  AND "hi_type_code" = 'BB'
  AND "name" = '[SAMPLE] BB1 Axially Split';
