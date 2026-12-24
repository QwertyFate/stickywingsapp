-- Sticky Wings PH: Supabase setup
--
-- Run this once in the Supabase dashboard: SQL Editor → New query → paste → Run.
-- (Run it again after an update: every statement is safe to repeat.)
-- Or let the site run it for you: set SUPABASE_ACCESS_TOKEN (a personal access token) and the server runs
-- this file on boot whenever one of the tables is missing. The service role key cannot do that: the REST API
-- only reads and writes rows, it cannot run CREATE TABLE.
-- Then put these in .env (locally) and in Vercel → Project → Settings → Environment Variables:
--   SUPABASE_URL=https://your-project-ref.supabase.co
--   SUPABASE_SERVICE_ROLE_KEY=...        (Project Settings → API → service_role; server-side only)
--   SUPABASE_BUCKET=menu-photos          (optional: this is the default)
--   SUPABASE_ACCESS_TOKEN=sbp_...        (optional: lets the site create the tables on a fresh project)
--   SUPABASE_PROJECT_REF=...             (optional: only if SUPABASE_URL is not https://<ref>.supabase.co)
--
-- What the site keeps in Supabase:
--   app_state         one row, the store page's switches: { storeOpen, soldOut: [], soldOutFlavors: [], design,
--                     prices: {}, photos: {}, photoRefs: {}, sessionSecret }. "prices" is { "itemId:variantId": price }
--                     and "photos" is { "itemId": photo URL }.
--   menu_categories   every category on the menu, in order (position).
--   menu_items        every food on the menu, in order, with its sizes and prices in "variants".
--                     On the very first run the site fills these two from config/menu.json (plus anything the store
--                     page had added before); after that the store page edits them directly.
--   orders            one row per order sent from the ordering page, so the store page keeps the full history.
--
-- The anon/public keys cannot read or write any of these tables: the site uses the service role key on the server
-- and the browser never talks to Supabase directly.

create table if not exists public.app_state (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

comment on table public.app_state is 'Sticky Wings PH store state. One row, id = ''main''. Written by the site with the service role key.';

-- Row level security with no policies: the anon/public keys can neither read nor write this table.
-- The site uses the service role key, which bypasses RLS, and the browser never talks to Supabase directly.
alter table public.app_state enable row level security;

-- Keep updated_at current on every save.
create or replace function public.app_state_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists app_state_touch on public.app_state;
create trigger app_state_touch
  before insert or update on public.app_state
  for each row execute function public.app_state_touch();

-- The one row the site reads and writes.
insert into public.app_state (id, data)
values ('main', '{}'::jsonb)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- The menu: categories and the foods in them. The ordering page reads these
-- through the site; the store page adds, edits and removes them.
-- ---------------------------------------------------------------------------

create table if not exists public.menu_categories (
  id text primary key,
  name text not null,
  position integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id text primary key,
  category_id text not null references public.menu_categories (id) on delete cascade,
  name text not null,
  description text not null default '',
  badge text not null default '',
  image text not null default '',
  confirmed boolean not null default true,
  variants jsonb not null default '[]'::jsonb,
  position integer not null default 0,
  updated_at timestamptz not null default now()
);

comment on table public.menu_items is 'Sticky Wings PH menu foods. variants: [{ id, name, price, flavors }] (flavors = how many sauces a customer may pick with that size).';

create index if not exists menu_items_category_idx on public.menu_items (category_id, position);

-- Row level security with no policies: only the service role key (the site) may read or write.
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;

drop trigger if exists menu_categories_touch on public.menu_categories;
create trigger menu_categories_touch
  before insert or update on public.menu_categories
  for each row execute function public.app_state_touch();

drop trigger if exists menu_items_touch on public.menu_items;
create trigger menu_items_touch
  before insert or update on public.menu_items
  for each row execute function public.app_state_touch();

-- ---------------------------------------------------------------------------
-- Orders: every order sent from the ordering page. The store page lists them,
-- marks them done or cancelled, and can delete them.
-- ---------------------------------------------------------------------------

create table if not exists public.orders (
  id text primary key,
  code text not null default '',
  client_ref text not null unique,
  created_at timestamptz not null default now(),
  status text not null default 'new',
  order_type text not null default 'delivery',
  payment text not null default '',
  customer jsonb not null default '{}'::jsonb,
  notes text not null default '',
  lines jsonb not null default '[]'::jsonb,
  subtotal numeric not null default 0,
  delivery_fee numeric not null default 0,
  total numeric not null default 0,
  distance_km numeric,
  distance_source text not null default '',
  message text not null default '',
  updated_at timestamptz not null default now()
);

comment on table public.orders is 'Sticky Wings PH orders sent from the ordering page. client_ref is the page''s own reference, so a double tap or a retry never makes a second order. status: new, done or cancelled.';

create index if not exists orders_created_idx on public.orders (created_at desc);
create index if not exists orders_status_idx on public.orders (status, created_at desc);

alter table public.orders enable row level security;

drop trigger if exists orders_touch on public.orders;
create trigger orders_touch
  before insert or update on public.orders
  for each row execute function public.app_state_touch();

-- ---------------------------------------------------------------------------
-- Photos: a public Storage bucket. The site uploads with the service role key
-- and saves the file's public URL in app_state.data.photos[itemId].
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-photos', 'menu-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Anyone may look at the photos (the menu shows them with a plain <img>); only the service role key may upload or delete.
drop policy if exists "menu photos are public" on storage.objects;
create policy "menu photos are public"
  on storage.objects for select
  to public
  using (bucket_id = 'menu-photos');
