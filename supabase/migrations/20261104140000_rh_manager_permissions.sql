-- ============================================================
-- MIGRATION : PERMISSIONS RESPONSABLE RH (CRÉATION SITE & VALIDATION INSCRIPTIONS)
-- ============================================================

-- 1. Helper : Détection enrichie et tolérante du poste Responsable RH / RH Responsable
CREATE OR REPLACE FUNCTION public.is_responsable_rh(p_employee_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pos_name text;
BEGIN
    IF p_employee_id IS NULL THEN
        RETURN false;
    END IF;

    SELECT p.name INTO v_pos_name
    FROM public.employees e
    JOIN public.positions p ON p.id = e.position_id
    WHERE e.id = p_employee_id;

    IF v_pos_name IS NULL THEN
        RETURN false;
    END IF;

    RETURN (
        LOWER(TRIM(v_pos_name)) = 'responsable rh'
        OR LOWER(TRIM(v_pos_name)) = 'rh responsable'
        OR LOWER(TRIM(v_pos_name)) ILIKE '%responsable rh%'
        OR LOWER(TRIM(v_pos_name)) ILIKE '%rh responsable%'
        OR (LOWER(TRIM(v_pos_name)) ILIKE '%responsable%' AND LOWER(TRIM(v_pos_name)) ILIKE '%rh%')
        OR LOWER(TRIM(v_pos_name)) = 'drh'
        OR LOWER(TRIM(v_pos_name)) ILIKE '%ressources humaines%'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_responsable_rh(uuid) TO authenticated;


-- 2. Étendre is_manager() pour inclure les Responsables RH
-- Cela aligne automatiquement les politiques RLS existantes :
--   - sites (création & mise à jour)
--   - site_work_schedules (gestion des horaires)
--   - employees (mise à jour & validation)
--   - employee_sites (affectation)
CREATE OR REPLACE FUNCTION public.is_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.employee_roles er
        JOIN public.employees e
            ON e.id = er.employee_id
        WHERE er.employee_id = public.current_employee_id()
          AND er.role = 'manager'::employee_role
          AND e.is_active = true
    )
    OR public.is_responsable_rh(public.current_employee_id());
$$;

GRANT EXECUTE ON FUNCTION public.is_manager() TO authenticated;


-- 3. Mettre à jour approve_registration pour autoriser explicitement le Responsable RH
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
    v_target_structure UUID;
    v_first_name TEXT;
    v_last_name TEXT;
BEGIN
    SELECT structure_id, first_name, last_name
    INTO v_target_structure, v_first_name, v_last_name
    FROM public.employees
    WHERE id = p_employee_id
      AND account_status = 'pending';

    IF v_target_structure IS NULL THEN
        RAISE EXCEPTION 'Pending employee not found';
    END IF;

    IF NOT public.is_admin()
       AND NOT (
           (public.is_manager() OR public.is_responsable_rh(public.current_employee_id()))
           AND public.current_structure_id() = v_target_structure
       )
    THEN
        RAISE EXCEPTION 'You cannot approve this registration';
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

    -- Notification de validation pour le nouvel employé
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
        'Votre compte a été activé avec succès par votre responsable. Vous pouvez dès à présent utiliser toutes les fonctionnalités de l''application.',
        'employee',
        p_employee_id
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.approve_registration(UUID, UUID, UUID) TO authenticated;


-- 4. Mettre à jour reject_registration pour autoriser explicitement le Responsable RH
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
    v_structure_id UUID;
BEGIN
    SELECT structure_id
    INTO v_structure_id
    FROM public.employees
    WHERE id = p_employee_id
      AND account_status = 'pending';

    IF v_structure_id IS NULL THEN
        RAISE EXCEPTION 'Pending employee not found';
    END IF;

    IF NOT public.is_admin()
       AND NOT (
           (public.is_manager() OR public.is_responsable_rh(public.current_employee_id()))
           AND public.current_structure_id() = v_structure_id
       )
    THEN
        RAISE EXCEPTION 'You cannot reject this registration';
    END IF;

    UPDATE public.employees
    SET
        account_status = 'rejected',
        is_active = FALSE,
        rejection_reason = p_reason,
        updated_at = NOW()
    WHERE id = p_employee_id;

    -- Audit log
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
            'reason', p_reason
        )
    );

    -- Notification de rejet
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
        COALESCE(p_reason, 'Votre demande d''inscription a été refusée par votre responsable.'),
        'employee',
        p_employee_id
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.reject_registration(UUID, TEXT) TO authenticated;


-- 5. RLS explicite sur public.sites (Insertion et Mise à jour autorisées pour RH)
DROP POLICY IF EXISTS sites_insert_admin_or_manager ON public.sites;
CREATE POLICY sites_insert_admin_or_manager
ON public.sites
FOR INSERT
TO authenticated
WITH CHECK (
    public.is_admin()
    OR (
        (public.is_manager() OR public.is_responsable_rh(public.current_employee_id()))
        AND structure_id = public.current_structure_id()
    )
);

DROP POLICY IF EXISTS sites_update_admin_or_manager ON public.sites;
CREATE POLICY sites_update_admin_or_manager
ON public.sites
FOR UPDATE
TO authenticated
USING (
    public.is_admin()
    OR (
        (public.is_manager() OR public.is_responsable_rh(public.current_employee_id()))
        AND structure_id = public.current_structure_id()
    )
)
WITH CHECK (
    public.is_admin()
    OR (
        (public.is_manager() OR public.is_responsable_rh(public.current_employee_id()))
        AND structure_id = public.current_structure_id()
    )
);


