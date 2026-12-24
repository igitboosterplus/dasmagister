begin;
-- Conserver les identifiants des postes et les affectations existantes.
update public.positions set structure_id=null
where translate(lower(trim(name)),'éèê','eee') in ('responsable yaounde','responsable bafoussam')
and structure_id in (select id from public.structures where lower(trim(code)) in ('das-sarl','magistere'));
create table if not exists public.position_permissions (
  structure_id uuid references public.structures on delete cascade,
  position_id uuid references public.positions on delete cascade,
  rights text[] not null,
  primary key(structure_id,position_id)
);
alter table public.position_permissions enable row level security;
revoke all on public.position_permissions from public, anon, authenticated;

create or replace function public.position_access(op text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor public.employees%rowtype;
  org uuid;
  pos uuid;
  permissions text[];
  item public.employee_absences%rowtype;
  first_day date;
  last_day date;
  region_city text;
  regional_staff uuid[];
begin
  actor := (select e from public.employees e
    where auth_user_id=auth.uid() and is_active and account_status='active');
  if actor.id is null then raise exception 'Compte actif requis'; end if;
  org:=actor.structure_id;
  pos:=actor.position_id;
  if op in ('get','save') then
    org:=(payload->>'org')::uuid;
    pos:=(payload->>'pos')::uuid;
    if public.is_admin() is not true or org is null or
      (org is distinct from actor.structure_id and
       (auth.jwt()->'app_metadata'->>'sygopia_super_admin') is distinct from 'true')
    then raise exception 'Accès interdit'; end if;
  end if;
  if not exists(select from public.positions p where p.id=pos and p.is_active
    and (p.structure_id is null or p.structure_id=org)) then
    if op='list' then return null; end if;
    raise exception 'Poste indisponible';
  end if;
  region_city := (select case translate(lower(trim(p.name)),'éèê','eee')
    when 'responsable yaounde' then 'yaounde'
    when 'responsable bafoussam' then 'bafoussam' end
    from public.positions p where p.id=pos);
  if region_city is not null and op not in ('get','save') then
    if not exists(select from public.structures where id=actor.structure_id
      and lower(trim(code)) in ('das-sarl','magistere')) then raise exception 'Structure interdite'; end if;
    org := (select id from public.structures
      where lower(trim(code))=payload->>'code' and lower(trim(code)) in ('das-sarl','magistere'));
    if org is null then raise exception 'Structure indisponible'; end if;
    regional_staff:=array(
      select distinct es.employee_id from public.employee_sites es
      join public.sites s on s.id=es.site_id
      join public.cities c on c.id=s.city_id
      where es.is_active and s.is_active and s.structure_id=org
        and translate(lower(trim(c.name)),'éèê','eee')=region_city
    );
  end if;
  if op='save' then
    permissions:=array(select jsonb_array_elements_text(payload->'rights'));
    if not permissions <@ array['read','edit','approve','reject']
      or (cardinality(permissions)>0 and not 'read'=any(permissions))
    then raise exception 'Droits invalides'; end if;
    insert into public.position_permissions values(org,pos,permissions)
      on conflict(structure_id,position_id) do update set rights=excluded.rights;
    return to_jsonb(permissions);
  end if;
  permissions := (select rights from public.position_permissions
    where structure_id=org and position_id=pos);
  permissions:=coalesce(permissions,'{}');
  if op='get' then return to_jsonb(permissions); end if;
  if op='list' then
    if not 'read'=any(permissions) then return null; end if;
    return jsonb_build_object('rights',permissions,'rows',coalesce((
      select jsonb_agg(jsonb_build_object('id',a.id,'name',concat_ws(' ',e.first_name,e.last_name),
        'kind',a.type,'start',a.start_date,'end',a.end_date,'version',a.updated_at)
        order by a.start_date)
      from public.employee_absences a join public.employees e on e.id=a.employee_id
      where a.structure_id=org and e.structure_id=org and a.employee_id<>actor.id and a.status='pending'
        and (region_city is null or e.id=any(regional_staff))
    ),'[]'::jsonb));
  end if;
  if op is null or op not in ('edit','approve','reject') or not op=any(permissions)
    then raise exception 'Action interdite'; end if;
  item := (select a from public.employee_absences a
    join public.employees e on e.id=a.employee_id
    where a.id=(payload->>'id')::uuid and a.structure_id=org and e.structure_id=org
      and (region_city is null or e.id=any(regional_staff))
      and a.employee_id<>actor.id and a.status='pending'
      and a.updated_at=(payload->>'version')::timestamptz for update of a);
  if item.id is null then raise exception 'Demande modifiée ou indisponible'; end if;
  if op='edit' then
    first_day:=(payload->>'start')::date;
    last_day:=(payload->>'end')::date;
    if first_day is null or last_day is null or last_day<first_day
      then raise exception 'Dates invalides'; end if;
    update public.employee_absences set start_date=first_day,end_date=last_day,updated_at=now() where id=item.id;
  elsif op='approve' then
    update public.employee_absences set status='approved',approved_by=actor.id,approved_at=now(),updated_at=now() where id=item.id;
  else
    if nullif(trim(payload->>'reason'),'') is null then raise exception 'Motif obligatoire'; end if;
    update public.employee_absences set status='rejected',rejection_reason=trim(payload->>'reason'),updated_at=now() where id=item.id;
  end if;
  return 'true'::jsonb;
end;
$$;
revoke all on function public.position_access(text,jsonb) from public,anon;
grant execute on function public.position_access(text,jsonb) to authenticated;
commit;
