-- Sticky Wings PH: Supabase setup
--
-- Run this once in the Supabase dashboard: SQL Editor → New query → paste → Run.
-- Then put these in .env (locally) and in Vercel → Project → Settings → Environment Variables:
--   SUPABASE_URL=https://your-project-ref.supabase.co
--   SUPABASE_SERVICE_ROLE_KEY=...        (Project Settings → API → service_role; server-side only)
--   SUPABASE_BUCKET=menu-photos          (optional: this is the default)
--
-- The site keeps one row in app_state holding everything the store page changes:
--   { storeOpen, soldOut: [], soldOutFlavors: [], design, prices: {}, photos: {}, sessionSecret }
-- "prices" is { "itemId:variantId": price } and "photos" is { "itemId": photo URL }.
-- config/menu.json stays the base menu; these are the changes on top of it.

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
