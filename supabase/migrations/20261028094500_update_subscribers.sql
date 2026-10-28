-- Email list for game news. Write-only from the browser: nobody can read it through the API,
-- and rows are added only through subscribe_updates(), which checks the address and records consent.
create table public.update_subscribers (
  email text primary key check (email = lower(email) and length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  privacy_version text not null,
  source text not null default 'game',
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.update_subscribers enable row level security;
-- No policies on purpose: the table is reachable only through the function below.

create or replace function public.subscribe_updates(p_email text, p_privacy_version text, p_source text default 'game')
returns text language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(p_email));
begin
  if v_email is null or length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid email';
  end if;
  if coalesce(p_privacy_version, '') = '' then
    raise exception 'privacy consent required';
  end if;
  insert into public.update_subscribers (email, privacy_version, source, user_id)
  values (v_email, left(p_privacy_version, 32), left(coalesce(p_source, 'game'), 32), (select auth.uid()))
  on conflict (email) do update set privacy_version = excluded.privacy_version;
  return 'ok';
end $$;

revoke all on function public.subscribe_updates(text, text, text) from public;
grant execute on function public.subscribe_updates(text, text, text) to anon, authenticated;
