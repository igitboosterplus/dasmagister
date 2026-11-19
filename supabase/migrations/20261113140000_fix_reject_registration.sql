-- ============================================================
-- MIGRATION : SÉCURISATION ET AMÉLIORATION DU REFUS D'INSCRIPTION
-- Date: 2026-11-13
-- ============================================================

-- 1. Permettre aux utilisateurs authentifiés d'insérer des notifications en fallback
DROP POLICY IF EXISTS notifications_insert_authenticated ON public.notifications;
CREATE POLICY notifications_insert_authenticated
ON public.notifications
FOR INSERT
TO authenticated
WITH CHECK (true);

-- 2. Fonction RPC de refus d'inscription sécurisée et tolérante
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
    IF public.is_admin() THEN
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

GRANT EXECUTE ON FUNCTION public.reject_registration(UUID, TEXT) TO authenticated;


-- 3. Mettre à jour approve_registration pour permettre également la re-validation d'un candidat refusé par erreur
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

    IF public.is_admin() THEN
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

GRANT EXECUTE ON FUNCTION public.approve_registration(UUID, UUID, UUID) TO authenticated;

