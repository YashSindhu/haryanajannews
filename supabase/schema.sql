-- Run this entire script in Supabase > SQL Editor.
-- Then create your admin user in Authentication > Users and add that user's UUID below.

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.is_hjn_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;

create table if not exists public.news (
  id uuid primary key default gen_random_uuid(),
  title_hi text not null,
  title_en text,
  summary_hi text not null,
  summary_en text,
  body_hi text not null,
  body_en text,
  category text not null default 'Haryana',
  image_url text,
  is_breaking boolean not null default false,
  status text not null default 'draft' check (status in ('draft','published')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.news enable row level security;
alter table public.admin_users enable row level security;

drop policy if exists "Public can read published news" on public.news;
create policy "Public can read published news" on public.news
for select using (status = 'published' or public.is_hjn_admin());

drop policy if exists "Admins can insert news" on public.news;
create policy "Admins can insert news" on public.news
for insert with check (public.is_hjn_admin());

drop policy if exists "Admins can update news" on public.news;
create policy "Admins can update news" on public.news
for update using (public.is_hjn_admin()) with check (public.is_hjn_admin());

drop policy if exists "Admins can delete news" on public.news;
create policy "Admins can delete news" on public.news
for delete using (public.is_hjn_admin());

-- Admins can check their own membership; public users cannot enumerate admin accounts.
drop policy if exists "Admins can view own admin record" on public.admin_users;
create policy "Admins can view own admin record" on public.admin_users
for select using (user_id = auth.uid());

-- Public image bucket. Only authenticated admins may upload/change/delete files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('news-images','news-images',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Public can view news images" on storage.objects;
create policy "Public can view news images" on storage.objects
for select using (bucket_id = 'news-images');

drop policy if exists "Admins can upload news images" on storage.objects;
create policy "Admins can upload news images" on storage.objects
for insert to authenticated with check (bucket_id = 'news-images' and public.is_hjn_admin());

drop policy if exists "Admins can update news images" on storage.objects;
create policy "Admins can update news images" on storage.objects
for update to authenticated using (bucket_id = 'news-images' and public.is_hjn_admin())
with check (bucket_id = 'news-images' and public.is_hjn_admin());

drop policy if exists "Admins can delete news images" on storage.objects;
create policy "Admins can delete news images" on storage.objects
for delete to authenticated using (bucket_id = 'news-images' and public.is_hjn_admin());

-- Recommended: disable public sign-ups in Supabase Authentication settings.
-- Add your own admin UUID after creating your account:
-- insert into public.admin_users (user_id) values ('PASTE-AUTH-USER-UUID-HERE');
