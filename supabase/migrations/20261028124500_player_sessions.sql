-- One row per signed-in visit, so play history sits next to each player's coins.
create table public.player_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('touch', 'desktop')),
  started_at timestamptz not null default now()
);
create index player_sessions_user_idx on public.player_sessions (user_id, started_at desc);
alter table public.player_sessions enable row level security;
create policy "players read their own sessions" on public.player_sessions
  for select to authenticated using (user_id = (select auth.uid()));

-- Writes go through this function only. A reload within 10 minutes counts as the same visit.
create or replace function public.record_session(p_platform text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_platform not in ('touch', 'desktop') then raise exception 'Unknown platform'; end if;
  if exists (select 1 from public.player_sessions
             where user_id = auth.uid() and started_at > now() - interval '10 minutes') then return; end if;
  insert into public.player_sessions (user_id, platform) values (auth.uid(), p_platform);
end $$;
revoke all on function public.record_session(text) from public, anon;
grant execute on function public.record_session(text) to authenticated;
