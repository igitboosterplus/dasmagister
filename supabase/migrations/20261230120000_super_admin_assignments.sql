begin;
create or replace function public.validate_employee_site_assignment()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  info record;
begin
  if not new.is_active then
    if new.is_responsible then raise exception 'Un site responsable doit être actif.'; end if;
    return new;
  end if;
  for info in
    select e.structure_id as home,s.structure_id as dest,
      lower(trim(h.code)) as origin_code,lower(trim(d.code)) as dest_code,
      translate(lower(trim(p.name)),'éèê','eee') as title,
      translate(lower(trim(c.name)),'éèê','eee') as city,
      s.is_active as active_site
    from public.employees e
    join public.structures h on h.id=e.structure_id
    join public.sites s on s.id=new.site_id
    join public.structures d on d.id=s.structure_id
    left join public.cities c on c.id=s.city_id
    left join public.positions p on p.id=e.position_id and p.is_active
    where e.id=new.employee_id
  loop
    if info.title in ('responsable yaounde','responsable bafoussam','dg','directeur general','directrice generale') then
      if info.active_site is not true then raise exception 'Le site est inactif.'; end if;
      if info.title like 'responsable %' and (info.city is null or info.title <> 'responsable '||info.city) then
        raise exception 'Choisissez un site actif de la ville du responsable régional.';
      end if;
      if info.home<>info.dest and
        (info.origin_code in ('das-sarl','magistere') and info.dest_code in ('das-sarl','magistere')
         and public.is_admin() and auth.jwt()->'app_metadata'->'sygopia_super_admin'='true'::jsonb)
        is not true then
        raise exception 'Seul le super administrateur peut affecter ce responsable aux deux structures.';
      end if;
    elsif info.home<>info.dest then
      raise exception 'Le site doit appartenir à la structure du salarié.';
    end if;
    return new;
  end loop;
  raise exception 'Salarié, site ou structure introuvable.';
end;
$$;
drop trigger if exists trg_validate_employee_site_assignment on public.employee_sites;
create trigger trg_validate_employee_site_assignment before insert or update on public.employee_sites
for each row execute function public.validate_employee_site_assignment();


-- Accès limité au poste et aux sites, sans changement de structure ni de rôle.
create or replace function public.super_assign_sites(staff uuid,post uuid,site_ids uuid[],lead_site uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  editor uuid:=public.current_employee_id();
  home uuid;
  sid uuid;
begin
  if (public.is_admin() and auth.jwt()->'app_metadata'->'sygopia_super_admin'='true'::jsonb
      and exists(select from public.employees e where e.id=editor and e.auth_user_id=auth.uid()
        and e.is_active and e.account_status='active')) is not true then
    raise exception 'Affectation réservée au super administrateur.';
  end if;
  if staff=editor or exists(select from public.employee_roles where employee_id=staff and role='admin')
    then raise exception 'Compte administrateur protégé.'; end if;
  home:=(select e.structure_id from public.employees e join public.structures o on o.id=e.structure_id
    where e.id=staff and lower(trim(o.code)) in ('das-sarl','magistere') for update of e);
  if home is null or not exists(select from public.positions p where p.id=post and p.is_active
      and (p.structure_id is null or p.structure_id=home)) then
    raise exception 'Poste incompatible avec la structure du salarié.';
  end if;
  if site_ids is null or array_position(site_ids,null) is not null
    or (lead_site is not null and not lead_site=any(site_ids))
    or (cardinality(site_ids)=0 and not exists(select from public.employee_roles where employee_id=staff and role='manager'))
    then raise exception 'Vérifiez les sites sélectionnés et le site de responsabilité.'; end if;
  update public.employees set position_id=post,updated_at=now() where id=staff and position_id is distinct from post;
  update public.employee_sites set is_active=false,is_responsible=false,updated_at=now()
    where employee_id=staff and is_active;
  foreach sid in array site_ids loop
    if not exists(select from public.sites where id=sid and is_active)
      then raise exception 'Un site sélectionné est inactif ou introuvable.'; end if;
    insert into public.employee_sites(employee_id,site_id,is_active,is_responsible,assigned_by,assigned_at,updated_at)
      values(staff,sid,true,coalesce(sid=lead_site,false),editor,now(),now())
      on conflict(employee_id,site_id) do update set is_active=true,is_responsible=excluded.is_responsible,
      assigned_by=editor,assigned_at=now(),updated_at=now();
  end loop;
end;
$$;
revoke all on function public.super_assign_sites(uuid,uuid,uuid[],uuid) from public,anon;
grant execute on function public.super_assign_sites(uuid,uuid,uuid[],uuid) to authenticated;
create or replace function public.save_staff_sites(staff uuid,post uuid,site_ids uuid[],lead_site uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare
  editor uuid := public.current_employee_id();
  target uuid;
begin
  if public.is_admin() and auth.jwt()->'app_metadata'->'sygopia_super_admin'='true'::jsonb then
    perform public.super_assign_sites(staff,post,site_ids,lead_site);
    return;
  end if;
  if editor is null or (public.is_admin() or public.is_manager()) is not true
    or site_ids is null or (lead_site is not null and (lead_site=any(site_ids)) is not true)
    then raise exception 'Modification non autorisée ou liste de sites invalide.'; end if;
  update public.employees e set position_id=post,updated_at=now()
    where e.id=staff and (public.is_admin() or e.structure_id=public.current_structure_id())
    and exists(select from public.positions p where p.id=post and p.is_active
      and (p.structure_id is null or p.structure_id=e.structure_id));
  if not found then raise exception 'Poste indisponible ou droits insuffisants.'; end if;
  update public.employee_sites set is_active=false,is_responsible=false,updated_at=now()
    where employee_id=staff and is_active;
  foreach target in array site_ids loop
    if not exists(select from public.sites where id=target and is_active)
      then raise exception 'Site inactif ou indisponible.'; end if;
    insert into public.employee_sites(employee_id,site_id,is_active,is_responsible,assigned_by,assigned_at,updated_at)
      values(staff,target,true,coalesce(target=lead_site,false),editor,now(),now())
      on conflict(employee_id,site_id) do update set is_active=true,is_responsible=excluded.is_responsible,
      assigned_by=editor,assigned_at=now(),updated_at=now();
  end loop;
end;
$$;
revoke all on function public.save_staff_sites(uuid,uuid,uuid[],uuid) from public,anon;
grant execute on function public.save_staff_sites(uuid,uuid,uuid[],uuid) to authenticated;
commit;