-- 6. RLS explicite sur public.site_work_schedules (Insertion, Mise à jour, Suppression)
DROP POLICY IF EXISTS site_work_schedules_insert ON public.site_work_schedules;
CREATE POLICY site_work_schedules_insert
ON public.site_work_schedules
FOR INSERT
TO authenticated
WITH CHECK (
    public.is_admin()
    OR public.can_manage_site_schedule(site_id)
    OR public.is_responsable_rh(public.current_employee_id())
);

DROP POLICY IF EXISTS site_work_schedules_update ON public.site_work_schedules;
CREATE POLICY site_work_schedules_update
ON public.site_work_schedules
FOR UPDATE
TO authenticated
USING (
    public.is_admin()
    OR public.can_manage_site_schedule(site_id)
    OR public.is_responsable_rh(public.current_employee_id())
)
WITH CHECK (
    public.is_admin()
    OR public.can_manage_site_schedule(site_id)
    OR public.is_responsable_rh(public.current_employee_id())
);

DROP POLICY IF EXISTS site_work_schedules_delete ON public.site_work_schedules;
CREATE POLICY site_work_schedules_delete
ON public.site_work_schedules
FOR DELETE
TO authenticated
USING (
    public.is_admin()
    OR public.can_manage_site_schedule(site_id)
    OR public.is_responsable_rh(public.current_employee_id())
);


-- 7. RLS explicite sur public.employees (Mise à jour directe par RH pour sa structure)
DROP POLICY IF EXISTS employees_update_manager ON public.employees;
CREATE POLICY employees_update_manager
ON public.employees
FOR UPDATE
TO authenticated
USING (
    public.current_employee_is_active()
    AND
    (
        public.is_admin()
        OR
        (
            (public.is_manager() OR public.is_responsable_rh(public.current_employee_id()))
            AND employees.structure_id = public.current_structure_id()
        )
    )
)
WITH CHECK (
    structure_id = public.current_structure_id()
    AND (
        public.is_admin()
        OR NOT public.employee_is_manager(id)
    )
);


-- 8. Synchronisation proactive des sites pour les Responsables RH
CREATE OR REPLACE FUNCTION public.sync_responsable_rh_sites()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.employee_sites (employee_id, site_id, is_active, is_responsible)
    SELECT e.id, s.id, true, false
    FROM public.employees e
    JOIN public.sites s ON s.structure_id = e.structure_id
    WHERE public.is_responsable_rh(e.id)
      AND e.is_active = true
      AND s.is_active = true
    ON CONFLICT (employee_id, site_id) DO UPDATE SET is_active = true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_responsable_rh_sites() TO authenticated;



-- 9. Notification d'inscription aux Managers ET Responsables RH
CREATE OR REPLACE FUNCTION public.handle_new_employee()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_first_name VARCHAR(100);
    v_last_name VARCHAR(100);
    v_phone VARCHAR(30);
    v_structure_id UUID;
    v_employee_id UUID;
    v_default_position_id UUID;
BEGIN
    v_first_name := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'first_name'), '');
    v_last_name  := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'last_name'), '');
    v_phone      := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'phone'), '');

    BEGIN
        v_structure_id := NULLIF(NEW.raw_user_meta_data ->> 'structure_id', '')::UUID;
    EXCEPTION
        WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'Invalid structure_id';
    END;

    IF v_first_name IS NULL THEN
        RAISE EXCEPTION 'first_name is required';
    END IF;

    IF v_last_name IS NULL THEN
        RAISE EXCEPTION 'last_name is required';
    END IF;

    IF v_structure_id IS NULL THEN
        RAISE EXCEPTION 'structure_id is required';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.structures WHERE id = v_structure_id) THEN
        RAISE EXCEPTION 'The selected structure does not exist';
    END IF;

    SELECT id INTO v_default_position_id
    FROM public.positions
    WHERE name = 'Employé'
    LIMIT 1;

    IF v_default_position_id IS NULL THEN
        SELECT id INTO v_default_position_id FROM public.positions LIMIT 1;
    END IF;

    -- Création de l'employé avec statut 'pending' et is_active = TRUE
    INSERT INTO public.employees (
        auth_user_id,
        first_name,
        last_name,
        phone,
        structure_id,
        position_id,
        account_status,
        is_active
    )
    VALUES (
        NEW.id,
        v_first_name,
        v_last_name,
        v_phone,
        v_structure_id,
        v_default_position_id,
        'pending',
        TRUE
    )
    RETURNING id INTO v_employee_id;

    -- Rôle par défaut
    INSERT INTO public.employee_roles (
        employee_id,
        role
    )
    VALUES (
        v_employee_id,
        'employee'
    );

    -- NOTIFICATION : Alerte envoyée aux managers et Responsables RH de la structure (ou admins)
    INSERT INTO public.notifications (
        recipient_employee_id,
        type,
        title,
        message,
        entity_type,
        entity_id
    )
    SELECT
        e.id,
        'new_registration',
        'Nouvelle inscription à valider',
        v_first_name || ' ' || v_last_name || ' vient de s''inscrire au sein de votre structure et attend votre validation.',
        'employee',
        v_employee_id
    FROM public.employees e
    LEFT JOIN public.employee_roles er ON er.employee_id = e.id
    WHERE (
        ((er.role = 'manager' OR public.is_responsable_rh(e.id)) AND e.structure_id = v_structure_id)
        OR er.role = 'admin'
    )
    AND e.is_active = TRUE
    AND e.account_status = 'active';

    RETURN NEW;
END;
$$;
