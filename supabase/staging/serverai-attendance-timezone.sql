BEGIN;
DO $$
BEGIN
  IF current_setting('haysa.environment',true) IS DISTINCT FROM 'isolated-staging'
    OR current_user <> 'postgres'
    OR to_regprocedure('public.serverai_kitchen_tickets(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Attendance settings require verified isolated staging';
  END IF;
END $$;

ALTER TABLE public.restaurants
  ADD COLUMN attendance_timezone text NOT NULL DEFAULT 'Asia/Kolkata';

CREATE FUNCTION haysa_private.validate_attendance_timezone() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF (NEW.attendance_timezone <> 'UTC' AND position('/' in NEW.attendance_timezone)=0)
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=NEW.attendance_timezone) THEN
    RAISE EXCEPTION 'Choose a valid venue time zone' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION haysa_private.validate_attendance_timezone() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER serverai_validate_attendance_timezone BEFORE INSERT OR UPDATE OF attendance_timezone
  ON public.restaurants FOR EACH ROW EXECUTE FUNCTION haysa_private.validate_attendance_timezone();
COMMIT;
