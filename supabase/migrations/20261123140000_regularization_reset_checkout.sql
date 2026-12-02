-- ============================================================
-- MIGRATION : RÉGULARISATION & RÉINITIALISATION DE DÉPART (REMISE À NULL)
-- Date : 2026-11-23
-- Description :
--   Permet à un manager ou à un employé de régulariser un départ
--   pointé prématurément ou par erreur en réinitialisant le champ
--   check_out à NULL dans la table attendances, afin de permettre
--   à l'employé de repointer son départ ultérieurement.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. ÉTENDRE LA CONTRAINTE DE CORRECTION_TYPE DANS ATTENDANCE_CORRECTION_REQUESTS
-- ------------------------------------------------------------
ALTER TABLE public.attendance_correction_requests
    DROP CONSTRAINT IF EXISTS attendance_correction_requests_correction_type_check;

ALTER TABLE public.attendance_correction_requests
    ADD CONSTRAINT attendance_correction_requests_correction_type_check
    CHECK (correction_type IN ('arrival', 'departure', 'both', 'reset_checkout'));

-- ------------------------------------------------------------
-- 2. MISE À JOUR DE LA SOUMISSION D'UNE DEMANDE DE CORRECTION
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_attendance_correction_request(
    p_attendance_date DATE,
    p_correction_type TEXT,
    p_requested_check_in TIMESTAMPTZ DEFAULT NULL,
    p_requested_check_out TIMESTAMPTZ DEFAULT NULL,
    p_reason TEXT DEFAULT NULL,
    p_site_id UUID DEFAULT NULL,
    p_supporting_document_url TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id UUID;
    v_employee public.employees%ROWTYPE;
    v_attendance public.attendances%ROWTYPE;
    v_attendance_id UUID;
    v_orig_check_in TIMESTAMPTZ;
    v_orig_check_out TIMESTAMPTZ;
    v_site_id UUID;
    v_req public.attendance_correction_requests%ROWTYPE;
BEGIN
    v_caller_id := public.current_employee_id();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Vous devez être authentifié en tant qu''employé';
    END IF;

    SELECT * INTO v_employee
    FROM public.employees
    WHERE id = v_caller_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND: Employé introuvable';
    END IF;

    IF v_employee.is_active IS NOT TRUE OR v_employee.account_status::TEXT <> 'active' THEN
        RAISE EXCEPTION 'ACCOUNT_INACTIVE: Votre compte employé n''est pas actif';
    END IF;

    IF p_attendance_date > (NOW() AT TIME ZONE 'Africa/Douala')::DATE THEN
        RAISE EXCEPTION 'FUTURE_DATE_NOT_ALLOWED: Impossible de demander une régularisation pour une date future';
    END IF;

    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION 'REASON_REQUIRED: Un motif détaillé d''au moins 5 caractères est obligatoire';
    END IF;

    IF p_correction_type NOT IN ('arrival', 'departure', 'both', 'reset_checkout') THEN
        RAISE EXCEPTION 'INVALID_CORRECTION_TYPE: Type de correction invalide';
    END IF;

    IF p_correction_type IN ('arrival', 'both') AND p_requested_check_in IS NULL THEN
        RAISE EXCEPTION 'CHECK_IN_REQUIRED: L''heure d''arrivée souhaitée est obligatoire';
    END IF;

    IF p_correction_type IN ('departure', 'both') AND p_requested_check_out IS NULL THEN
        RAISE EXCEPTION 'CHECK_OUT_REQUIRED: L''heure de sortie souhaitée est obligatoire';
    END IF;

    IF p_requested_check_in IS NOT NULL AND p_requested_check_out IS NOT NULL AND p_requested_check_out < p_requested_check_in THEN
        RAISE EXCEPTION 'INVALID_TIME_RANGE: L''heure de sortie doit être postérieure à l''heure d''arrivée';
    END IF;

    -- Vérifier s'il n'y a pas déjà une demande en cours pour cette date
    IF EXISTS (
        SELECT 1
        FROM public.attendance_correction_requests
        WHERE employee_id = v_caller_id
          AND attendance_date = p_attendance_date
          AND status = 'pending'
    ) THEN
        RAISE EXCEPTION 'PENDING_REQUEST_EXISTS: Une demande pour cette date est déjà en attente de traitement';
    END IF;

    -- Récupérer la présence existante
    SELECT * INTO v_attendance
    FROM public.attendances
    WHERE employee_id = v_caller_id
      AND attendance_date = p_attendance_date
    ORDER BY created_at DESC
    LIMIT 1;

    IF FOUND THEN
        v_attendance_id := v_attendance.id;
        v_orig_check_in := v_attendance.check_in;
        v_orig_check_out := v_attendance.check_out;
        v_site_id := COALESCE(p_site_id, v_attendance.site_id);
    ELSE
        IF p_correction_type = 'reset_checkout' THEN
            RAISE EXCEPTION 'NO_CHECK_IN_FOUND: Impossible de réinitialiser le départ pour une journée sans pointage d''arrivée enregistré';
        END IF;

        v_attendance_id := NULL;
        v_orig_check_in := NULL;
        v_orig_check_out := NULL;
        v_site_id := p_site_id;

        IF v_site_id IS NULL THEN
            SELECT site_id INTO v_site_id
            FROM public.employee_sites
            WHERE employee_id = v_caller_id AND is_active = true
            ORDER BY is_primary DESC, created_at ASC
            LIMIT 1;
        END IF;
    END IF;

    -- Si demande de réinitialisation de départ, vérifier qu'un départ ou une arrivée existe
    IF p_correction_type = 'reset_checkout' AND v_orig_check_in IS NULL THEN
        RAISE EXCEPTION 'NO_ACTIVE_ATTENDANCE: Aucun pointage d''arrivée n''est associé à cette journée';
    END IF;

    -- Création de la demande
    INSERT INTO public.attendance_correction_requests (
        attendance_id,
        employee_id,
        structure_id,
        site_id,
        attendance_date,
        correction_type,
        original_check_in,
        original_check_out,
        requested_check_in,
        requested_check_out,
        reason,
        supporting_document_url,
        status,
        created_at,
        updated_at
    )
    VALUES (
        v_attendance_id,
        v_caller_id,
        v_employee.structure_id,
        v_site_id,
        p_attendance_date,
        p_correction_type,
        v_orig_check_in,
        v_orig_check_out,
        CASE WHEN p_correction_type = 'reset_checkout' THEN NULL ELSE p_requested_check_in END,
        CASE WHEN p_correction_type = 'reset_checkout' THEN NULL ELSE p_requested_check_out END,
        trim(p_reason),
        p_supporting_document_url,
        'pending',
        NOW(),
        NOW()
    )
    RETURNING * INTO v_req;

    -- Notification des managers habilités de la structure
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
        'attendance_correction_request',
        'Demande de régularisation',
        CASE
            WHEN p_correction_type = 'reset_checkout' THEN
                v_employee.first_name || ' ' || v_employee.last_name || ' demande la réinitialisation de son heure de départ du ' || to_char(p_attendance_date, 'DD/MM/YYYY') || '.'
            ELSE
                v_employee.first_name || ' ' || v_employee.last_name || ' a soumis une demande de régularisation pour le ' || to_char(p_attendance_date, 'DD/MM/YYYY') || '.'
        END,
        'attendance_correction_request',
        v_req.id
    FROM public.employees e
    JOIN public.employee_roles er ON er.employee_id = e.id
    WHERE e.structure_id = v_employee.structure_id
      AND er.role IN ('manager', 'responsable_rh', 'rh_manager', 'directeur', 'admin')
      AND e.id <> v_caller_id
      AND e.is_active = true;

    RETURN v_req.id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_attendance_correction_request TO authenticated;

-- ------------------------------------------------------------
-- 3. MISE À JOUR DE LA VALIDATION D'UNE DEMANDE (REVIEW)
-- ------------------------------------------------------------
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

    IF NOT public.is_admin() THEN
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

GRANT EXECUTE ON FUNCTION public.review_attendance_correction_request TO authenticated;

-- ------------------------------------------------------------
-- 4. MISE À JOUR DE LA RÉGULARISATION DIRECTE PAR LE MANAGER
--    AVEC SUPPORT DE p_reset_check_out = TRUE
-- ------------------------------------------------------------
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

    IF NOT public.is_admin() THEN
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

GRANT EXECUTE ON FUNCTION public.direct_manager_regularize_attendance(UUID, DATE, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, BOOLEAN) TO authenticated;

COMMIT;

