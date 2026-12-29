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

create index if not exists news_status_published_idx
  on public.news (status, published_at desc nulls last, created_at desc);

create index if not exists news_category_idx
  on public.news (category);

create or replace function public.set_hjn_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_news_updated_at on public.news;
create trigger trg_news_updated_at
  before update on public.news
  for each row execute function public.set_hjn_updated_at();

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

-- Recommended: keep Admin access restricted strictly to UUIDs listed in public.admin_users.
-- Public reader sign-up (optional) NEVER grants admin rights.
-- Add your own admin UUID after creating your account:
-- insert into public.admin_users (user_id) values ('PASTE-AUTH-USER-UUID-HERE');

-- ============================================================
-- OPTIONAL READER FEATURES (Bookmarks, Likes & Comments)
-- Safe to run on top of existing schema.
-- ============================================================

create table if not exists public.bookmarks (
  user_id uuid not null references auth.users(id) on delete cascade,
  news_id uuid not null references public.news(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, news_id)
);

alter table public.bookmarks enable row level security;

drop policy if exists "Users read own bookmarks" on public.bookmarks;
create policy "Users read own bookmarks" on public.bookmarks
for select using (user_id = auth.uid());

drop policy if exists "Users insert own bookmarks" on public.bookmarks;
create policy "Users insert own bookmarks" on public.bookmarks
for insert with check (user_id = auth.uid());

drop policy if exists "Users delete own bookmarks" on public.bookmarks;
create policy "Users delete own bookmarks" on public.bookmarks
for delete using (user_id = auth.uid());

create table if not exists public.article_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  news_id uuid not null references public.news(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, news_id)
);

create index if not exists article_likes_news_idx on public.article_likes (news_id);

alter table public.article_likes enable row level security;

drop policy if exists "Public can read article likes" on public.article_likes;
create policy "Public can read article likes" on public.article_likes
for select using (true);

drop policy if exists "Users insert own likes" on public.article_likes;
create policy "Users insert own likes" on public.article_likes
for insert with check (user_id = auth.uid());

drop policy if exists "Users delete own likes" on public.article_likes;
create policy "Users delete own likes" on public.article_likes
for delete using (user_id = auth.uid());

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  news_id uuid not null references public.news(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null check (char_length(trim(author_name)) between 1 and 80),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists comments_news_created_idx on public.comments (news_id, created_at desc);

alter table public.comments enable row level security;

drop policy if exists "Public can read comments" on public.comments;
create policy "Public can read comments" on public.comments
for select using (true);

drop policy if exists "Authenticated users can post comments" on public.comments;
create policy "Authenticated users can post comments" on public.comments
for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Users or admins can delete comments" on public.comments;
create policy "Users or admins can delete comments" on public.comments
for delete using (user_id = auth.uid() or public.is_hjn_admin());

-- ============================================================
-- NEWS TIPS / CONTACT SUBMISSIONS (Public submit, Admin read)
-- ============================================================

create table if not exists public.news_tips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  contact text check (contact is null or char_length(contact) <= 120),
  location text check (location is null or char_length(location) <= 100),
  message text not null check (char_length(trim(message)) between 5 and 2000),
  created_at timestamptz not null default now()
);

alter table public.news_tips enable row level security;

drop policy if exists "Public can submit news tips" on public.news_tips;
create policy "Public can submit news tips" on public.news_tips
for insert with check (true);

drop policy if exists "Admins can read news tips" on public.news_tips;
create policy "Admins can read news tips" on public.news_tips
for select using (public.is_hjn_admin());

drop policy if exists "Admins can delete news tips" on public.news_tips;
create policy "Admins can delete news tips" on public.news_tips
for delete using (public.is_hjn_admin());

-- ============================================================
-- ONE-CLICK TEAM / ADMIN MANAGEMENT (Owner / Super Admin Lock)
-- First admin in admin_users (by created_at) is the permanent Owner.
-- Only the Owner can add or remove other admins; nobody can remove the Owner.
-- ============================================================

create or replace function public.hjn_owner_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select user_id from public.admin_users order by created_at asc limit 1;
$$;

create or replace function public.is_hjn_owner()
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and auth.uid() = public.hjn_owner_id();
$$;

drop function if exists public.hjn_list_admins();
create or replace function public.hjn_list_admins()
returns table (user_id uuid, email text, created_at timestamptz, is_owner boolean)
language plpgsql security definer set search_path = public, auth
as $$
declare
  v_owner uuid;
begin
  if not public.is_hjn_admin() then
    raise exception 'Not authorized';
  end if;
  v_owner := public.hjn_owner_id();
  return query
    select a.user_id, u.email::text, a.created_at, (a.user_id = v_owner)
    from public.admin_users a
    join auth.users u on u.id = a.user_id
    order by a.created_at asc;
end;
$$;

create or replace function public.hjn_add_admin_by_email(target_email text)
returns text
language plpgsql security definer set search_path = public, auth
as $$
declare
  v_uid uuid;
begin
  if not public.is_hjn_owner() then
    raise exception 'Only the Owner (Super Admin) can add admins.';
  end if;
  select id into v_uid
  from auth.users
  where lower(email) = lower(trim(target_email))
  limit 1;
  if v_uid is null then
    raise exception 'No account found for that email. Ask them to sign up on the site first.';
  end if;
  insert into public.admin_users (user_id) values (v_uid)
  on conflict (user_id) do nothing;
  return 'Admin added successfully';
end;
$$;

create or replace function public.hjn_remove_admin(target_user_id uuid)
returns text
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_hjn_owner() then
    raise exception 'Only the Owner (Super Admin) can remove admins.';
  end if;
  if target_user_id = public.hjn_owner_id() or target_user_id = auth.uid() then
    raise exception 'The Owner account cannot be removed.';
  end if;
  delete from public.admin_users where user_id = target_user_id;
  return 'Admin removed';
end;
$$;

revoke all on function public.hjn_owner_id() from public, anon;
revoke all on function public.is_hjn_owner() from public, anon;
revoke all on function public.hjn_list_admins() from public, anon;
revoke all on function public.hjn_add_admin_by_email(text) from public, anon;
revoke all on function public.hjn_remove_admin(uuid) from public, anon;
grant execute on function public.hjn_owner_id() to authenticated;
grant execute on function public.is_hjn_owner() to authenticated;
grant execute on function public.hjn_list_admins() to authenticated;
grant execute on function public.hjn_add_admin_by_email(text) to authenticated;
grant execute on function public.hjn_remove_admin(uuid) to authenticated;
