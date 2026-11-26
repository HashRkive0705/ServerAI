-- Synthetic ServerAI additions to the pinned Portal fixture.
CREATE TABLE public.staff(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants);
CREATE TABLE public.staff_attendance(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants,
  staff_id text NOT NULL REFERENCES public.staff, marked_by uuid, status text NOT NULL);
CREATE TABLE public.guests(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants, name text NOT NULL);
CREATE TABLE public.orders(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants,
  status text NOT NULL CHECK (status IN ('Pending','Preparing','Ready','Served','Cancelled')),
  items jsonb NOT NULL DEFAULT '[]', timeline jsonb NOT NULL DEFAULT '{}');
CREATE TABLE public.waitlist_entries(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants,
  name text NOT NULL, size integer NOT NULL CHECK (size > 0),
  status text NOT NULL CHECK (status IN ('Waiting','Notified','Seated','Cancelled')));
GRANT ALL ON public.guests,public.staff,public.staff_attendance,public.waitlist_entries,public.orders TO anon,authenticated;
GRANT SELECT(name) ON public.guests TO anon;
ALTER TABLE public.guests ENABLE ROW LEVEL SECURITY;
CREATE POLICY old_public_guests ON public.guests USING (true);
ALTER TABLE public.staff_attendance ENABLE ROW LEVEL SECURITY;
CREATE POLICY old_attendance ON public.staff_attendance TO authenticated USING (true) WITH CHECK (true);
INSERT INTO public.staff VALUES
('employee-a','00000000-0000-0000-0000-000000000001'),('employee-b','00000000-0000-0000-0000-000000000002');
INSERT INTO public.guests VALUES
('guest-a','00000000-0000-0000-0000-000000000001','Guest A'),('guest-b','00000000-0000-0000-0000-000000000002','Guest B');
INSERT INTO public.waitlist_entries VALUES
('party-a','00000000-0000-0000-0000-000000000001','Party A',2,'Waiting'),
('party-large','00000000-0000-0000-0000-000000000001','Large Party',5,'Waiting'),
('party-b','00000000-0000-0000-0000-000000000002','Party B',2,'Waiting');
INSERT INTO public.orders(id, restaurant_id, status, items) VALUES
('order-a','00000000-0000-0000-0000-000000000001','Pending','[{"name":"Soup","quantity":1,"price":10}]');

-- Minimal operational shapes exercise policies, not a claimed production export.
DO $$
DECLARE relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['menu_items','inventory_items','inventory_movements',
    'purchase_orders','recipes','recipe_ingredients','ai_insights'] LOOP
    EXECUTE format('CREATE TABLE public.%I (id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants, name text)', relation_name);
    EXECUTE format('GRANT ALL ON public.%I TO anon,authenticated',relation_name);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',relation_name);
    EXECUTE format('CREATE POLICY legacy_tenant_only ON public.%I TO authenticated USING (restaurant_id = (SELECT restaurant_id FROM public.profiles WHERE id=auth.uid())) WITH CHECK (restaurant_id = (SELECT restaurant_id FROM public.profiles WHERE id=auth.uid()))',relation_name);
    EXECUTE format('INSERT INTO public.%I VALUES (''item-a'',''00000000-0000-0000-0000-000000000001'',''A''),(''item-b'',''00000000-0000-0000-0000-000000000002'',''B'')',relation_name);
  END LOOP;
END $$;
