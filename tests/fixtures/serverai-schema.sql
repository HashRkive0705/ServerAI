-- Synthetic ServerAI additions to the pinned Portal fixture.
CREATE TABLE public.staff(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants);
CREATE TABLE public.staff_attendance(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants,
  staff_id text NOT NULL REFERENCES public.staff, marked_by uuid, status text NOT NULL);
CREATE TABLE public.guests(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants, name text NOT NULL);
CREATE TABLE public.orders(id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants,
  status text NOT NULL CHECK (status IN ('Pending','Preparing','Ready','Served','Completed','Cancelled')),
  items jsonb NOT NULL DEFAULT '[]', timeline jsonb NOT NULL DEFAULT '{}',
  total numeric, payment_status text DEFAULT 'Unpaid', payment_method text,
  table_no text, customer_name text, time text, special_instructions text, created_at timestamptz NOT NULL DEFAULT now());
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
  FOREACH relation_name IN ARRAY ARRAY['menu_items',
    'recipes','recipe_ingredients','ai_insights'] LOOP
    EXECUTE format('CREATE TABLE public.%I (id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants, name text)', relation_name);
    EXECUTE format('GRANT ALL ON public.%I TO anon,authenticated',relation_name);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',relation_name);
    EXECUTE format('CREATE POLICY legacy_tenant_only ON public.%I TO authenticated USING (restaurant_id = (SELECT restaurant_id FROM public.profiles WHERE id=auth.uid())) WITH CHECK (restaurant_id = (SELECT restaurant_id FROM public.profiles WHERE id=auth.uid()))',relation_name);
    EXECUTE format('INSERT INTO public.%I VALUES (''item-a'',''00000000-0000-0000-0000-000000000001'',''A''),(''item-b'',''00000000-0000-0000-0000-000000000002'',''B'')',relation_name);
  END LOOP;
END $$;
ALTER TABLE public.recipes ADD COLUMN menu_item_id text;
ALTER TABLE public.menu_items ADD COLUMN price numeric;
ALTER TABLE public.recipe_ingredients ADD COLUMN recipe_id text, ADD COLUMN inventory_item_id text,
  ADD COLUMN quantity numeric, ADD COLUMN unit text;

CREATE TABLE public.inventory_items (
  id text PRIMARY KEY, restaurant_id uuid NOT NULL REFERENCES public.restaurants, name text NOT NULL,
  current_stock numeric NOT NULL, min_stock numeric NOT NULL, status text NOT NULL,
  unit text NOT NULL DEFAULT 'kg',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL REFERENCES public.restaurants,
  inventory_item_id text NOT NULL REFERENCES public.inventory_items,
  order_id text REFERENCES public.orders,
  quantity_change numeric NOT NULL, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.inventory_items (id, restaurant_id, name, current_stock, min_stock, status) VALUES
('item-a','00000000-0000-0000-0000-000000000001','A',1,5,'Low Stock'),
('item-b','00000000-0000-0000-0000-000000000002','B',8,5,'In Stock');
INSERT INTO public.inventory_movements (id, restaurant_id, inventory_item_id, quantity_change, reason)
VALUES ('00000000-0000-0000-0000-000000000082','00000000-0000-0000-0000-000000000001','item-a',1,'Opening balance');

CREATE TABLE public.purchase_orders (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants,
  inventory_item_id text NOT NULL REFERENCES public.inventory_items,
  supplier text NOT NULL,
  quantity numeric NOT NULL,
  total_price numeric NOT NULL,
  status text NOT NULL
);
INSERT INTO public.purchase_orders (id, restaurant_id, inventory_item_id, supplier, quantity, total_price, status) VALUES
('item-a','00000000-0000-0000-0000-000000000001','item-a','Fixture A',2,20,'Placed'),
('item-b','00000000-0000-0000-0000-000000000002','item-b','Fixture B',2,20,'Placed');
