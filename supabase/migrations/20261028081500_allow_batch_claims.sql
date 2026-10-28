-- Guests can finish several campaigns before signing up, then claim them together,
-- so the per-claim cooldown is replaced by the daily cap alone.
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
