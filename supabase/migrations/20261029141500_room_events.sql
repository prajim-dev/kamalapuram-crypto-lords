-- Online-room messages over plain HTTP, for players whose internet provider blocks Supabase Realtime
-- (the game reaches these functions through its same-site relay). Rows live for ten minutes.
create table if not exists public.room_events (
  id bigint generated always as identity primary key,
  room text not null,
  sender text not null,
  event text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists room_events_room_id on public.room_events (room, id);
create index if not exists room_events_created on public.room_events (created_at);
alter table public.room_events enable row level security; -- no policies: reached only through the functions below
revoke all on public.room_events from anon, authenticated;

create or replace function public.room_send(p_room text, p_sender text, p_event text, p_payload jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_room !~ '^[a-z0-9]{8,20}$' or p_sender !~ '^[0-9a-f-]{36}$'
     or p_event not in ('presence', 'leave', 'signal', 'start', 'in')
     or pg_column_size(p_payload) > 8000 then
    raise exception 'bad room message';
  end if;
  insert into room_events (room, sender, event, payload) values (p_room, p_sender, p_event, p_payload);
  if random() < 0.02 then delete from room_events where created_at < now() - interval '10 minutes'; end if;
end $$;

create or replace function public.room_poll(p_room text, p_after bigint)
returns table (id bigint, sender text, event text, payload jsonb, age real)
language sql stable security definer set search_path = public as $$
  select e.id, e.sender, e.event, e.payload, extract(epoch from now() - e.created_at)::real
  from room_events e
  where e.room = p_room and e.id > p_after and e.created_at > now() - interval '10 minutes'
  order by e.id limit 300;
$$;

revoke all on function public.room_send(text, text, text, jsonb) from public;
revoke all on function public.room_poll(text, bigint) from public;
grant execute on function public.room_send(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.room_poll(text, bigint) to anon, authenticated;
