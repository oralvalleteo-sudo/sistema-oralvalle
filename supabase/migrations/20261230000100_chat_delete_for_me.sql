alter table public.nexodent_chat_members
 add column cleared_through bigint not null default 0,
 add column hidden boolean not null default false;

create function public.nexodent_chat_delete_for_me(p_clinic uuid,p_room uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare cutoff bigint;
begin
 perform private.nexodent_chat_require(p_clinic,p_room);
 select coalesce(max(id),0) into cutoff from public.nexodent_chat_messages where room_id=p_room;
 update public.nexodent_chat_members
 set hidden=true,cleared_through=greatest(cleared_through,cutoff),last_read_id=greatest(last_read_id,cutoff)
 where clinic_id=p_clinic and room_id=p_room and user_id=auth.uid();
 return found;
end $$;
revoke all on function public.nexodent_chat_delete_for_me(uuid,uuid) from public,anon;
grant execute on function public.nexodent_chat_delete_for_me(uuid,uuid) to authenticated;

create or replace function public.nexodent_chat_create(p_clinic uuid,p_kind text,p_title text,p_users uuid[]) returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare members uuid[];room uuid;key text;
begin
 perform private.nexodent_chat_require(p_clinic,null,true);
 select array_agg(distinct u order by u) into members from unnest(array_append(p_users,auth.uid()))u where u is not null;
 if p_kind not in ('direct','group') or coalesce(array_length(members,1),0) not between 2 and 50 then raise exception 'Selecione de 1 a 49 colegas da clínica';end if;
 if (select count(*) from public.clinic_members where clinic_id=p_clinic and user_id=any(members) and active and (admin or coalesce(perms->>'chat','edit') in ('edit','view')))<>array_length(members,1) then raise insufficient_privilege using message='Participante não autorizado nesta clínica';end if;
 if p_kind='direct' then
 if array_length(members,1)<>2 then raise exception 'Conversa individual exige um colega';end if;key:=array_to_string(members,':');
 elsif length(trim(coalesce(p_title,''))) not between 1 and 100 then raise exception 'Informe um nome de grupo de até 100 caracteres';end if;
 insert into public.nexodent_chat_rooms(clinic_id,kind,title,direct_key,created_by) values(p_clinic,p_kind,case when p_kind='group' then trim(p_title) else '' end,key,auth.uid())
 on conflict(clinic_id,direct_key) do update set direct_key=excluded.direct_key returning id into room;
 insert into public.nexodent_chat_members(room_id,clinic_id,user_id) select room,p_clinic,unnest(members) on conflict do nothing;
 update public.nexodent_chat_members set hidden=false where room_id=room and user_id=auth.uid();
 return room;
end $$;
create or replace function public.nexodent_chat_rooms_list(p_clinic uuid,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
 perform private.nexodent_chat_require(p_clinic);
 if p_offset<0 or p_offset>10000 then raise exception 'Página inválida';end if;
 select coalesce(jsonb_agg(row order by updated_at desc,id),'[]') into result from (
 select r.id,r.kind,r.created_by,r.updated_at,
 case when r.kind='group' then r.title else coalesce((select nullif(c.nome,'') from public.nexodent_chat_members m join public.clinic_members c on c.clinic_id=m.clinic_id and c.user_id=m.user_id where m.room_id=r.id and m.user_id<>auth.uid() limit 1),'Colega da clínica') end title,
 (select count(*) from public.nexodent_chat_messages x where x.room_id=r.id and x.id>own.last_read_id and x.author_id<>auth.uid()) unread,
 (select jsonb_build_object('body',left(x.body,100),'has_file',exists(select 1 from public.nexodent_chat_files f where f.message_id=x.id)) from public.nexodent_chat_messages x where x.room_id=r.id and x.id>own.cleared_through order by x.id desc limit 1) last_message
 from public.nexodent_chat_rooms r join public.nexodent_chat_members own on own.room_id=r.id and own.user_id=auth.uid()
 where r.clinic_id=p_clinic and (not own.hidden or exists (
 select 1 from public.nexodent_chat_messages x where x.room_id=r.id and x.id>own.cleared_through))
 order by r.updated_at desc,r.id limit 100 offset p_offset)row;
 return jsonb_build_object('rooms',result,'has_more',jsonb_array_length(result)=100);
end $$;
create or replace function public.nexodent_chat_messages_page(p_clinic uuid,p_room uuid,p_before bigint default null,p_after bigint default null) returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
 perform private.nexodent_chat_require(p_clinic,p_room);
 if p_before is not null and p_after is not null then raise exception 'Cursor inválido';end if;
 select coalesce(jsonb_agg(row order by sort_id),'[]') into result from (
 select x.id::text id,x.id sort_id,x.author_id,coalesce(nullif(c.nome,''),'Usuário removido') author_name,x.body,x.created_at,
 (select jsonb_build_object('name',f.name,'mime',f.mime,'size',f.size_bytes,'sha256',f.sha256) from public.nexodent_chat_files f where f.message_id=x.id) attachment
 from public.nexodent_chat_messages x left join public.clinic_members c on c.clinic_id=x.clinic_id and c.user_id=x.author_id
 where x.room_id=p_room and x.id>(select cleared_through from public.nexodent_chat_members
 where room_id=p_room and user_id=auth.uid()) and (p_before is null or x.id<p_before) and (p_after is null or x.id>p_after)
 order by case when p_after is not null then x.id end asc,case when p_after is null then x.id end desc limit 50)row;
 return jsonb_build_object('messages',(select coalesce(jsonb_agg(v-'sort_id'),'[]') from jsonb_array_elements(result)v),'has_more',jsonb_array_length(result)=50);
end $$;
