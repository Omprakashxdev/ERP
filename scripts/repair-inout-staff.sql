\set ON_ERROR_STOP on
\if :{?apply}
\else
  \set apply false
\endif
\if :apply
  BEGIN ISOLATION LEVEL SERIALIZABLE;
\else
  BEGIN READ ONLY;
\endif
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = public, pg_catalog;
DO $repair$
DECLARE
  original "Staff"%ROWTYPE;
  duplicate "Staff"%ROWTYPE;
  login "User"%ROWTYPE;
  fk record;
  referenced boolean;
BEGIN
  SELECT * INTO STRICT original FROM "Staff" WHERE "employeeCode" = 'SAEC156' AND "isActive" AND email IS NULL;
  SELECT * INTO STRICT duplicate FROM "Staff" WHERE "employeeCode" = 'SAEC195' AND "isActive" AND email IS NOT NULL;
  SELECT * INTO STRICT login FROM "User" WHERE lower(email) = lower(duplicate.email) AND "isActive";
  IF original.id <> 'cmwlzf4js002xs1ge95qlcoi4' OR duplicate.id <> 'cmyb7j42d0009s159br24gi05'
    OR login.id <> 'cmyb7j4290007s1593jpjewao' OR original.name <> duplicate.name OR login.name <> original.name
    OR original."regionId" IS NOT NULL OR original."reportingManagerId" IS NOT NULL
    OR (SELECT count(*) FROM "Staff" WHERE lower(email) = lower(login.email)) <> 1
    OR (SELECT count(*) FROM "Task" WHERE "assignedToId" = original.id AND "sourceModule" = 'IN_OUT_REGISTER' AND status = 'OPEN') <> 22
    OR (SELECT count(*) FROM "InOutRegister" WHERE "actionSuggestedStaffId" = original.id) <> 5
    OR (SELECT count(*) FROM "InOutRegisterCcStaff" WHERE "staffId" = original.id) <> 19
  THEN RAISE EXCEPTION 'Identity or assignment counts changed. Review again.'; END IF;
  FOR fk IN SELECT c.conrelid::regclass AS rel, a.attname AS col
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
    WHERE c.confrelid='"Staff"'::regclass AND c.contype='f'
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT FROM %s WHERE %I=$1)', fk.rel, fk.col)
      INTO referenced USING duplicate.id;
    IF referenced THEN RAISE EXCEPTION 'New reference from %.%', fk.rel, fk.col; END IF;
  END LOOP;
  IF EXISTS (
    WITH RECURSIVE managers AS (
      SELECT id, "reportingManagerId" FROM "Staff" WHERE id = duplicate."reportingManagerId"
      UNION
      SELECT s.id, s."reportingManagerId" FROM "Staff" s JOIN managers m ON s.id = m."reportingManagerId"
    ) SELECT FROM managers WHERE id = original.id
  ) THEN RAISE EXCEPTION 'Reporting cycle'; END IF;
  RAISE NOTICE 'Verified SAEC195 -> SAEC156: 5 action entries, 19 CC links, 22 open register tasks';
  IF current_setting('transaction_read_only') = 'on' THEN RETURN; END IF;
  UPDATE "Staff" SET email=NULL, "isActive"=false, "updatedAt"=now() WHERE id=duplicate.id;
  UPDATE "Staff" SET email=login.email, "regionId"=duplicate."regionId",
    "reportingManagerId"=duplicate."reportingManagerId", "updatedAt"=now() WHERE id=original.id;
  INSERT INTO "Notification" (id, "userId", type, priority, title, message, module)
    VALUES (gen_random_uuid()::text, login.id, 'CUSTOM', 'HIGH', 'Register assignments restored',
      'Open In-Out Register to review your action and CC entries, including inward references 062 and 063.', 'inOutRegister');
END
$repair$;
\if :apply
  COMMIT;
\else
  ROLLBACK;
\endif
