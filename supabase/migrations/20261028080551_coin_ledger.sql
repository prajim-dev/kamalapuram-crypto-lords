-- Fictional, non-transferable game coins. Balances change only through the functions below.
create table public.coin_balances (
  user_id uuid not null references auth.users(id) on delete cascade,
  coin text not null check (coin in ('BBL','OMN','ANN','NNT','GUL','DDN')),
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, coin)
);

create table public.coin_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  coin text not null check (coin in ('BBL','OMN','ANN','NNT','GUL','DDN')),
  delta integer not null,
  reason text not null,
  ref text,
  created_at timestamptz not null default now()
);
create index coin_ledger_user_created on public.coin_ledger (user_id, created_at desc);

create table public.campaign_claims (
  campaign_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  coin text not null,
  wins integer not null,
  results jsonb not null,
  created_at timestamptz not null default now()
);
create index campaign_claims_user_created on public.campaign_claims (user_id, created_at desc);

create table public.online_reports (
  room_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  opponent_id uuid not null,
  my_coin text not null check (my_coin in ('BBL','OMN','ANN','NNT','GUL','DDN')),
  winner_id uuid not null,
  settled boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

alter table public.coin_balances enable row level security;
alter table public.coin_ledger enable row level security;
alter table public.campaign_claims enable row level security;
alter table public.online_reports enable row level security;

create policy "own balances" on public.coin_balances for select to authenticated using ((select auth.uid()) = user_id);
create policy "own ledger" on public.coin_ledger for select to authenticated using ((select auth.uid()) = user_id);
create policy "own claims" on public.campaign_claims for select to authenticated using ((select auth.uid()) = user_id);
create policy "own reports" on public.online_reports for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public._apply_coins(p_user uuid, p_coin text, p_delta integer, p_reason text, p_ref text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_new integer;
begin
  insert into public.coin_balances (user_id, coin, balance) values (p_user, p_coin, greatest(p_delta, 0))
  on conflict (user_id, coin) do update
    set balance = greatest(public.coin_balances.balance + p_delta, 0), updated_at = now()
  returning balance into v_new;
  insert into public.coin_ledger (user_id, coin, delta, reason, ref) values (p_user, p_coin, p_delta, p_reason, p_ref);
  return v_new;
end $$;
revoke all on function public._apply_coins(uuid, text, integer, text, text) from public, anon, authenticated;

-- Claim one finished single-player campaign. Rewards are computed here, never by the browser.
create or replace function public.claim_campaign(p_campaign_id uuid, p_coin text, p_results jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_item jsonb;
  v_wins integer := 0;
  v_losses integer := 0;
  v_seen text[] := '{}';
  v_opp text;
  v_attempts integer;
  v_delta integer;
  v_title text;
  v_balance integer;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if p_coin not in ('BBL','OMN','ANN','NNT','GUL','DDN') then raise exception 'bad coin'; end if;
  if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) not between 1 and 5 then raise exception 'bad results'; end if;
  if exists (select 1 from public.campaign_claims where campaign_id = p_campaign_id) then raise exception 'already claimed'; end if;
  if (select count(*) from public.campaign_claims where user_id = v_user and created_at > now() - interval '1 day') >= 30 then
    raise exception 'daily claim limit reached';
  end if;
  if (select max(created_at) from public.campaign_claims where user_id = v_user) > now() - interval '90 seconds' then
    raise exception 'too soon';
  end if;

  for v_item in select * from jsonb_array_elements(p_results) loop
    v_opp := v_item->>'opponent';
    v_attempts := (v_item->>'attempts')::integer;
    if v_opp not in ('BBL','OMN','ANN','NNT','GUL','DDN') or v_opp = p_coin or v_opp = any(v_seen) then raise exception 'bad opponent'; end if;
    if v_attempts not between 1 and 3 then raise exception 'bad attempts'; end if;
    v_seen := v_seen || v_opp;
    if (v_item->>'won')::boolean then v_wins := v_wins + 1; else v_losses := v_losses + 1; end if;
  end loop;

  v_delta := v_wins * 100 - v_losses * 25;
  if v_wins = 5 then v_delta := v_delta + 250; v_title := 'Cryptolord';
  elsif v_wins >= 3 then v_delta := v_delta + 100; v_title := 'Advocate of Digitalization';
  else v_title := 'Contested Ledger'; end if;

  insert into public.campaign_claims (campaign_id, user_id, coin, wins, results)
  values (p_campaign_id, v_user, p_coin, v_wins, p_results);
  v_balance := public._apply_coins(v_user, p_coin, v_delta, 'campaign', p_campaign_id::text);

  return jsonb_build_object('delta', v_delta, 'balance', v_balance, 'title', v_title, 'wins', v_wins);
end $$;
revoke all on function public.claim_campaign(uuid, text, jsonb) from public, anon;
grant execute on function public.claim_campaign(uuid, text, jsonb) to authenticated;

-- Online result: coins move only when both players report the same winner.
create or replace function public.report_online_result(p_room_id text, p_opponent_id uuid, p_my_coin text, p_winner_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_other public.online_reports;
  v_mine_delta integer;
  v_balance integer;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if p_opponent_id = v_user or p_winner_id not in (v_user, p_opponent_id) then raise exception 'bad report'; end if;
  if length(p_room_id) not between 8 and 64 then raise exception 'bad room'; end if;

  insert into public.online_reports (room_id, user_id, opponent_id, my_coin, winner_id)
  values (p_room_id, v_user, p_opponent_id, p_my_coin, p_winner_id);

  select * into v_other from public.online_reports
   where room_id = p_room_id and user_id = p_opponent_id and opponent_id = v_user for update;
  if not found then return jsonb_build_object('status', 'waiting'); end if;
  if v_other.winner_id <> p_winner_id then
    update public.online_reports set settled = true where room_id = p_room_id;
    return jsonb_build_object('status', 'disputed');
  end if;
  if v_other.settled then return jsonb_build_object('status', 'settled'); end if;

  update public.online_reports set settled = true where room_id = p_room_id;
  if (select count(*) from public.coin_ledger where user_id = p_winner_id and reason = 'online_win'
        and created_at > now() - interval '1 day') < 20 then
    perform public._apply_coins(p_winner_id, case when p_winner_id = v_user then p_my_coin else v_other.my_coin end, 100, 'online_win', p_room_id);
  end if;
  perform public._apply_coins(case when p_winner_id = v_user then p_opponent_id else v_user end,
    case when p_winner_id = v_user then v_other.my_coin else p_my_coin end, -25, 'online_loss', p_room_id);

  select balance into v_balance from public.coin_balances where user_id = v_user and coin = p_my_coin;
  return jsonb_build_object('status', 'settled', 'balance', coalesce(v_balance, 0));
end $$;
revoke all on function public.report_online_result(text, uuid, text, uuid) from public, anon;
grant execute on function public.report_online_result(text, uuid, text, uuid) to authenticated;

-- Tiny function the Hostinger cron job calls to keep the free project awake.
create or replace function public.ping() returns text language sql stable set search_path = '' as $$ select 'ok' $$;
grant execute on function public.ping() to anon, authenticated;
