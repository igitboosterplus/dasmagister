begin;
-- Initialiser les droits de la responsable sans écraser les choix explicites.
insert into public.position_permissions(structure_id,position_id,rights)
select o.id,p.id,array['read','edit','approve','reject']
from public.structures o cross join public.positions p
where lower(trim(o.code)) in ('das-sarl','magistere')
  and translate(lower(trim(p.name)),'éèê','eee')='responsable yaounde'
on conflict (structure_id,position_id) do nothing;

create or replace function public.manage_yaounde(op text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=public.current_employee_id();
  target uuid:=(payload->>'id')::uuid;
  org uuid;
  local_sites uuid[];
  chosen uuid[];
  item uuid;
  start_day date;
  end_day date;
begin
  if not public.is_yaounde_lead() or not exists(
    select from public.employees e join public.positions p on p.id=e.position_id
    join public.structures o on o.id=e.structure_id
    where e.id=actor and e.auth_user_id=auth.uid() and e.is_active and e.account_status='active'
      and p.is_active and lower(trim(o.code)) in ('das-sarl','magistere')
  ) then raise exception 'Accès régional refusé'; end if;

  local_sites:=array(select s.id from public.sites s join public.cities c on c.id=s.city_id
    join public.structures o on o.id=s.structure_id
    where s.is_active and translate(lower(trim(c.name)),'éèê','eee')='yaounde'
      and lower(trim(o.code)) in ('das-sarl','magistere'));
  if op='team' then
    return coalesce((select jsonb_agg(to_jsonb(t) order by t.org,t.name) from (
      select e.id,concat_ws(' ',e.last_name,e.first_name) as name,o.name as org,p.name as job,
        string_agg(distinct s.name,', ' order by s.name) as sites
      from public.employees e join public.employee_sites es on es.employee_id=e.id and es.is_active
      join public.sites s on s.id=es.site_id and s.structure_id=e.structure_id
      join public.structures o on o.id=e.structure_id left join public.positions p on p.id=e.position_id
      where s.id=any(local_sites) and e.id<>actor and e.is_active and e.account_status='active'
      group by e.id,e.last_name,e.first_name,o.name,p.name
    ) t),'[]'::jsonb);
  end if;
  org:=(select e.structure_id from public.employees e where e.id=target and e.id<>actor
    and e.is_active and e.account_status='active' for update);
  local_sites:=array(select s.id from public.sites s where s.structure_id=org and s.id=any(local_sites));
  if not exists(select from public.employee_sites where employee_id=target and is_active and site_id=any(local_sites))
    then raise exception 'Salarié hors périmètre'; end if;
  if op='details' then
    start_day:=(payload->>'month')::date;
    end_day:=(start_day+interval '1 month')::date;
    return jsonb_build_object(
      'sites',(select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'checked',coalesce(es.is_active,false),
        'lead',coalesce(es.is_active and es.is_responsible,false)) order by s.name)
        from public.sites s left join public.employee_sites es on es.site_id=s.id and es.employee_id=target
        where s.id=any(local_sites)),
      'attendance',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'day',a.attendance_date,
        'site',s.name,'arrival',a.check_in,'departure',a.check_out,'status',a.validation_status) order by a.attendance_date desc)
        from public.attendances a join public.sites s on s.id=a.site_id where a.employee_id=target
        and a.site_id=any(local_sites) and a.attendance_date>=start_day and a.attendance_date<end_day),'[]'::jsonb),
      'reports',coalesce((select jsonb_agg(jsonb_build_object('title',r.title,'text',r.description,'site',s.name) order by r.submitted_at desc)
        from public.reports r join public.sites s on s.id=r.site_id where r.employee_id=target
        and r.site_id=any(local_sites) and r.structure_id=org
        and r.submitted_at>=start_day::timestamp at time zone 'Africa/Douala'
        and r.submitted_at<end_day::timestamp at time zone 'Africa/Douala'),'[]'::jsonb));
  end if;
  if exists(select from public.employee_roles where employee_id=target and role='admin')
    then raise exception 'Compte administrateur protégé'; end if;
  if op='sites' then
    chosen:=array(select distinct jsonb_array_elements_text(payload->'sites')::uuid);
    if cardinality(chosen)=0 or not chosen <@ local_sites or exists(
      select from public.employee_sites where employee_id=target and is_active and is_responsible
      and site_id=any(local_sites) and not site_id=any(chosen))
      then raise exception 'Conservez au moins un site local et les sites de responsabilité.'; end if;
    update public.employee_sites set is_active=false,updated_at=now()
      where employee_id=target and is_active and site_id=any(local_sites) and not site_id=any(chosen);
    insert into public.employee_sites(employee_id,site_id,is_active,is_responsible,assigned_by,assigned_at,updated_at)
      select target,x,true,false,actor,now(),now() from unnest(chosen) x
      on conflict(employee_id,site_id) do update set is_active=true,assigned_by=actor,assigned_at=now(),updated_at=now()
      where not employee_sites.is_active;
    item:=target;
  elsif op='approve' then
    item:=(payload->>'attendance')::uuid;
    update public.attendances set validation_status='valid',validated_at=now(),updated_at=now(),
      validation_reason='Approuvé par la responsable de Yaoundé'
      where id=item and employee_id=target and site_id=any(local_sites) and validation_status is distinct from 'valid';
    if not found then raise exception 'Pointage indisponible'; end if;
  else raise exception 'Action inconnue'; end if;
  insert into public.audit_logs(actor_employee_id,action,entity_type,entity_id,new_data)
    values(actor,case when op='approve' then 'ATTENDANCE_APPROVED' else 'YAOUNDE_SITES' end,
      case when op='approve' then 'attendance' else 'employee' end,item,
      jsonb_build_object('employee',target,'sites',chosen));
  return 'true'::jsonb;
end;
$$;
revoke all on function public.manage_yaounde(text,jsonb) from public,anon;
grant execute on function public.manage_yaounde(text,jsonb) to authenticated;
commit;
