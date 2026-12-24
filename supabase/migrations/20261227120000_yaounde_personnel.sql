begin;

-- Le poste régional ne doit pas hériter du rôle Manager de toute la structure.
create or replace function public.is_yaounde_lead()
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.employees e join public.positions p on p.id=e.position_id
    where e.auth_user_id=auth.uid()
      and translate(lower(trim(p.name)),'éèê','eee')='responsable yaounde'
  )
$$;
revoke all on function public.is_yaounde_lead() from public,anon;
grant execute on function public.is_yaounde_lead() to authenticated;

-- Ne jamais modifier silencieusement le compte de secours.
do $$
begin
  if exists (
    select from public.employees e join public.positions p on p.id=e.position_id
    join auth.users u on u.id=e.auth_user_id
    where translate(lower(trim(p.name)),'éèê','eee')='responsable yaounde'
      and u.raw_app_meta_data->>'sygopia_super_admin'='true'
  ) then
    raise exception 'Séparez le compte super administrateur du poste Responsable Yaoundé avant de continuer.';
  end if;
end;
$$;

update public.employee_roles r set role='employee'
from public.employees e join public.positions p on p.id=e.position_id
where r.employee_id=e.id and r.role in ('admin','manager')
  and translate(lower(trim(p.name)),'éèê','eee')='responsable yaounde';

create or replace function public.guard_yaounde_role()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='employee_roles' then
    if new.role <> 'employee' and exists (
      select from public.employees e join public.positions p on p.id=e.position_id
      where e.id=new.employee_id and translate(lower(trim(p.name)),'éèê','eee')='responsable yaounde'
    ) then raise exception 'Responsable Yaoundé ne peut pas avoir un rôle général.'; end if;
  elsif exists (select from public.positions p where p.id=new.position_id
    and translate(lower(trim(p.name)),'éèê','eee')='responsable yaounde') then
    if exists(select from public.employee_roles where employee_id=new.id and role='admin')
      then raise exception 'Retirez le rôle administrateur avant de choisir le poste régional.'; end if;
    update public.employee_roles set role='employee' where employee_id=new.id and role='manager';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_yaounde_role on public.employee_roles;
create trigger guard_yaounde_role before insert or update of role,employee_id on public.employee_roles
for each row execute function public.guard_yaounde_role();
drop trigger if exists guard_yaounde_position on public.employees;
create trigger guard_yaounde_position after update of position_id on public.employees
for each row execute function public.guard_yaounde_role();

-- Les données individuelles restent privées. Les vues régionales passent par des fonctions ciblées.
do $$
declare
  relation_name text;
  key_name text;
begin
  foreach relation_name in array array['employees','employee_roles','employee_sites','employee_absences',
    'attendances','attendance_events','attendance_anomalies','employee_actions','reports','missions']
  loop
    key_name:=case when relation_name='employees' then 'id' else 'employee_id' end;
    execute format('alter table public.%I enable row level security',relation_name);
    execute format('drop policy if exists yaounde_personal_only on public.%I',relation_name);
    execute format('create policy yaounde_personal_only on public.%I as restrictive for all to authenticated
      using (not (select public.is_yaounde_lead()) or %I=(select public.current_employee_id()))',relation_name,key_name);
  end loop;
end;
$$;

alter view if exists public.employee_site_overview set (security_invoker=true);
alter view if exists public.daily_attendance_overview set (security_invoker=true);

drop policy if exists yaounde_no_assignments on public.employee_sites;
create policy yaounde_no_assignments on public.employee_sites as restrictive for all to authenticated
  using (true) with check (not (select public.is_yaounde_lead()));

create or replace function public.guard_yaounde_self_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.auth_user_id=auth.uid() and (old.position_id,old.auth_user_id,old.structure_id)
    is distinct from (new.position_id,new.auth_user_id,new.structure_id)
    and exists(select from public.positions p where p.id in (old.position_id,new.position_id)
      and translate(lower(trim(p.name)),'éèê','eee')='responsable yaounde')
  then raise exception 'Seul un autre administrateur peut modifier cette affectation régionale.'; end if;
  return new;
end;
$$;
drop trigger if exists guard_yaounde_self_change on public.employees;
create trigger guard_yaounde_self_change before update of position_id,auth_user_id,structure_id on public.employees
for each row execute function public.guard_yaounde_self_change();

create or replace function public.yaounde_personnel()
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(team) order by team.org,team.name),'[]'::jsonb)
  from (
    select concat_ws(' ',e.last_name,e.first_name) as name, org.name as org,
      p.name as job,string_agg(distinct s.name,', ' order by s.name) as sites
    from public.employees e
    join public.structures org on org.id=e.structure_id
    join public.employee_sites es on es.employee_id=e.id and es.is_active
    join public.sites s on s.id=es.site_id and s.is_active and s.structure_id=e.structure_id
    join public.cities c on c.id=s.city_id
    left join public.positions p on p.id=e.position_id
    where public.is_yaounde_lead() and exists (
      select from public.employees me join public.positions mp on mp.id=me.position_id
      join public.structures home on home.id=me.structure_id
      where me.auth_user_id=auth.uid() and me.is_active and me.account_status='active' and mp.is_active
        and lower(trim(home.code)) in ('das-sarl','magistere')
    )
    and e.is_active and e.account_status='active' and e.auth_user_id is distinct from auth.uid()
    and lower(trim(org.code)) in ('das-sarl','magistere')
    and translate(lower(trim(c.name)),'éèê','eee')='yaounde'
    group by e.id,e.last_name,e.first_name,org.name,p.name
  ) team
$$;
revoke all on function public.yaounde_personnel() from public,anon;
grant execute on function public.yaounde_personnel() to authenticated;
commit;
