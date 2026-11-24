-- Data repair only (no schema change) for the "State = Gujarat -> no city
-- selectable" bug. Every City master row was imported without a stateId and
-- the Gujarat State row carried a trailing space, so the State -> City
-- dropdown filter matched nothing. Idempotent: safe to re-run.

-- 1. Normalise State / City names (trim + collapse inner whitespace) unless
--    that would collide with an existing unique name.
UPDATE "State" s
SET "name" = btrim(regexp_replace(s."name", '\s+', ' ', 'g')), "updatedAt" = CURRENT_TIMESTAMP
WHERE s."name" <> btrim(regexp_replace(s."name", '\s+', ' ', 'g'))
  AND NOT EXISTS (
    SELECT 1 FROM "State" o
    WHERE o."id" <> s."id" AND o."name" = btrim(regexp_replace(s."name", '\s+', ' ', 'g'))
  );

UPDATE "City" c
SET "name" = btrim(regexp_replace(c."name", '\s+', ' ', 'g')), "updatedAt" = CURRENT_TIMESTAMP
WHERE c."name" <> btrim(regexp_replace(c."name", '\s+', ' ', 'g'))
  AND NOT EXISTS (
    SELECT 1 FROM "City" o
    WHERE o."id" <> c."id" AND o."name" = btrim(regexp_replace(c."name", '\s+', ' ', 'g'))
  );

-- 2. Link the unassigned, known Gujarat cities to the Gujarat state. Only
--    explicitly listed names with no state yet are touched; cities already
--    linked elsewhere are left alone. No-op if no Gujarat state exists.
UPDATE "City" c
SET "stateId" = g."id", "updatedAt" = CURRENT_TIMESTAMP
FROM "State" g
WHERE lower(btrim(g."name")) = 'gujarat'
  AND c."stateId" IS NULL
  AND lower(btrim(c."name")) IN (
    'ahmedabad', 'amreli', 'anand', 'babra', 'bagasara', 'batva', 'bhanvad',
    'bharuch', 'bhavnagar', 'bhayavadar', 'bhuj', 'chorwad', 'chotila', 'dabhoi',
    'dahod', 'damnagar', 'dhari', 'dhoraji', 'dhrol', 'dwarka', 'gandhidham',
    'gandhinagar', 'godhra', 'gondal', 'halvad', 'jamjodhpur', 'jamnagar',
    'jasdan', 'jetpur', 'junagadh', 'kalavad', 'keshod', 'khambhalia', 'kodinar',
    'kutiyana', 'lalpur', 'lathi', 'manavadar', 'mangrol', 'mehsana', 'morbi',
    'nadiad', 'navsari', 'okha', 'palanpur', 'palitana', 'porbandar', 'rajkot',
    'salaya', 'savarkundla', 'surat', 'surendranagar', 'sutrapada', 'talala',
    'tankara', 'upleta', 'vadodara', 'vanthli', 'vapi', 'veraval', 'viramgam',
    'visavadar', 'wankaner'
  );
