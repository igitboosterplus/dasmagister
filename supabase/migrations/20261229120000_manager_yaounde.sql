begin;
-- Le rôle de manager régional est dérivé du poste. Ne jamais étendre is_manager(), utilisé sans filtre de ville.
create or replace function public.yaounde_manager_enabled() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.employees e join public.positions p on p.id=e.position_id
    join public.structures o on o.id=e.structure_id
    where e.id=public.current_employee_id() and e.auth_user_id=auth.uid() and e.is_active
      and e.account_status='active' and p.is_active and lower(trim(o.code)) in ('das-sarl','magistere')
      and translate(lower(trim(p.name)),'éèê','eee')='responsable yaounde')
$$;
create or replace function public.yd_city(city uuid,org uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select public.yaounde_manager_enabled() and exists(select from public.cities c,public.structures o
    where c.id=city and o.id=org and lower(trim(o.code)) in ('das-sarl','magistere')
    and translate(lower(trim(c.name)),'éèê','eee')='yaounde')
$$;
create or replace function public.yd_site(sid uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.sites s where s.id=sid and public.yd_city(s.city_id,s.structure_id))
$$;
create or replace function public.yd_staff(emp uuid,exclusive_only boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.employees e where e.id=emp and e.id<>public.current_employee_id()
    and exists(select from public.sites s where s.structure_id=e.structure_id and s.is_active
      and public.yd_city(s.city_id,s.structure_id) and (
        exists(select from public.employee_sites es where es.employee_id=e.id and es.site_id=s.id and es.is_active)
        or (e.account_status='pending' and e.site_id=s.id)))
    and (not exclusive_only or (
      not exists(select from public.employee_sites es where es.employee_id=e.id and es.is_active and not public.yd_site(es.site_id))
      and (e.site_id is null or public.yd_site(e.site_id))
      and not exists(select from public.employee_roles r where r.employee_id=e.id and r.role in ('admin','manager'))
      and not public.is_responsable_rh(e.id)
      and not exists(select from public.positions p where p.id=e.position_id and lower(p.name) like 'responsable yaound%')
    )))
$$;
create or replace function public.yd_attendance(eid uuid,sid uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select public.yd_staff(eid) and public.yd_site(sid) and exists(
    select from public.sites s join public.employees e on e.structure_id=s.structure_id
    where s.id=sid and e.id=eid)
$$;
create or replace function public.yd_position(pid uuid,org uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select pid is null or exists(select from public.positions p where p.id=pid and p.is_active
    and (p.structure_id is null or p.structure_id=org) and lower(trim(p.name)) in
    ('employé','employe','commercial','comptable','magasinier','responsable de magasin','responsable de cave','gérante de cave'))
$$;
-- Les politiques de lecture restrictives restent prioritaires sur les anciennes autorisations.
do $$
declare
  entry record;
  fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('yaounde_manager_enabled','yd_city','yd_site','yd_staff','yd_attendance','yd_position')
  loop
    execute format('revoke all on function %s from public,anon',fn);
    execute format('grant execute on function %s to authenticated',fn);
  end loop;
  for entry in select * from (values
    ('employees','id','public.yd_staff(id)'),
    ('employee_roles','employee_id','public.yd_staff(employee_id)'),
    ('employee_sites','employee_id','public.yd_staff(employee_id) and public.yd_site(site_id)'),
    ('attendances','employee_id','public.yd_attendance(employee_id,site_id)'),
    ('attendance_correction_requests','employee_id','public.yd_attendance(employee_id,site_id)'),
    ('attendance_correction_logs','employee_id','exists(select from public.attendances a where a.id=attendance_id and public.yd_attendance(a.employee_id,a.site_id))'),
    ('employee_absences','employee_id','public.yd_staff(employee_id)'),
    ('missions','employee_id','public.yd_staff(employee_id,true) or (public.yd_staff(employee_id) and created_by=public.current_employee_id())'),
    ('reports','employee_id','public.yd_attendance(employee_id,site_id) or (site_id is null and public.yd_staff(employee_id,true))'),
    ('sites',null,'public.yd_city(city_id,structure_id)'),
    ('site_work_schedules',null,'public.yd_site(site_id)'),
    ('report_attachments',null,'exists(select from public.reports r where r.id=report_id)')
    ) as rules(tbl,owner_col,scope)
  loop
    execute format('alter table public.%I enable row level security',entry.tbl);
    execute format('drop policy if exists yaounde_personal_only on public.%I',entry.tbl);
    execute format('drop policy if exists yd_read on public.%I',entry.tbl);
    execute format('drop policy if exists yd_limit on public.%I',entry.tbl);
    execute format('create policy yd_read on public.%I for select to authenticated using (public.yaounde_manager_enabled() and (%s))',entry.tbl,entry.scope);
    execute format('create policy yd_limit on public.%I as restrictive for select to authenticated using (not public.is_yaounde_lead() or %s or (%s))',
      entry.tbl,case when entry.owner_col is null then 'false' else entry.owner_col||'=public.current_employee_id()' end,entry.scope);
    if entry.owner_col is not null then
      execute format('drop policy if exists yd_self_update on public.%I',entry.tbl);
      execute format('drop policy if exists yd_self_insert on public.%I',entry.tbl);
      execute format('drop policy if exists yd_self_delete on public.%I',entry.tbl);
      execute format('create policy yd_self_delete on public.%I as restrictive for delete to authenticated using (not public.is_yaounde_lead() or %I=public.current_employee_id())',entry.tbl,entry.owner_col);
      execute format('create policy yd_self_update on public.%I as restrictive for update to authenticated using (not public.is_yaounde_lead() or %I=public.current_employee_id() %s)',entry.tbl,entry.owner_col,
        case when entry.tbl='reports' then 'or public.yd_attendance(employee_id,site_id)' else '' end);
      execute format('create policy yd_self_insert on public.%I as restrictive for insert to authenticated with check (not public.is_yaounde_lead() or %I=public.current_employee_id() %s)',entry.tbl,entry.owner_col,
        case when entry.tbl='missions' then 'or (public.yd_staff(employee_id) and created_by=public.current_employee_id())' else '' end);
    end if;
  end loop;
end;
$$;
drop policy if exists yd_sites on public.sites;
create policy yd_sites on public.sites for insert to authenticated with check(public.yd_city(city_id,structure_id));
drop policy if exists yd_update on public.sites;
create policy yd_update on public.sites for update to authenticated using(public.yd_city(city_id,structure_id)) with check(public.yd_city(city_id,structure_id));
drop policy if exists yd_sites_limit on public.sites;
create policy yd_sites_limit on public.sites as restrictive for all to authenticated using(not public.is_yaounde_lead() or public.yd_city(city_id,structure_id));
drop policy if exists yd_schedules on public.site_work_schedules;
create policy yd_schedules on public.site_work_schedules for all to authenticated using(public.yd_site(site_id));
drop policy if exists yd_schedule_limit on public.site_work_schedules;
create policy yd_schedule_limit on public.site_work_schedules as restrictive for all to authenticated using(not public.is_yaounde_lead() or public.yd_site(site_id));
drop policy if exists yd_report on public.reports;
create policy yd_report on public.reports for update to authenticated using(public.yd_attendance(employee_id,site_id));
drop policy if exists yd_mission on public.missions;
create policy yd_mission on public.missions for insert to authenticated with check(
  created_by=public.current_employee_id() and public.yd_staff(employee_id) and status='assigned'
  and exists(select from public.employees e where e.id=missions.employee_id and e.structure_id=missions.structure_id));

create or replace function public.yd_edit_staff(staff uuid,post uuid,site_ids uuid[],lead_site uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  actor uuid:=public.current_employee_id();
  sid uuid;
begin
  org:=(select e.structure_id from public.employees e where e.id=staff and e.is_active for update);
  if org is null or not public.yd_staff(staff,true) or post is null or not public.yd_position(post,org)
    or coalesce(cardinality(site_ids),0)=0 or (lead_site is not null and not lead_site=any(site_ids))
    or exists(select from unnest(site_ids) x where not public.yd_attendance(staff,x)
      or not exists(select from public.sites where id=x and is_active))
    then raise exception 'Vérifiez les sites de Yaoundé et le poste. Les comptes privilégiés ou multivilles relèvent de la direction.'; end if;
  update public.employees set position_id=post,updated_at=now() where id=staff;
  update public.employee_sites set is_active=false,is_responsible=false,updated_at=now()
    where employee_id=staff and is_active and public.yd_site(site_id);
  foreach sid in array site_ids loop
    insert into public.employee_sites(employee_id,site_id,is_active,is_responsible,assigned_by,assigned_at,updated_at)
    values(staff,sid,true,coalesce(sid=lead_site,false),actor,now(),now())
    on conflict(employee_id,site_id) do update set is_active=true,is_responsible=excluded.is_responsible,
      assigned_by=actor,assigned_at=now(),updated_at=now();
  end loop;
end;
$$;
create or replace function public.yd_deactivate(p_employee_id uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.yd_staff(p_employee_id,true) then raise exception 'Désactivation réservée à la direction pour ce compte.'; end if;
  update public.employees set is_active=false,account_status='suspended',deactivated_at=now(),
    deactivated_by=public.current_employee_id(),updated_at=now() where id=p_employee_id and is_active;
  if not found then raise exception 'Compte indisponible'; end if;
  insert into public.audit_logs(actor_employee_id,action,entity_type,entity_id,new_data)
    values(public.current_employee_id(),'EMPLOYEE_DEACTIVATED','employee',p_employee_id,jsonb_build_object('reason',p_reason));
end;
$$;
revoke all on function public.yd_edit_staff(uuid,uuid,uuid[],uuid),public.yd_deactivate(uuid,text) from public,anon;
grant execute on function public.yd_edit_staff(uuid,uuid,uuid[],uuid),public.yd_deactivate(uuid,text) to authenticated;

-- Les deux espaces de structure passent par les mêmes autorisations que les demandes régionales.
create or replace function public.yd_absence(aid uuid,decision text,reason text)
returns void language plpgsql security definer set search_path='' as $$
declare
  a public.employee_absences%rowtype;
begin
  a:=(select x from public.employee_absences x where x.id=aid);
  if not public.yd_staff(a.employee_id) then raise exception 'Demande hors de Yaoundé'; end if;
  perform public.position_access(decision,jsonb_build_object('id',aid,'version',a.updated_at,
    'reason',reason,'code',(select lower(trim(code)) from public.structures where id=a.structure_id)));
end;
$$;
revoke all on function public.yd_absence(uuid,text,text) from public,anon;
grant execute on function public.yd_absence(uuid,text,text) to authenticated;

drop policy if exists yd_org on public.structures;
create policy yd_org on public.structures for select to authenticated
using (public.yaounde_manager_enabled() and lower(trim(code)) in ('das-sarl','magistere'));

-- Les catégories créées par la responsable ne sont visibles que dans sa ville.
alter table public.report_types add column if not exists yaounde_only boolean not null default false;
alter table public.report_types enable row level security;
create or replace function public.yd_report_type_scope() returns trigger language plpgsql
security definer set search_path='' as $$
begin
  if public.is_yaounde_lead() then new.yaounde_only:=true; end if;
  return new;
end;
$$;
drop trigger if exists yd_report_type_scope on public.report_types;
create trigger yd_report_type_scope before insert on public.report_types
for each row execute function public.yd_report_type_scope();
drop policy if exists yd_type_insert on public.report_types;
create policy yd_type_insert on public.report_types for insert to authenticated
with check(public.yaounde_manager_enabled() and yaounde_only and exists(
  select from public.structures o where o.id=report_types.structure_id and lower(trim(o.code)) in ('das-sarl','magistere')));
drop policy if exists yd_type_read on public.report_types;
create policy yd_type_read on public.report_types for select to authenticated
using(public.yaounde_manager_enabled() and exists(select from public.structures o where o.id=report_types.structure_id
  and lower(trim(o.code)) in ('das-sarl','magistere')));
drop policy if exists yd_type_limit on public.report_types;
create policy yd_type_limit on public.report_types as restrictive for select to authenticated
using(not yaounde_only or public.yaounde_manager_enabled() or public.is_admin() or exists(
  select from public.employee_sites es join public.sites s on s.id=es.site_id
  join public.cities c on c.id=s.city_id where es.employee_id=public.current_employee_id()
  and es.is_active and s.is_active and s.structure_id=report_types.structure_id
  and translate(lower(trim(c.name)),'éèê','eee')='yaounde'));

-- Regional RPC checks
CREATE OR REPLACE FUNCTION public.approve_absence(p_absence_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_absence public.employee_absences%ROWTYPE;
BEGIN
    IF public.is_yaounde_lead() THEN
        PERFORM public.yd_absence(p_absence_id,'approve',null);
        RETURN;
    END IF;
    SELECT * INTO v_absence FROM public.employee_absences WHERE id = p_absence_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Absence not found';
    END IF;

    IF NOT public.is_admin() AND NOT (public.is_manager() AND public.current_structure_id() = v_absence.structure_id) THEN
        RAISE EXCEPTION 'Not authorized to approve this absence';
    END IF;

    IF v_absence.status <> 'pending' THEN
        RAISE EXCEPTION 'Absence is not pending';
    END IF;

    UPDATE public.employee_absences
    SET status = 'approved',
        approved_by = public.current_employee_id(),
        approved_at = NOW(),
        updated_at = NOW()
    WHERE id = p_absence_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_attendance(
    p_attendance_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_structure_id UUID;
    v_employee_id UUID;
    v_caller_id UUID;
BEGIN
    v_caller_id := public.current_employee_id();

    SELECT e.structure_id, a.employee_id
    INTO v_structure_id, v_employee_id
    FROM public.attendances a
    JOIN public.employees e ON e.id = a.employee_id
    WHERE a.id = p_attendance_id;

    IF v_structure_id IS NULL THEN
        RAISE EXCEPTION 'ATTENDANCE_NOT_FOUND: Pointage introuvable';
    END IF;

    IF public.is_yaounde_lead() THEN
        IF NOT EXISTS(SELECT FROM public.attendances a WHERE a.id=p_attendance_id
          AND public.yd_attendance(a.employee_id,a.site_id) FOR UPDATE) THEN RAISE EXCEPTION 'Pointage hors zone'; END IF;
    ELSIF NOT public.is_admin()
       AND NOT (
           public.is_manager()
           AND v_structure_id = public.current_structure_id()
       )
    THEN
        RAISE EXCEPTION 'FORBIDDEN: Vous n''êtes pas autorisé à approuver ce pointage';
    END IF;

    IF public.is_responsable_rh(v_caller_id) AND public.employee_is_manager(v_employee_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: Un Responsable RH ne peut pas approuver le pointage d''un manager';
    END IF;

    UPDATE public.attendances
    SET validation_status = 'valid',
        validated_at = NOW(),
        validation_reason = 'Approuvé par le responsable',
        updated_at = NOW()
    WHERE id = p_attendance_id;

    INSERT INTO public.audit_logs (
        actor_employee_id,
        action,
        entity_type,
        entity_id,
        new_data
    )
    VALUES (
        v_caller_id,
        'ATTENDANCE_APPROVED',
        'attendance',
        p_attendance_id,
        jsonb_build_object('validation_status', 'valid')
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_registration(
    p_employee_id UUID,
    p_service_id UUID DEFAULT NULL,
    p_position_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_emp RECORD;
    v_actor_employee_id UUID;
    v_caller_structure_id UUID;
    v_is_authorized BOOLEAN := FALSE;
BEGIN
    SELECT id, structure_id, account_status
    INTO v_emp
    FROM public.employees
    WHERE id = p_employee_id
      AND account_status IN ('pending', 'rejected');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employé en attente ou rejeté introuvable';
    END IF;

    IF public.is_yaounde_lead() THEN
        v_is_authorized := public.yd_staff(p_employee_id,true) AND v_emp.account_status='pending'
        AND public.yd_position(coalesce(p_position_id,(select position_id from public.employees where id=p_employee_id)),v_emp.structure_id) AND p_service_id IS NULL;
    ELSIF public.is_admin() THEN
        v_is_authorized := TRUE;
    ELSE
        v_actor_employee_id := public.current_employee_id();
        v_caller_structure_id := public.current_structure_id();

        IF (public.is_manager() OR public.is_responsable_rh(v_actor_employee_id)) THEN
            IF v_emp.structure_id IS NULL OR v_caller_structure_id IS NULL OR v_emp.structure_id = v_caller_structure_id THEN
                v_is_authorized := TRUE;
            END IF;
        END IF;
    END IF;

    IF NOT v_is_authorized THEN
        RAISE EXCEPTION 'Vous n''avez pas les autorisations nécessaires pour valider cette inscription';
    END IF;

    -- Activation de l'employé
    UPDATE public.employees
    SET
        account_status = 'active',
        is_active = TRUE,
        service_id = COALESCE(p_service_id, service_id),
        position_id = COALESCE(p_position_id, position_id),
        approved_by = public.current_employee_id(),
        approved_at = NOW(),
        rejection_reason = NULL,
        updated_at = NOW()
    WHERE id = p_employee_id;

    -- Audit log
    BEGIN
        INSERT INTO public.audit_logs (
            actor_employee_id,
            action,
            entity_type,
            entity_id,
            new_data
        )
        VALUES (
            public.current_employee_id(),
            'REGISTRATION_APPROVED',
            'employee',
            p_employee_id,
            jsonb_build_object(
                'approved_by', public.current_employee_id(),
                'approved_at', NOW(),
                'service_id', p_service_id,
                'position_id', p_position_id
            )
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    -- Notification de validation pour le nouvel employé
    BEGIN
        INSERT INTO public.notifications (
            recipient_employee_id,
            type,
            title,
            message,
            entity_type,
            entity_id
        )
        VALUES (
            p_employee_id,
            'registration_approved',
            'Inscription validée !',
            'Votre compte a été activé avec succès par votre direction. Vous pouvez dès à présent utiliser toutes les fonctionnalités de l''application.',
            'employee',
            p_employee_id
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_absence(p_absence_id UUID, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_absence public.employee_absences%ROWTYPE;
BEGIN
    IF public.is_yaounde_lead() THEN
        PERFORM public.yd_absence(p_absence_id,'reject',p_reason);
        RETURN;
    END IF;
    SELECT * INTO v_absence FROM public.employee_absences WHERE id = p_absence_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Absence not found';
    END IF;

    IF NOT public.is_admin() AND NOT (public.is_manager() AND public.current_structure_id() = v_absence.structure_id) THEN
        RAISE EXCEPTION 'Not authorized to reject this absence';
    END IF;

    IF v_absence.status <> 'pending' THEN
        RAISE EXCEPTION 'Absence is not pending';
    END IF;

    UPDATE public.employee_absences
    SET status = 'rejected',
        rejection_reason = p_reason,
        updated_at = NOW()
    WHERE id = p_absence_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_attendance(
    p_attendance_id UUID,
    p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_structure_id UUID;
    v_employee_id UUID;
    v_caller_id UUID;
BEGIN
    v_caller_id := public.current_employee_id();

    IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
        RAISE EXCEPTION 'REASON_REQUIRED: Un motif de rejet est obligatoire';
    END IF;

    SELECT e.structure_id, a.employee_id
    INTO v_structure_id, v_employee_id
    FROM public.attendances a
    JOIN public.employees e ON e.id = a.employee_id
    WHERE a.id = p_attendance_id;

    IF v_structure_id IS NULL THEN
        RAISE EXCEPTION 'ATTENDANCE_NOT_FOUND: Pointage introuvable';
    END IF;

    IF public.is_yaounde_lead() THEN
        IF NOT EXISTS(SELECT FROM public.attendances a WHERE a.id=p_attendance_id
          AND public.yd_attendance(a.employee_id,a.site_id) FOR UPDATE) THEN RAISE EXCEPTION 'Pointage hors zone'; END IF;
    ELSIF NOT public.is_admin()
       AND NOT (
           public.is_manager()
           AND v_structure_id = public.current_structure_id()
       )
    THEN
        RAISE EXCEPTION 'FORBIDDEN: Vous n''êtes pas autorisé à rejeter ce pointage';
    END IF;

    IF public.is_responsable_rh(v_caller_id) AND public.employee_is_manager(v_employee_id) THEN
        RAISE EXCEPTION 'FORBIDDEN: Un Responsable RH ne peut pas rejeter le pointage d''un manager';
    END IF;

    UPDATE public.attendances
    SET validation_status = 'rejected',
        validated_at = NOW(),
        validation_reason = trim(p_reason),
        updated_at = NOW()
    WHERE id = p_attendance_id;

    INSERT INTO public.audit_logs (
        actor_employee_id,
        action,
        entity_type,
        entity_id,
        new_data
    )
    VALUES (
        v_caller_id,
        'ATTENDANCE_REJECTED',
        'attendance',
        p_attendance_id,
        jsonb_build_object('validation_status', 'rejected', 'reason', trim(p_reason))
    );

    INSERT INTO public.notifications (
        recipient_employee_id,
        type,
        title,
        message,
        entity_type,
        entity_id
    )
    VALUES (
        v_employee_id,
        'attendance_rejected',
        'Pointage invalidé',
        'Votre pointage a été invalidé par votre responsable. Motif : ' || trim(p_reason),
        'attendance',
        p_attendance_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_registration(
    p_employee_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_emp RECORD;
    v_actor_employee_id UUID;
    v_caller_structure_id UUID;
    v_is_authorized BOOLEAN := FALSE;
    v_clean_reason TEXT;
BEGIN
    v_clean_reason := COALESCE(NULLIF(TRIM(p_reason), ''), 'Inscription non retenue par la direction.');

    -- 1. Récupérer l'employé ciblé
    SELECT id, structure_id, account_status, is_active, first_name, last_name
    INTO v_emp
    FROM public.employees
    WHERE id = p_employee_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Employé introuvable avec l''ID %', p_employee_id;
    END IF;

    -- Si déjà rejeté, mettre à jour le motif et le statut sans erreur
    IF v_emp.account_status = 'rejected' THEN
        UPDATE public.employees
        SET rejection_reason = v_clean_reason,
            is_active = FALSE,
            updated_at = NOW()
        WHERE id = p_employee_id;
        RETURN;
    END IF;

    -- Ne peut rejeter que des inscriptions en attente (ou non actives)
    IF v_emp.account_status != 'pending' AND v_emp.is_active = TRUE THEN
        RAISE EXCEPTION 'Impossible de refuser un compte déjà actif (statut: %). Utilisez plutôt la suspension ou désactivation.', v_emp.account_status;
    END IF;

    -- 2. Vérification des autorisations
    IF public.is_yaounde_lead() THEN
        v_is_authorized := public.yd_staff(p_employee_id,true) AND v_emp.account_status='pending'
        ;
    ELSIF public.is_admin() THEN
        v_is_authorized := TRUE;
    ELSE
        v_actor_employee_id := public.current_employee_id();
        v_caller_structure_id := public.current_structure_id();

        IF (public.is_manager() OR public.is_responsable_rh(v_actor_employee_id)) THEN
            -- Autorisé si l'employé est dans la même structure ou sans structure
            IF v_emp.structure_id IS NULL OR v_caller_structure_id IS NULL OR v_emp.structure_id = v_caller_structure_id THEN
                v_is_authorized := TRUE;
            END IF;
        END IF;
    END IF;

    IF NOT v_is_authorized THEN
        RAISE EXCEPTION 'Vous n''avez pas les autorisations nécessaires pour refuser cette inscription';
    END IF;

    -- 3. Mise à jour de l'employé
    UPDATE public.employees
    SET
        account_status = 'rejected',
        is_active = FALSE,
        rejection_reason = v_clean_reason,
        updated_at = NOW()
    WHERE id = p_employee_id;

    -- 4. Audit log (avec bloc d'exception pour garantir que le refus ne soit jamais bloqué)
    BEGIN
        INSERT INTO public.audit_logs (
            actor_employee_id,
            action,
            entity_type,
            entity_id,
            new_data
        )
        VALUES (
            public.current_employee_id(),
            'REGISTRATION_REJECTED',
            'employee',
            p_employee_id,
            jsonb_build_object(
                'rejected_by', public.current_employee_id(),
                'rejected_at', NOW(),
                'reason', v_clean_reason
            )
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    -- 5. Notification de refus transmise au candidat (avec bloc d'exception)
    BEGIN
        INSERT INTO public.notifications (
            recipient_employee_id,
            type,
            title,
            message,
            entity_type,
            entity_id
        )
        VALUES (
            p_employee_id,
            'registration_rejected',
            'Inscription refusée',
            v_clean_reason,
            'employee',
            p_employee_id
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_employee_schedule(
    p_employee_id UUID,
    p_work_schedule_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_structure UUID;
    v_caller_emp UUID;
BEGIN
    v_caller_emp := public.current_employee_id();

    SELECT structure_id INTO v_target_structure
    FROM public.employees
    WHERE id = p_employee_id;

    IF v_target_structure IS NULL THEN
        RAISE EXCEPTION 'Employee not found';
    END IF;

    -- Vérification des droits Manager / RH / Admin
    IF public.is_yaounde_lead() THEN
        IF NOT public.yd_staff(p_employee_id,true) THEN RAISE EXCEPTION 'Horaire hors zone'; END IF;
    ELSIF NOT public.is_admin()
       AND NOT (
           (public.is_manager() OR public.is_responsable_rh(v_caller_emp))
           AND public.current_structure_id() = v_target_structure
       )
    THEN
        RAISE EXCEPTION 'Not authorized to change schedule for this employee';
    END IF;

    -- Si un horaire est spécifié, vérifier qu'il appartient bien à la structure
    IF p_work_schedule_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.magistere_work_schedules
            WHERE id = p_work_schedule_id AND structure_id = v_target_structure
        ) THEN
            RAISE EXCEPTION 'Invalid work schedule for this structure';
        END IF;
    END IF;

    UPDATE public.employees
    SET work_schedule_id = p_work_schedule_id,
        updated_at = NOW()
    WHERE id = p_employee_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_attendance_correction_request(
    p_request_id UUID,
    p_decision TEXT,
    p_reason TEXT DEFAULT NULL,
    p_adjusted_check_in TIMESTAMPTZ DEFAULT NULL,
    p_adjusted_check_out TIMESTAMPTZ DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id UUID;
    v_req public.attendance_correction_requests%ROWTYPE;
    v_target_emp public.employees%ROWTYPE;
    v_attendance public.attendances%ROWTYPE;
    v_attendance_id UUID;
    v_final_check_in TIMESTAMPTZ;
    v_final_check_out TIMESTAMPTZ;
    v_action_type TEXT;
    v_note TEXT;
    v_is_reset BOOLEAN := false;
BEGIN
    v_caller_id := public.current_employee_id();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;

    IF p_decision NOT IN ('approve', 'reject', 'adjust') THEN
        RAISE EXCEPTION 'INVALID_DECISION: Décision invalide';
    END IF;

    SELECT * INTO v_req
    FROM public.attendance_correction_requests
    WHERE id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'REQUEST_NOT_FOUND: Demande introuvable';
    END IF;

    IF v_req.status <> 'pending' THEN
        RAISE EXCEPTION 'REQUEST_ALREADY_REVIEWED: Cette demande a déjà été traitée';
    END IF;

    SELECT * INTO v_target_emp
    FROM public.employees
    WHERE id = v_req.employee_id;

    IF v_caller_id = v_req.employee_id THEN
        RAISE EXCEPTION 'CANNOT_REVIEW_OWN_REQUEST: Un responsable ne peut pas approuver ses propres demandes';
    END IF;

    IF public.is_yaounde_lead() THEN
        IF NOT public.yd_attendance(v_req.employee_id,v_req.site_id)
          OR (v_req.attendance_id IS NOT NULL AND NOT EXISTS(
            SELECT FROM public.attendances a WHERE a.id=v_req.attendance_id AND a.employee_id=v_req.employee_id
              AND a.site_id=v_req.site_id FOR UPDATE))
        THEN RAISE EXCEPTION 'Correction hors zone'; END IF;
    ELSIF NOT public.is_admin() THEN
        IF NOT (public.is_manager() AND public.current_structure_id() = v_target_emp.structure_id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Vous n''avez pas les droits de gestion sur cet employé';
        END IF;

        IF public.is_responsable_rh(v_caller_id) AND public.employee_is_manager(v_target_emp.id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Un Responsable RH ne peut pas régulariser un manager';
        END IF;
    END IF;

    IF p_decision = 'reject' THEN
        IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
            RAISE EXCEPTION 'REASON_REQUIRED: Un motif de refus est obligatoire';
        END IF;

        UPDATE public.attendance_correction_requests
        SET status = 'rejected',
            rejection_reason = trim(p_reason),
            reviewed_by = v_caller_id,
            reviewed_at = NOW(),
            updated_at = NOW()
        WHERE id = p_request_id;

        INSERT INTO public.attendance_correction_logs (
            attendance_id,
            request_id,
            employee_id,
            action_by,
            action_type,
            previous_check_in,
            previous_check_out,
            new_check_in,
            new_check_out,
            reason
        )
        VALUES (
            v_req.attendance_id,
            v_req.id,
            v_req.employee_id,
            v_caller_id,
            'request_rejected',
            v_req.original_check_in,
            v_req.original_check_out,
            NULL,
            NULL,
            trim(p_reason)
        );

        INSERT INTO public.notifications (
            recipient_employee_id,
            type,
            title,
            message,
            entity_type,
            entity_id
        )
        VALUES (
            v_req.employee_id,
            'attendance_correction_rejected',
            'Demande de régularisation refusée',
            'Votre demande de régularisation du ' || to_char(v_req.attendance_date, 'DD/MM/YYYY') || ' a été refusée. Motif : ' || trim(p_reason),
            'attendance_correction_request',
            v_req.id
        );

    ELSIF p_decision = 'approve' THEN
        v_is_reset := (v_req.correction_type = 'reset_checkout');

        IF v_is_reset THEN
            v_final_check_in := v_req.original_check_in;
            v_final_check_out := NULL;
            v_action_type := 'checkout_reset_approved';
            v_note := COALESCE(trim(p_reason), 'Réinitialisation de l''heure de départ pour permettre à l''employé de repointer');
        ELSE
            v_final_check_in := v_req.requested_check_in;
            v_final_check_out := v_req.requested_check_out;
            v_action_type := 'request_approved';
            v_note := COALESCE(trim(p_reason), v_req.reason);
        END IF;

        IF v_req.attendance_id IS NOT NULL THEN
            IF v_is_reset THEN
                UPDATE public.attendances
                SET check_out = NULL,
                    check_out_latitude = NULL,
                    check_out_longitude = NULL,
                    check_out_accuracy_m = NULL,
                    check_out_distance_m = NULL,
                    check_out_method = NULL,
                    is_regularized = true,
                    regularized_at = NOW(),
                    regularized_by = v_caller_id,
                    regularization_type = 'request_approved',
                    regularization_note = v_note,
                    attendance_status = 'present',
                    updated_at = NOW()
                WHERE id = v_req.attendance_id;
            ELSE
                UPDATE public.attendances
                SET check_in = COALESCE(v_final_check_in, check_in),
                    check_out = COALESCE(v_final_check_out, check_out),
                    is_regularized = true,
                    regularized_at = NOW(),
                    regularized_by = v_caller_id,
                    regularization_type = 'request_approved',
                    regularization_note = v_note,
                    validation_status = 'valid',
                    attendance_status = CASE WHEN COALESCE(v_final_check_out, check_out) IS NOT NULL THEN 'completed' ELSE 'present' END,
                    updated_at = NOW()
                WHERE id = v_req.attendance_id;
            END IF;

            v_attendance_id := v_req.attendance_id;
        ELSE
            INSERT INTO public.attendances (
                employee_id,
                site_id,
                attendance_date,
                check_in,
                check_out,
                attendance_status,
                validation_status,
                validation_method,
                is_regularized,
                regularized_at,
                regularized_by,
                regularization_type,
                regularization_note,
                check_in_method,
                check_out_method,
                created_at,
                updated_at
            )
            VALUES (
                v_target_emp.id,
                v_req.site_id,
                v_req.attendance_date,
                v_final_check_in,
                v_final_check_out,
                CASE WHEN v_final_check_out IS NOT NULL THEN 'completed' ELSE 'present' END,
                'valid',
                'manager',
                true,
                NOW(),
                v_caller_id,
                'request_approved',
                v_note,
                'manager',
                'manager',
                NOW(),
                NOW()
            )
            RETURNING id INTO v_attendance_id;
        END IF;

        UPDATE public.attendance_correction_requests
        SET status = 'approved',
            approved_check_in = v_final_check_in,
            approved_check_out = v_final_check_out,
            attendance_id = v_attendance_id,
            reviewed_by = v_caller_id,
            reviewed_at = NOW(),
            updated_at = NOW()
        WHERE id = p_request_id;

        INSERT INTO public.attendance_correction_logs (
            attendance_id,
            request_id,
            employee_id,
            action_by,
            action_type,
            previous_check_in,
            previous_check_out,
            new_check_in,
            new_check_out,
            reason
        )
        VALUES (
            v_attendance_id,
            v_req.id,
            v_req.employee_id,
            v_caller_id,
            v_action_type,
            v_req.original_check_in,
            v_req.original_check_out,
            v_final_check_in,
            v_final_check_out,
            v_note
        );

        INSERT INTO public.notifications (
            recipient_employee_id,
            type,
            title,
            message,
            entity_type,
            entity_id
        )
        VALUES (
            v_req.employee_id,
            'attendance_correction_approved',
            CASE WHEN v_is_reset THEN 'Départ réinitialisé avec succès' ELSE 'Demande de régularisation approuvée' END,
            CASE
                WHEN v_is_reset THEN
                    'Votre heure de départ du ' || to_char(v_req.attendance_date, 'DD/MM/YYYY') || ' a été réinitialisée. Vous pouvez désormais repointer votre départ sur l''application.'
                ELSE
                    'Votre demande de régularisation du ' || to_char(v_req.attendance_date, 'DD/MM/YYYY') || ' a été validée avec succès.'
            END,
            'attendance_correction_request',
            v_req.id
        );

    ELSIF p_decision = 'adjust' THEN
        IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
            RAISE EXCEPTION 'REASON_REQUIRED: Une justification est obligatoire pour tout ajustement d''horaire';
        END IF;

        v_final_check_in := COALESCE(p_adjusted_check_in, v_req.requested_check_in);
        v_final_check_out := COALESCE(p_adjusted_check_out, v_req.requested_check_out);
        v_action_type := 'request_adjusted';
        v_note := trim(p_reason);

        IF v_final_check_in IS NOT NULL AND v_final_check_out IS NOT NULL AND v_final_check_out < v_final_check_in THEN
            RAISE EXCEPTION 'INVALID_TIME_RANGE: L''heure de sortie ajustée doit être postérieure à l''heure d''arrivée';
        END IF;

        IF v_req.attendance_id IS NOT NULL THEN
            UPDATE public.attendances
            SET check_in = COALESCE(v_final_check_in, check_in),
                check_out = COALESCE(v_final_check_out, check_out),
                is_regularized = true,
                regularized_at = NOW(),
                regularized_by = v_caller_id,
                regularization_type = 'request_approved',
                regularization_note = 'Ajusté par le responsable : ' || v_note,
                validation_status = 'valid',
                attendance_status = CASE WHEN COALESCE(v_final_check_out, check_out) IS NOT NULL THEN 'completed' ELSE 'present' END,
                updated_at = NOW()
            WHERE id = v_req.attendance_id;

            v_attendance_id := v_req.attendance_id;
        ELSE
            INSERT INTO public.attendances (
                employee_id,
                site_id,
                attendance_date,
                check_in,
                check_out,
                attendance_status,
                validation_status,
                validation_method,
                is_regularized,
                regularized_at,
                regularized_by,
                regularization_type,
                regularization_note,
                check_in_method,
                check_out_method,
                created_at,
                updated_at
            )
            VALUES (
                v_target_emp.id,
                v_req.site_id,
                v_req.attendance_date,
                v_final_check_in,
                v_final_check_out,
                CASE WHEN v_final_check_out IS NOT NULL THEN 'completed' ELSE 'present' END,
                'valid',
                'manager',
                true,
                NOW(),
                v_caller_id,
                'request_approved',
                'Ajusté par le responsable : ' || v_note,
                'manager',
                'manager',
                NOW(),
                NOW()
            )
            RETURNING id INTO v_attendance_id;
        END IF;

        UPDATE public.attendance_correction_requests
        SET status = 'approved',
            approved_check_in = v_final_check_in,
            approved_check_out = v_final_check_out,
            attendance_id = v_attendance_id,
            reviewed_by = v_caller_id,
            reviewed_at = NOW(),
            updated_at = NOW()
        WHERE id = p_request_id;

        INSERT INTO public.attendance_correction_logs (
            attendance_id,
            request_id,
            employee_id,
            action_by,
            action_type,
            previous_check_in,
            previous_check_out,
            new_check_in,
            new_check_out,
            reason
        )
        VALUES (
            v_attendance_id,
            v_req.id,
            v_req.employee_id,
            v_caller_id,
            v_action_type,
            v_req.original_check_in,
            v_req.original_check_out,
            v_final_check_in,
            v_final_check_out,
            v_note
        );

        INSERT INTO public.notifications (
            recipient_employee_id,
            type,
            title,
            message,
            entity_type,
            entity_id
        )
        VALUES (
            v_req.employee_id,
            'attendance_correction_approved',
            'Demande de régularisation approuvée avec ajustement',
            'Votre demande de régularisation du ' || to_char(v_req.attendance_date, 'DD/MM/YYYY') || ' a été validée avec ajustement d''horaire.',
            'attendance_correction_request',
            v_req.id
        );
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.direct_manager_regularize_attendance(
    p_employee_id UUID,
    p_attendance_date DATE,
    p_site_id UUID,
    p_check_in TIMESTAMPTZ DEFAULT NULL,
    p_check_out TIMESTAMPTZ DEFAULT NULL,
    p_reason TEXT DEFAULT NULL,
    p_reset_check_out BOOLEAN DEFAULT FALSE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id UUID;
    v_target_emp public.employees%ROWTYPE;
    v_attendance public.attendances%ROWTYPE;
    v_attendance_id UUID;
    v_prev_in TIMESTAMPTZ;
    v_prev_out TIMESTAMPTZ;
    v_final_in TIMESTAMPTZ;
    v_final_out TIMESTAMPTZ;
    v_site_id UUID := p_site_id;
    v_late_res RECORD;
    v_late_mins INTEGER := 0;
    v_val_status TEXT := 'valid';
    v_sched_start TIME;
    v_sched_end TIME;
    v_action_type TEXT := 'direct_regularization';
BEGIN
    v_caller_id := public.current_employee_id();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;

    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION 'REASON_REQUIRED: Un motif obligatoire d''au moins 5 caractères est requis';
    END IF;

    IF NOT p_reset_check_out AND p_check_in IS NULL AND p_check_out IS NULL THEN
        RAISE EXCEPTION 'HOURS_REQUIRED: Vous devez spécifier au moins une heure d''arrivée ou de sortie, ou choisir de réinitialiser le départ';
    END IF;

    IF NOT p_reset_check_out AND p_check_in IS NOT NULL AND p_check_out IS NOT NULL AND p_check_out < p_check_in THEN
        RAISE EXCEPTION 'INVALID_TIME_RANGE: L''heure de sortie doit être postérieure à l''heure d''arrivée';
    END IF;

    IF p_attendance_date > (NOW() AT TIME ZONE 'Africa/Douala')::DATE THEN
        RAISE EXCEPTION 'FUTURE_DATE_NOT_ALLOWED: Impossible de régulariser une date future';
    END IF;

    IF v_caller_id = p_employee_id THEN
        RAISE EXCEPTION 'CANNOT_REGULARIZE_SELF: Un manager ne peut pas régulariser ses propres pointages';
    END IF;

    SELECT * INTO v_target_emp
    FROM public.employees
    WHERE id = p_employee_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND: Employé introuvable';
    END IF;

    IF public.is_yaounde_lead() THEN
        IF NOT public.yd_attendance(p_employee_id,p_site_id)
          OR EXISTS(SELECT FROM public.attendances a WHERE a.employee_id=p_employee_id
            AND a.attendance_date=p_attendance_date AND NOT public.yd_site(a.site_id))
        THEN RAISE EXCEPTION 'Choisissez un site de Yaoundé et une journée sans pointage hors région.'; END IF;
    ELSIF NOT public.is_admin() THEN
        IF NOT (public.is_manager() AND public.current_structure_id() = v_target_emp.structure_id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Vous ne pouvez régulariser que les employés de votre structure';
        END IF;

        IF public.is_responsable_rh(v_caller_id) AND public.employee_is_manager(p_employee_id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Un Responsable RH ne peut pas régulariser un manager';
        END IF;
    END IF;

    IF v_site_id IS NULL THEN
        SELECT site_id INTO v_site_id
        FROM public.employee_sites
        WHERE employee_id = p_employee_id AND is_active = true
        ORDER BY is_primary DESC, created_at ASC
        LIMIT 1;
    END IF;

    IF v_site_id IS NULL THEN
        SELECT id INTO v_site_id
        FROM public.sites
        WHERE structure_id = v_target_emp.structure_id AND is_active = true
        ORDER BY created_at ASC
        LIMIT 1;
    END IF;

    -- Recherche de la présence existante
    SELECT * INTO v_attendance
    FROM public.attendances
    WHERE employee_id = p_employee_id
      AND attendance_date = p_attendance_date
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
        v_attendance_id := v_attendance.id;
        v_prev_in := v_attendance.check_in;
        v_prev_out := v_attendance.check_out;

        v_final_in := COALESCE(p_check_in, v_attendance.check_in);

        IF p_reset_check_out THEN
            v_final_out := NULL;
            v_action_type := 'direct_regularization_checkout_reset';
        ELSE
            v_final_out := COALESCE(p_check_out, v_attendance.check_out);
        END IF;

        IF v_final_in IS NOT NULL AND v_final_out IS NOT NULL AND v_final_out < v_final_in THEN
            RAISE EXCEPTION 'INVALID_TIME_RANGE: La sortie doit être postérieure à l''arrivée existante';
        END IF;

        -- Recalcul du retard selon shift ou site si l'arrivée est modifiée ou recalculée
        IF v_final_in IS NOT NULL THEN
            SELECT * INTO v_late_res
            FROM public.calculate_attendance_lateness(p_employee_id, v_site_id, v_final_in);

            v_sched_start := v_late_res.scheduled_start;
            v_sched_end := v_late_res.scheduled_end;
            v_late_mins := v_late_res.late_minutes;
            v_val_status := CASE WHEN v_late_res.is_late THEN 'late' ELSE 'valid' END;
        ELSE
            v_sched_start := v_attendance.scheduled_start;
            v_sched_end := v_attendance.scheduled_end;
            v_late_mins := v_attendance.late_minutes;
            v_val_status := 'valid';
        END IF;

        -- Mise à jour
        IF p_reset_check_out THEN
            UPDATE public.attendances
            SET check_in = v_final_in,
                check_out = NULL,
                check_out_latitude = NULL,
                check_out_longitude = NULL,
                check_out_accuracy_m = NULL,
                check_out_distance_m = NULL,
                check_out_method = NULL,
                site_id = COALESCE(v_site_id, site_id),
                scheduled_start = v_sched_start,
                scheduled_end = v_sched_end,
                late_minutes = v_late_mins,
                is_regularized = true,
                regularized_at = NOW(),
                regularized_by = v_caller_id,
                regularization_type = 'direct_manager',
                regularization_note = trim(p_reason),
                validation_status = v_val_status,
                attendance_status = 'present',
                updated_at = NOW()
            WHERE id = v_attendance_id;
        ELSE
            UPDATE public.attendances
            SET check_in = v_final_in,
                check_out = v_final_out,
                site_id = COALESCE(v_site_id, site_id),
                scheduled_start = v_sched_start,
                scheduled_end = v_sched_end,
                late_minutes = v_late_mins,
                is_regularized = true,
                regularized_at = NOW(),
                regularized_by = v_caller_id,
                regularization_type = 'direct_manager',
                regularization_note = trim(p_reason),
                validation_status = v_val_status,
                attendance_status = CASE WHEN v_final_out IS NOT NULL THEN 'completed' ELSE 'present' END,
                updated_at = NOW()
            WHERE id = v_attendance_id;
        END IF;

        IF v_final_out IS NOT NULL THEN
            UPDATE public.attendance_anomalies
            SET resolved_at = NOW(),
                resolved_by = v_caller_id,
                resolution_note = 'Régularisé par le responsable : ' || trim(p_reason)
            WHERE attendance_id = v_attendance_id
              AND type = 'missing_checkout'
              AND resolved_at IS NULL;
        END IF;

    ELSE
        IF p_reset_check_out THEN
            RAISE EXCEPTION 'NO_CHECK_IN_FOUND: Impossible de réinitialiser le départ pour une journée sans pointage existant';
        END IF;

        v_prev_in := NULL;
        v_prev_out := NULL;
        v_final_in := p_check_in;
        v_final_out := p_check_out;

        IF v_final_in IS NOT NULL THEN
            SELECT * INTO v_late_res
            FROM public.calculate_attendance_lateness(p_employee_id, v_site_id, v_final_in);

            v_sched_start := v_late_res.scheduled_start;
            v_sched_end := v_late_res.scheduled_end;
            v_late_mins := v_late_res.late_minutes;
            v_val_status := CASE WHEN v_late_res.is_late THEN 'late' ELSE 'valid' END;
        ELSE
            v_sched_start := NULL;
            v_sched_end := NULL;
            v_late_mins := 0;
            v_val_status := 'valid';
        END IF;

        INSERT INTO public.attendances (
            employee_id,
            site_id,
            attendance_date,
            check_in,
            check_out,
            attendance_status,
            validation_status,
            validation_method,
            is_regularized,
            regularized_at,
            regularized_by,
            regularization_type,
            regularization_note,
            check_in_method,
            check_out_method,
            scheduled_start,
            scheduled_end,
            late_minutes,
            created_at,
            updated_at
        )
        VALUES (
            p_employee_id,
            v_site_id,
            p_attendance_date,
            v_final_in,
            v_final_out,
            CASE WHEN v_final_out IS NOT NULL THEN 'completed' ELSE 'present' END,
            v_val_status,
            'manager',
            true,
            NOW(),
            v_caller_id,
            'direct_manager',
            trim(p_reason),
            'manager',
            'manager',
            v_sched_start,
            v_sched_end,
            v_late_mins,
            NOW(),
            NOW()
        )
        RETURNING id INTO v_attendance_id;
    END IF;

    -- Traçabilité immuable
    INSERT INTO public.attendance_correction_logs (
        attendance_id,
        employee_id,
        action_by,
        action_type,
        previous_check_in,
        previous_check_out,
        new_check_in,
        new_check_out,
        reason,
        metadata
    )
    VALUES (
        v_attendance_id,
        p_employee_id,
        v_caller_id,
        v_action_type,
        v_prev_in,
        v_prev_out,
        v_final_in,
        v_final_out,
        trim(p_reason),
        jsonb_build_object(
            'regularized_by', v_caller_id,
            'regularized_at', NOW(),
            'late_minutes', v_late_mins,
            'validation_status', v_val_status,
            'check_out_reset_to_null', p_reset_check_out
        )
    );

    -- Notification de l'employé
    INSERT INTO public.notifications (
        recipient_employee_id,
        type,
        title,
        message,
        entity_type,
        entity_id
    )
    VALUES (
        p_employee_id,
        'attendance_regularized_direct',
        CASE
            WHEN p_reset_check_out THEN 'Heure de départ réinitialisée par votre responsable'
            ELSE 'Pointage régularisé par votre responsable'
        END,
        CASE
            WHEN p_reset_check_out THEN
                'Votre heure de départ du ' || to_char(p_attendance_date, 'DD/MM/YYYY') || ' a été réinitialisée par votre responsable. Vous pouvez à nouveau pointer votre départ sur l''application lorsqu''elle se terminera. Motif : ' || trim(p_reason)
            ELSE
                'Vos heures de présence du ' || to_char(p_attendance_date, 'DD/MM/YYYY') || ' ont été régularisées par votre responsable. Motif : ' || trim(p_reason)
        END,
        'attendance',
        v_attendance_id
    );

    RETURN v_attendance_id;
END;
$$;

commit;
