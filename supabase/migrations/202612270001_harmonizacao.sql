-- Harmonização: dados clínicos privados, acesso por paciente, versão otimista e finalização imutável.
begin;
create table public.nexodent_hof_sessions(
 clinic_id uuid not null references public.clinics(id),
 id uuid not null,
 patient_ref text not null,
 patient_id text not null,
 revision integer not null default 1 check(revision>0),
 status text not null default 'draft' check(status in ('draft','final')),
 session_date date not null,
 procedure text not null check(length(procedure) between 1 and 120),
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=12582912),
 created_by uuid not null,
 updated_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 finalized_at timestamptz,
 finalized_by uuid,
 primary key(clinic_id,id),
 foreign key(clinic_id,patient_ref) references public.patients(clinic_id,id),
 check((status='final')=(finalized_at is not null and finalized_by is not null))
);
create index nexodent_hof_sessions_patient on public.nexodent_hof_sessions(clinic_id,patient_id,session_date desc);
alter table public.nexodent_hof_sessions enable row level security;
-- No direct table privileges: all calls require scoped RPCs; RLS denies direct access.
revoke all on public.nexodent_hof_sessions from public,anon,authenticated;
create function private.hof_patient(p_clinic uuid,p_patient text,p_write boolean)
returns text language plpgsql stable security definer set search_path=pg_catalog as $$
declare ref text;
begin
 perform private.require_member(p_clinic);
 if least(private.level(p_clinic,'pac'),private.level(p_clinic,'pac.dados'),private.level(p_clinic,'pac.odo')) < (case when p_write then 2 else 1 end) then
   raise insufficient_privilege using message='Sem acesso à harmonização facial.';
 end if;
 select id into strict ref from public.patients where clinic_id=p_clinic and slot='p' and kind='object' and legacy_id=p_patient;
 return ref;
exception when no_data_found then raise exception using errcode='P0002',message='Paciente não encontrado nesta clínica.';
end $$;
revoke all on function private.hof_patient(uuid,text,boolean) from public,anon,authenticated;
create function public.nexodent_hof_list(p_clinic uuid,p_patient text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare ref text;
begin
 ref:=private.hof_patient(p_clinic,p_patient,false);
 return (select coalesce(jsonb_agg(to_jsonb(t) order by session_date desc,updated_at desc),'[]'::jsonb)
 from (select id,revision,status,session_date,procedure,updated_at from public.nexodent_hof_sessions
 where clinic_id=p_clinic and patient_ref=ref and patient_id=p_patient) t);
end $$;
create function public.nexodent_hof_get(p_clinic uuid,p_patient text,p_session uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare ref text; result jsonb;
begin
 ref:=private.hof_patient(p_clinic,p_patient,false);
 select to_jsonb(t) into result from public.nexodent_hof_sessions t where clinic_id=p_clinic and patient_ref=ref and patient_id=p_patient and id=p_session;
 if result is null then raise exception using errcode='P0002',message='Sessão não encontrada.';end if;
 return result;
end $$;
create function public.nexodent_hof_save(p_clinic uuid,p_patient text,p_session uuid,p_expected integer,p_payload jsonb,p_finalize boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare ref text; r public.nexodent_hof_sessions%rowtype; dt date; proc text;
begin
 ref:=private.hof_patient(p_clinic,p_patient,true);
 if p_session is null or p_expected is null or p_expected<0 or p_finalize is null or p_payload is null
 or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>12582912
 or coalesce(jsonb_typeof(p_payload->'records'),'')<>'array' or coalesce(jsonb_typeof(p_payload->'fields'),'')<>'object' then
 raise invalid_parameter_value using message='Dados da sessão inválidos ou acima do limite.';
 end if;
 dt:=(p_payload->>'date')::date; proc:=btrim(p_payload->>'procedure');
 if dt is null or proc is null or length(proc) not between 1 and 120 or jsonb_array_length(p_payload->'records')>500 or (p_finalize and jsonb_array_length(p_payload->'records')=0) then
 raise invalid_parameter_value using message='Data, procedimento ou aplicações inválidos.';
 end if;
 if p_expected=0 then
  insert into public.nexodent_hof_sessions(clinic_id,id,patient_ref,patient_id,session_date,procedure,payload,status,created_by,updated_by,finalized_at,finalized_by)
  values(p_clinic,p_session,ref,p_patient,dt,proc,p_payload,case when p_finalize then 'final' else 'draft' end,auth.uid(),auth.uid(),
  case when p_finalize then now() end,case when p_finalize then auth.uid() end)
  on conflict(clinic_id,id) do nothing returning * into r;
 else
  update public.nexodent_hof_sessions set revision=revision+1,session_date=dt,procedure=proc,payload=p_payload,
  status=case when p_finalize then 'final' else 'draft' end,updated_at=now(),updated_by=auth.uid(),
  finalized_at=case when p_finalize then now() end,finalized_by=case when p_finalize then auth.uid() end
  where clinic_id=p_clinic and id=p_session and patient_ref=ref and patient_id=p_patient and revision=p_expected and status='draft'
  returning * into r;
 end if;
 if r.id is null then raise exception using errcode='40001',message='A sessão mudou ou foi finalizada. Recarregue antes de alterar.';end if;
 return to_jsonb(r);
end $$;
revoke all on function public.nexodent_hof_list(uuid,text),public.nexodent_hof_get(uuid,text,uuid),public.nexodent_hof_save(uuid,text,uuid,integer,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.nexodent_hof_list(uuid,text),public.nexodent_hof_get(uuid,text,uuid),public.nexodent_hof_save(uuid,text,uuid,integer,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
