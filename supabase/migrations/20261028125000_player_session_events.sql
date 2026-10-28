-- Record sign-ins and sign-outs as well as visits.
alter table public.player_sessions add column event text not null default 'visit' check (event in ('sign_in', 'visit', 'sign_out'));

create or replace function public.record_session(p_platform text, p_event text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_platform not in ('touch', 'desktop') then raise exception 'Unknown platform'; end if;
  if p_event not in ('sign_in', 'visit', 'sign_out') then raise exception 'Unknown event'; end if;
  -- A reload within 10 minutes counts as the same visit.
  if p_event = 'visit' and exists (select 1 from public.player_sessions
             where user_id = auth.uid() and started_at > now() - interval '10 minutes') then return; end if;
  insert into public.player_sessions (user_id, platform, event) values (auth.uid(), p_platform, p_event);
end $$;
revoke all on function public.record_session(text, text) from public, anon;
grant execute on function public.record_session(text, text) to authenticated;
