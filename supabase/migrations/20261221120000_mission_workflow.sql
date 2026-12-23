begin;
alter table public.missions
  add column personal_initiative boolean not null default false,
  add column return_expected boolean,
  add column shift_ends_at timestamptz,
  add column return_decided_at timestamptz,
  add column returned_at timestamptz,
  add column report_path text,
  add column report_text text,
  add column report_submitted_at timestamptz;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('mission-reports','mission-reports',false,15728640,
array['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif',
'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);

create policy mission_upload on storage.objects for insert to authenticated with check (
 bucket_id='mission-reports' and public.current_employee_is_active() and exists (
 select 1 from public.missions m where m.employee_id=public.current_employee_id()
 and m.structure_id=public.current_structure_id() and m.status in ('in_progress','completed')
 and m.report_submitted_at is null and split_part(name,'/',1)=m.employee_id::text and split_part(name,'/',2)=m.id::text
 ));
create policy mission_read on storage.objects for select to authenticated using (
 bucket_id='mission-reports' and public.current_employee_is_active() and exists (
 select 1 from public.missions m where m.report_path=storage.objects.name
 and m.structure_id=public.current_structure_id()
 and (m.employee_id=public.current_employee_id() or public.is_admin() or public.is_manager())
 ));

create function public.record_mission_event(action_name text, payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 emp uuid:=public.current_employee_id();
 org uuid:=public.current_structure_id();
 m public.missions%rowtype;
 lat double precision:=(payload->>'lat')::double precision;
 lon double precision:=(payload->>'lon')::double precision;
 expected boolean:=(payload->>'expected')::boolean;
 path text:=payload->>'path';
 body text:=nullif(regexp_replace(payload->>'text','^[[:space:]]+|[[:space:]]+$','','g'),'');
 local_start timestamp;
 work_date date;
 work_site uuid;
 sched record;
 cutoff timestamptz;
begin
 if emp is null or org is null or public.current_employee_is_active() is not true then
   raise exception 'Compte actif requis';
 end if;
 perform 1 from public.employees where id=emp for update;
 if action_name in ('start','finish') and (lat is null or lon is null or abs(lat)>90 or abs(lon)>180) then
   raise exception 'Position GPS requise';
 end if;
 if action_name='start' then
   if expected is null then raise exception 'Précisez si un retour est prévu'; end if;
   if exists(select from public.missions where employee_id=emp and status='in_progress') then
     raise exception 'Une mission est déjà en cours';
   end if;
   if payload->>'id' is null then
     if nullif(trim(payload->>'title'),'') is null or nullif(trim(payload->>'location'),'') is null then
       raise exception 'Objet et destination obligatoires';
     end if;
     insert into public.missions(employee_id,structure_id,title,location,description,created_by,planned_start,personal_initiative)
       values(emp,org,trim(payload->>'title'),trim(payload->>'location'),payload->>'description',emp,now(),true)
       returning * into m;
   else
     select * into m from public.missions where id=(payload->>'id')::uuid and employee_id=emp
       and structure_id=org and status='assigned' for update;
     if not found then raise exception 'Mission indisponible'; end if;
   end if;
   update public.missions set status='in_progress',started_at=now(),return_expected=expected,
     start_latitude=lat,start_longitude=lon,updated_at=now() where id=m.id;
 else
   select * into m from public.missions where id=(payload->>'id')::uuid and employee_id=emp and structure_id=org for update;
   if not found then raise exception 'Mission indisponible'; end if;
   if action_name='decide_return' and m.status='completed' and m.completed_at<m.shift_ends_at
      and m.returned_at is null and expected is not null and m.return_decided_at is null then
     update public.missions set return_expected=expected,return_decided_at=now(),updated_at=now() where id=m.id;
   elsif action_name='return' and m.status='completed' and m.return_expected and m.returned_at is null then
     update public.missions set returned_at=now(),updated_at=now() where id=m.id;
   elsif (action_name='finish' and m.status='in_progress') or (action_name='report' and m.status='completed') then
     if action_name='report' and path is null and body is null then
       raise exception 'Rédigez un rapport ou joignez un fichier';
     end if;
     if length(body)>20000 then raise exception 'Rapport limité à 20 000 caractères'; end if;
     if path is not null then
       if m.report_path is not null or split_part(path,'/',1)<>emp::text or split_part(path,'/',2)<>m.id::text
         or not exists(select from storage.objects where bucket_id='mission-reports' and name=path) then
         raise exception 'Fichier de mission introuvable';
       end if;
     end if;
     if path is not null or body is not null then
       if m.report_submitted_at is not null then raise exception 'Rapport déjà soumis'; end if;
       update public.missions set report_path=path,report_text=body,report_submitted_at=now(),updated_at=now() where id=m.id;
     end if;
     if action_name='finish' then
       local_start:=coalesce(m.started_at,now()) at time zone 'Africa/Douala';
       work_date:=local_start::date;
       select coalesce(
         (select a.site_id from public.attendances a where a.employee_id=emp
          and a.attendance_date in (work_date,work_date-1) and a.check_in<=m.started_at
          and (a.check_out is null or a.check_out>=m.started_at)
          and a.validation_status is distinct from 'rejected' order by a.check_in desc limit 1),
         e.site_id,
         (select (array_agg(es.site_id))[1] from public.employee_sites es
           where es.employee_id=emp and es.is_active having count(*)=1)
       ) into work_site from public.employees e where e.id=emp;
       -- A shift that started yesterday may still be running after midnight.
       select * into sched from public.get_employee_work_schedule(emp,work_site,work_date-1);
       if sched.is_working_day and sched.work_start>sched.work_end and local_start::time<sched.work_end then
         cutoff:=(work_date+sched.work_end) at time zone 'Africa/Douala';
       else
         select * into sched from public.get_employee_work_schedule(emp,work_site,work_date);
         if sched.is_working_day and sched.work_end is not null then
           cutoff:=((work_date+case when sched.work_start>sched.work_end then 1 else 0 end)+sched.work_end)
             at time zone 'Africa/Douala';
         end if;
       end if;
       update public.missions set status='completed',completed_at=now(),shift_ends_at=cutoff,end_latitude=lat,end_longitude=lon,updated_at=now()
         where id=m.id;
     end if;
   else raise exception 'Action indisponible pour cette mission';
   end if;
 end if;
 return m.id;
end $$;
revoke all on function public.record_mission_event(text,jsonb) from public,anon;
grant execute on function public.record_mission_event(text,jsonb) to authenticated;
commit;
