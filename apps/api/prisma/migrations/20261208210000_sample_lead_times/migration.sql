-- Give the sample price book lead times by the same rule as sampleFormulas.leadTimeWeeks,
-- so lead times show without regenerating the book. Real books are not touched.
UPDATE "price_entry" e
SET "lead_time_weeks" = CASE e."kind"
    WHEN 'pump_size' THEN CASE WHEN e."price" >= 15000 THEN 14 WHEN e."price" >= 8000 THEN 10 ELSE 8 END
    WHEN 'motor' THEN CASE WHEN e."price" >= 8000 THEN 10 ELSE 6 END
    WHEN 'baseplate' THEN 4
    WHEN 'seal_type' THEN CASE WHEN e."price" >= 1600 THEN 6 ELSE 3 END
    WHEN 'coupling_type' THEN 2
    WHEN 'construction' THEN CASE WHEN e."price" >= 900 THEN 12 WHEN e."price" > 0 THEN 10 ELSE NULL END
    ELSE NULL END
FROM "price_book" b
WHERE b."id" = e."price_book_id" AND b."is_sample" = true AND e."lead_time_weeks" IS NULL;
