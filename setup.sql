-- Supabase SQL Editor で一度実行
begin;
create table public.margin_data (
  owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  revision uuid not null,
  snapshot jsonb not null
);
alter table public.margin_data enable row level security;
revoke all on public.margin_data from anon, authenticated;
grant select, insert, update on public.margin_data to authenticated;
create policy own_data on public.margin_data for all to authenticated
  using ((select auth.uid()) = owner)
  with check ((select auth.uid()) = owner);
commit;
