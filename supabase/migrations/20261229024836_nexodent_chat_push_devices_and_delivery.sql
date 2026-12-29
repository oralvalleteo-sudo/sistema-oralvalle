create schema nexodent_push_private;
revoke all on schema nexodent_push_private from public,anon,authenticated;
grant usage on schema nexodent_push_private to service_role;
create function nexodent_push_private.session_valid(p_session uuid,p_user uuid) returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=p_user and (s.not_after is null or s.not_after>now()))
$$;
revoke all on function nexodent_push_private.session_valid(uuid,uuid) from public,anon,authenticated;
grant execute on function nexodent_push_private.session_valid(uuid,uuid) to service_role;
create table public.nexodent_chat_push_devices (
 id uuid primary key default gen_random_uuid(),
 endpoint text not null unique,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 p256dh text not null, auth_key text not null,
 registered_at timestamptz not null default now()
);
alter table public.nexodent_chat_push_devices enable row level security;
revoke all on public.nexodent_chat_push_devices from public,anon,authenticated;
grant select,insert,update,delete on public.nexodent_chat_push_devices to service_role;
create index nexodent_chat_push_devices_user_idx on public.nexodent_chat_push_devices(user_id);
create table public.nexodent_chat_push_deliveries (
 message_id bigint not null references public.nexodent_chat_messages(id) on delete cascade,
 device_id uuid not null references public.nexodent_chat_push_devices(id) on delete cascade,
 recipient_id uuid not null,
 attempts int not null default 0,
 retry_at timestamptz not null default now(),
 sent_at timestamptz,
 primary key(message_id,device_id)
);
alter table public.nexodent_chat_push_deliveries enable row level security;
revoke all on public.nexodent_chat_push_deliveries from public,anon,authenticated;
grant select,insert,update,delete on public.nexodent_chat_push_deliveries to service_role;
create index nexodent_chat_push_deliveries_ready_idx on public.nexodent_chat_push_deliveries(retry_at) where sent_at is null;
create or replace function public.nexodent_chat_push_claim()
returns table(message_id bigint,device_id uuid,recipient_id uuid,room_id uuid,clinic_id uuid,endpoint text,p256dh text,auth_key text)
language plpgsql security invoker set search_path=pg_catalog as $$
begin
 -- Only newly sent, unread messages for current, authorized participants.
 insert into public.nexodent_chat_push_deliveries(message_id,device_id,recipient_id)
 select m.id,d.id,d.user_id
 from public.nexodent_chat_messages m
 join public.nexodent_chat_members cm on cm.room_id=m.room_id and cm.clinic_id=m.clinic_id and cm.user_id<>m.author_id and coalesce(cm.last_read_id,0)<m.id
 join public.clinic_members c on c.clinic_id=m.clinic_id and c.user_id=cm.user_id and c.active and (c.admin or coalesce(c.perms->>'chat','edit') in ('edit','view'))
 join public.nexodent_chat_push_devices d on d.user_id=cm.user_id and d.registered_at<=m.created_at
 where m.created_at>now()-interval '10 minutes'
 on conflict do nothing;
 return query
 with eligible as (
 select q.message_id,q.device_id from public.nexodent_chat_push_deliveries q
 join public.nexodent_chat_messages m on m.id=q.message_id and m.created_at>now()-interval '10 minutes'
 join public.nexodent_chat_push_devices d on d.id=q.device_id and d.user_id=q.recipient_id

 join public.nexodent_chat_members cm on cm.room_id=m.room_id and cm.clinic_id=m.clinic_id and cm.user_id=d.user_id and coalesce(cm.last_read_id,0)<m.id
 join public.clinic_members c on c.clinic_id=m.clinic_id and c.user_id=d.user_id and c.active and (c.admin or coalesce(c.perms->>'chat','edit') in ('edit','view'))
 where nexodent_push_private.session_valid(d.session_id,d.user_id) and q.sent_at is null and q.attempts<3 and q.retry_at<=now() and d.registered_at<=m.created_at and d.user_id<>m.author_id
 order by q.retry_at,q.message_id limit 100 for update of q skip locked
 ),claimed as (
 update public.nexodent_chat_push_deliveries q set attempts=q.attempts+1,retry_at=now()+interval '90 seconds'
 from eligible e where q.message_id=e.message_id and q.device_id=e.device_id returning q.message_id,q.device_id,q.recipient_id
 )
 select q.message_id,q.device_id,q.recipient_id,m.room_id,m.clinic_id,d.endpoint,d.p256dh,d.auth_key
 from claimed q join public.nexodent_chat_messages m on m.id=q.message_id join public.nexodent_chat_push_devices d on d.id=q.device_id and d.user_id=q.recipient_id;
 delete from public.nexodent_chat_push_deliveries q using public.nexodent_chat_messages m
 where q.message_id=m.id and m.created_at<now()-interval '1 day';
end $$;
revoke all on function public.nexodent_chat_push_claim() from public,anon,authenticated;
grant execute on function public.nexodent_chat_push_claim() to service_role;
