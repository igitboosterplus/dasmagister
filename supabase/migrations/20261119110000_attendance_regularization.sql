-- ============================================================
-- MIGRATION : SYSTÈME DE RÉGULARISATION DES POINTAGES
-- Date : 2026-11-19
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. ÉTENDRE LA TABLE ATTENDANCES
-- ------------------------------------------------------------
ALTER TABLE public.attendances
    ADD COLUMN IF NOT EXISTS is_regularized BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS regularized_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS regularized_by UUID REFERENCES public.employees(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS regularization_type TEXT,
    ADD COLUMN IF NOT EXISTS regularization_note TEXT;

CREATE INDEX IF NOT EXISTS idx_attendances_regularized
    ON public.attendances(is_regularized)
    WHERE is_regularized = TRUE;

-- ------------------------------------------------------------
-- 2. TABLE DES DEMANDES DE RÉGULARISATION
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_correction_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attendance_id UUID REFERENCES public.attendances(id) ON DELETE CASCADE,
    employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
    structure_id UUID NOT NULL REFERENCES public.structures(id) ON DELETE CASCADE,
    site_id UUID REFERENCES public.sites(id) ON DELETE RESTRICT,
    attendance_date DATE NOT NULL,
    correction_type TEXT NOT NULL CHECK (correction_type IN ('arrival', 'departure', 'both')),
    original_check_in TIMESTAMPTZ,
    original_check_out TIMESTAMPTZ,
    requested_check_in TIMESTAMPTZ,
    requested_check_out TIMESTAMPTZ,
    approved_check_in TIMESTAMPTZ,
    approved_check_out TIMESTAMPTZ,
    reason TEXT NOT NULL,
    rejection_reason TEXT,
    manager_note TEXT,
    supporting_document_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    reviewed_by UUID REFERENCES public.employees(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_corr_req_employee
    ON public.attendance_correction_requests(employee_id, attendance_date);

CREATE INDEX IF NOT EXISTS idx_corr_req_structure_status
    ON public.attendance_correction_requests(structure_id, status);

CREATE INDEX IF NOT EXISTS idx_corr_req_attendance
    ON public.attendance_correction_requests(attendance_id);

-- ------------------------------------------------------------
-- 3. TABLE D'HISTORIQUE IMMUABLE DES RÉGULARISATIONS
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_correction_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attendance_id UUID REFERENCES public.attendances(id) ON DELETE CASCADE,
    request_id UUID REFERENCES public.attendance_correction_requests(id) ON DELETE SET NULL,
    employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
    action_by UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
    action_type TEXT NOT NULL CHECK (action_type IN ('direct_regularization', 'request_approved', 'request_adjusted', 'request_rejected', 'request_cancelled')),
    previous_check_in TIMESTAMPTZ,
    previous_check_out TIMESTAMPTZ,
    new_check_in TIMESTAMPTZ,
    new_check_out TIMESTAMPTZ,
    reason TEXT NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_corr_logs_attendance
    ON public.attendance_correction_logs(attendance_id);

CREATE INDEX IF NOT EXISTS idx_corr_logs_employee
    ON public.attendance_correction_logs(employee_id);

CREATE INDEX IF NOT EXISTS idx_corr_logs_request
    ON public.attendance_correction_logs(request_id);

CREATE INDEX IF NOT EXISTS idx_corr_logs_created_at
    ON public.attendance_correction_logs(created_at DESC);

-- ------------------------------------------------------------
-- 4. RLS SUR LES TABLES DE RÉGULARISATION
-- ------------------------------------------------------------
ALTER TABLE public.attendance_correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_correction_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS attendance_correction_requests_select ON public.attendance_correction_requests;
CREATE POLICY attendance_correction_requests_select
ON public.attendance_correction_requests
FOR SELECT
TO authenticated
USING (
    public.current_employee_is_active()
    AND (
        public.is_admin()
        OR employee_id = public.current_employee_id()
        OR (
            public.is_manager()
            AND structure_id = public.current_structure_id()
            AND (
                NOT public.is_responsable_rh(public.current_employee_id())
                OR NOT public.employee_is_manager(employee_id)
            )
        )
    )
);

DROP POLICY IF EXISTS attendance_correction_requests_insert ON public.attendance_correction_requests;
CREATE POLICY attendance_correction_requests_insert
ON public.attendance_correction_requests
FOR INSERT
TO authenticated
WITH CHECK (
    employee_id = public.current_employee_id()
    AND structure_id = public.current_structure_id()
);

-- Pas de politique UPDATE/DELETE directes pour les utilisateurs authentifiés.
-- Toutes les mutations passent par des fonctions RPC SECURITY DEFINER pour garantir
-- l'intégrité transactionnelle, le verrouillage pessimiste et la traçabilité immuable.

DROP POLICY IF EXISTS attendance_correction_logs_select ON public.attendance_correction_logs;
CREATE POLICY attendance_correction_logs_select
ON public.attendance_correction_logs
FOR SELECT
TO authenticated
USING (
    public.current_employee_is_active()
    AND (
        public.is_admin()
        OR employee_id = public.current_employee_id()
        OR (
            public.is_manager()
            AND public.employee_belongs_to_current_structure(employee_id)
            AND (
                NOT public.is_responsable_rh(public.current_employee_id())
                OR NOT public.employee_is_manager(employee_id)
            )
        )
    )
);

-- Les logs sont strictement immuables : aucun INSERT, UPDATE ou DELETE direct par le rôle client.

-- ------------------------------------------------------------
-- 5. RPC : SOUMETTRE UNE DEMANDE DE RÉGULARISATION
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
RETURNS public.attendance_correction_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id UUID;
    v_employee public.employees%ROWTYPE;
    v_attendance public.attendances%ROWTYPE;
    v_site_id UUID;
    v_attendance_id UUID;
    v_orig_check_in TIMESTAMPTZ;
    v_orig_check_out TIMESTAMPTZ;
    v_req public.attendance_correction_requests%ROWTYPE;
    v_today DATE;
BEGIN
    v_caller_id := public.current_employee_id();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Profil employé introuvable';
    END IF;

    SELECT * INTO v_employee
    FROM public.employees
    WHERE id = v_caller_id;

    IF NOT FOUND OR v_employee.is_active IS NOT TRUE OR v_employee.account_status::text <> 'active' THEN
        RAISE EXCEPTION 'EMPLOYEE_INACTIVE: Compte inactif ou invalide';
    END IF;

    IF v_employee.structure_id IS NULL THEN
        RAISE EXCEPTION 'NO_STRUCTURE: Aucune structure associée';
    END IF;

    -- Validations de base
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION 'REASON_REQUIRED: Un motif détaillé d''au moins 5 caractères est obligatoire';
    END IF;

    IF p_correction_type NOT IN ('arrival', 'departure', 'both') THEN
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

    v_today := (NOW() AT TIME ZONE 'Africa/Douala')::DATE;
    IF p_attendance_date > v_today THEN
        RAISE EXCEPTION 'FUTURE_DATE_NOT_ALLOWED: Impossible de régulariser une date future';
    END IF;

    -- Vérifier qu'une demande en attente n'existe pas déjà pour cette date
    IF EXISTS (
        SELECT 1
        FROM public.attendance_correction_requests
        WHERE employee_id = v_caller_id
          AND attendance_date = p_attendance_date
          AND status = 'pending'
    ) THEN
        RAISE EXCEPTION 'PENDING_REQUEST_EXISTS: Une demande pour cette date est déjà en attente de traitement';
    END IF;

    -- Récupérer la présence existante si elle existe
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
        v_attendance_id := NULL;
        v_orig_check_in := NULL;
        v_orig_check_out := NULL;
        v_site_id := p_site_id;

        -- Déterminer le site principal si non fourni
        IF v_site_id IS NULL THEN
            SELECT site_id INTO v_site_id
            FROM public.employee_sites
            WHERE employee_id = v_caller_id AND is_active = true
            ORDER BY is_primary DESC, created_at ASC
            LIMIT 1;
        END IF;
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
        p_requested_check_in,
        p_requested_check_out,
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
        v_employee.first_name || ' ' || v_employee.last_name || ' a soumis une demande de régularisation pour le ' || to_char(p_attendance_date, 'DD/MM/YYYY') || '.',
        'attendance_correction_request',
        v_req.id
    FROM public.employees e
    JOIN public.employee_roles er ON er.employee_id = e.id
    WHERE e.structure_id = v_employee.structure_id
      AND e.is_active = true
      AND e.account_status = 'active'
      AND er.role = 'manager'::public.employee_role
      AND e.id <> v_caller_id;

    RETURN v_req;
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_attendance_correction_request TO authenticated;

-- ------------------------------------------------------------
-- 6. RPC : ANNULER UNE DEMANDE DE RÉGULARISATION
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_attendance_correction_request(
    p_request_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_id UUID;
    v_req public.attendance_correction_requests%ROWTYPE;
BEGIN
    v_caller_id := public.current_employee_id();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;

    SELECT * INTO v_req
    FROM public.attendance_correction_requests
    WHERE id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'REQUEST_NOT_FOUND: Demande introuvable';
    END IF;

    IF v_req.employee_id <> v_caller_id AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'FORBIDDEN: Vous ne pouvez annuler que vos propres demandes';
    END IF;

    IF v_req.status <> 'pending' THEN
        RAISE EXCEPTION 'REQUEST_NOT_PENDING: Seule une demande en attente peut être annulée';
    END IF;

    UPDATE public.attendance_correction_requests
    SET status = 'cancelled',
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
        reason,
        metadata
    )
    VALUES (
        v_req.attendance_id,
        v_req.id,
        v_req.employee_id,
        v_caller_id,
        'request_cancelled',
        v_req.original_check_in,
        v_req.original_check_out,
        NULL,
        NULL,
        'Demande annulée par l''employé',
        jsonb_build_object('cancelled_at', NOW())
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.cancel_attendance_correction_request TO authenticated;

-- ------------------------------------------------------------
-- 7. RPC : TRAITER UNE DEMANDE (APPROUVER, REFUSER, AJUSTER)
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
BEGIN
    v_caller_id := public.current_employee_id();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;

    IF p_decision NOT IN ('approve', 'reject', 'adjust') THEN
        RAISE EXCEPTION 'INVALID_DECISION: Décision invalide';
    END IF;

    -- Verrouillage pessimiste de la demande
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

    -- Interdiction formelle d'auto-approbation
    IF v_caller_id = v_req.employee_id THEN
        RAISE EXCEPTION 'CANNOT_REVIEW_OWN_REQUEST: Un manager ne peut pas approuver ses propres demandes';
    END IF;

    -- Vérification des privilèges
    IF NOT public.is_admin() THEN
        IF NOT (public.is_manager() AND public.current_structure_id() = v_target_emp.structure_id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Vous n''avez pas les droits de gestion sur cet employé';
        END IF;

        -- Règle d'isolation RH : un RH ne peut pas régulariser un manager
        IF public.is_responsable_rh(v_caller_id) AND public.employee_is_manager(v_target_emp.id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Un Responsable RH ne peut pas régulariser un manager';
        END IF;
    END IF;

    -- Traitement selon la décision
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
        v_final_check_in := v_req.requested_check_in;
        v_final_check_out := v_req.requested_check_out;
        v_action_type := 'request_approved';
        v_note := COALESCE(trim(p_reason), v_req.reason);

        -- Mise à jour ou création de l'enregistrement de présence
        IF v_req.attendance_id IS NOT NULL THEN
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

            v_attendance_id := v_req.attendance_id;

            -- Résolution automatique de l'anomalie de départ manquant si régularisé
            IF v_final_check_out IS NOT NULL THEN
                UPDATE public.attendance_anomalies
                SET resolved_at = NOW(),
                    resolved_by = v_caller_id,
                    resolution_note = 'Régularisé suite à l''approbation de la demande'
                WHERE attendance_id = v_attendance_id
                  AND type = 'missing_checkout'
                  AND resolved_at IS NULL;
            END IF;
        ELSE
            -- Création d'une nouvelle présence pour une journée sans pointage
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
            'Demande de régularisation approuvée',
            'Votre demande de régularisation du ' || to_char(v_req.attendance_date, 'DD/MM/YYYY') || ' a été validée avec succès.',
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

            IF v_final_check_out IS NOT NULL THEN
                UPDATE public.attendance_anomalies
                SET resolved_at = NOW(),
                    resolved_by = v_caller_id,
                    resolution_note = 'Régularisé avec ajustement horaire'
                WHERE attendance_id = v_attendance_id
                  AND type = 'missing_checkout'
                  AND resolved_at IS NULL;
            END IF;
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
            manager_note = v_note,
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
            reason,
            metadata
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
            v_note,
            jsonb_build_object(
                'requested_check_in', v_req.requested_check_in,
                'requested_check_out', v_req.requested_check_out,
                'adjusted_check_in', v_final_check_in,
                'adjusted_check_out', v_final_check_out
            )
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
            'attendance_correction_adjusted',
            'Demande de régularisation ajustée',
            'Votre demande de régularisation du ' || to_char(v_req.attendance_date, 'DD/MM/YYYY') || ' a été ajustée et validée par votre responsable. Explication : ' || v_note,
            'attendance_correction_request',
            v_req.id
        );
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.review_attendance_correction_request TO authenticated;

-- ------------------------------------------------------------
-- 8. RPC : RÉGULARISATION DIRECTE PAR LE MANAGER
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.direct_manager_regularize_attendance(
    p_employee_id UUID,
    p_attendance_date DATE,
    p_site_id UUID,
    p_check_in TIMESTAMPTZ DEFAULT NULL,
    p_check_out TIMESTAMPTZ DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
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
BEGIN
    v_caller_id := public.current_employee_id();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;

    -- Vérification motif obligatoire
    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION 'REASON_REQUIRED: Un motif obligatoire d''au moins 5 caractères est requis';
    END IF;

    -- Vérification des heures fournies
    IF p_check_in IS NULL AND p_check_out IS NULL THEN
        RAISE EXCEPTION 'HOURS_REQUIRED: Vous devez spécifier au moins une heure d''arrivée ou de sortie';
    END IF;

    IF p_check_in IS NOT NULL AND p_check_out IS NOT NULL AND p_check_out < p_check_in THEN
        RAISE EXCEPTION 'INVALID_TIME_RANGE: L''heure de sortie doit être postérieure à l''heure d''arrivée';
    END IF;

    -- Pas de date future
    IF p_attendance_date > (NOW() AT TIME ZONE 'Africa/Douala')::DATE THEN
        RAISE EXCEPTION 'FUTURE_DATE_NOT_ALLOWED: Impossible de régulariser une date future';
    END IF;

    -- Interdiction d'auto-régularisation
    IF v_caller_id = p_employee_id THEN
        RAISE EXCEPTION 'CANNOT_REGULARIZE_SELF: Un manager ne peut pas régulariser ses propres pointages';
    END IF;

    SELECT * INTO v_target_emp
    FROM public.employees
    WHERE id = p_employee_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND: Employé introuvable';
    END IF;

    -- Permissions
    IF NOT public.is_admin() THEN
        IF NOT (public.is_manager() AND public.current_structure_id() = v_target_emp.structure_id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Vous ne pouvez régulariser que les employés de votre structure';
        END IF;

        IF public.is_responsable_rh(v_caller_id) AND public.employee_is_manager(p_employee_id) THEN
            RAISE EXCEPTION 'FORBIDDEN: Un Responsable RH ne peut pas régulariser un manager';
        END IF;
    END IF;

    -- Déterminer le site si nécessaire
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
        v_final_out := COALESCE(p_check_out, v_attendance.check_out);

        IF v_final_in IS NOT NULL AND v_final_out IS NOT NULL AND v_final_out < v_final_in THEN
            RAISE EXCEPTION 'INVALID_TIME_RANGE: La sortie doit être postérieure à l''arrivée existante';
        END IF;

        UPDATE public.attendances
        SET check_in = v_final_in,
            check_out = v_final_out,
            site_id = COALESCE(v_site_id, site_id),
            is_regularized = true,
            regularized_at = NOW(),
            regularized_by = v_caller_id,
            regularization_type = 'direct_manager',
            regularization_note = trim(p_reason),
            validation_status = 'valid',
            attendance_status = CASE WHEN v_final_out IS NOT NULL THEN 'completed' ELSE 'present' END,
            updated_at = NOW()
        WHERE id = v_attendance_id;

        -- Résolution de l'anomalie de sortie manquante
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
        v_prev_in := NULL;
        v_prev_out := NULL;
        v_final_in := p_check_in;
        v_final_out := p_check_out;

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
            p_employee_id,
            v_site_id,
            p_attendance_date,
            v_final_in,
            v_final_out,
            CASE WHEN v_final_out IS NOT NULL THEN 'completed' ELSE 'present' END,
            'valid',
            'manager',
            true,
            NOW(),
            v_caller_id,
            'direct_manager',
            trim(p_reason),
            'manager',
            'manager',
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
        'direct_regularization',
        v_prev_in,
        v_prev_out,
        v_final_in,
        v_final_out,
        trim(p_reason),
        jsonb_build_object(
            'regularized_by', v_caller_id,
            'regularized_at', NOW()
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
        'Pointage régularisé par votre responsable',
        'Vos heures de présence du ' || to_char(p_attendance_date, 'DD/MM/YYYY') || ' ont été régularisées par votre responsable. Motif : ' || trim(p_reason),
        'attendance',
        v_attendance_id
    );

    RETURN v_attendance_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.direct_manager_regularize_attendance TO authenticated;

-- ------------------------------------------------------------
-- 9. MISE À JOUR ET SÉCURISATION DE APPROVE_ATTENDANCE ET REJECT_ATTENDANCE
-- ------------------------------------------------------------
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

    IF NOT public.is_admin()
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

GRANT EXECUTE ON FUNCTION public.approve_attendance(UUID) TO authenticated;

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

    IF NOT public.is_admin()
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

GRANT EXECUTE ON FUNCTION public.reject_attendance(UUID, TEXT) TO authenticated;

COMMIT;

