-- Synthetic contract fixture. Not a schema export or a production bootstrap.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,phone text,phone_confirmed_at timestamptz,email text,
 email_confirmed_at timestamptz,raw_user_meta_data jsonb DEFAULT '{}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
CREATE TABLE public.restaurants(id uuid PRIMARY KEY,name text NOT NULL,city text,address text,logo_url text,
 status text NOT NULL DEFAULT 'active',slug text,description text,phone text,email text,opening_hours text);
CREATE TABLE public.profiles(id uuid PRIMARY KEY REFERENCES auth.users(id),role text NOT NULL,restaurant_id uuid REFERENCES public.restaurants(id),full_name text,phone text,email text);
CREATE TABLE public.customer_profiles(id uuid PRIMARY KEY,name text NOT NULL,phone text NOT NULL UNIQUE,city text,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.tables(id text PRIMARY KEY,restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
 table_number text,capacity integer NOT NULL,section text,status text NOT NULL DEFAULT 'Vacant',current_guest text);
CREATE TABLE public.reservations(id text PRIMARY KEY,restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
 customer_id uuid REFERENCES auth.users(id),guest_name text NOT NULL,phone text,time text,party_size integer,
 table_no text,status text NOT NULL CHECK(status IN ('Expected','Seated','Completed','Cancelled')),notes text,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated,anon;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_own_profile ON public.profiles TO authenticated USING(id=auth.uid()) WITH CHECK(id=auth.uid());
ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_public_restaurant ON public.restaurants FOR SELECT USING(status='active');
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public customer can view reservations" ON public.reservations FOR SELECT USING(true);
CREATE POLICY "Public customer can update reservations" ON public.reservations FOR UPDATE USING(true) WITH CHECK(true);
ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public customer can view customer_profiles" ON public.customer_profiles FOR SELECT USING(true);
CREATE POLICY "Public customer can update customer_profiles" ON public.customer_profiles FOR UPDATE USING(true) WITH CHECK(true);
INSERT INTO auth.users(id,phone,phone_confirmed_at) VALUES
 ('00000000-0000-0000-0000-000000000011','+15550000011',now()),
 ('00000000-0000-0000-0000-000000000012','+15550000012',now()),
 ('00000000-0000-0000-0000-000000000021','+15550000021',now()),
 ('00000000-0000-0000-0000-000000000022','+15550000022',now());
INSERT INTO public.restaurants(id,name,city) VALUES
 ('00000000-0000-0000-0000-000000000001','Synthetic Venue A','Chennai'),
 ('00000000-0000-0000-0000-000000000002','Synthetic Venue B','Delhi');
INSERT INTO public.profiles(id,role,restaurant_id) VALUES
 ('00000000-0000-0000-0000-000000000011','customer',null),
 ('00000000-0000-0000-0000-000000000012','customer',null),
 ('00000000-0000-0000-0000-000000000021','manager','00000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000022','manager','00000000-0000-0000-0000-000000000002');
INSERT INTO public.tables(id,restaurant_id,capacity,table_number) VALUES
 ('synthetic-table-a','00000000-0000-0000-0000-000000000001',4,'1'),
 ('synthetic-table-b','00000000-0000-0000-0000-000000000002',6,'1');
-- Reproduce the unsafe provisioning behavior verified in the supplied metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
begin
  insert into public.profiles (id, restaurant_id, full_name, phone, email, role)
  values (
    new.id,
    '00000000-0000-0000-0000-000000000001',
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1), 'Staff Member'),
    new.phone,
    new.email,
    coalesce(new.raw_user_meta_data->>'role', 'staff')
  )
  on conflict (id) do nothing;
  return new;
end;
$function$
;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
