-- ============================================================
-- MIGRATION : STATUT PRÉSENCE & GESTION RETARD MAGISTÈRE (SHIFTS & HORAIRE SITE)
-- Date : 2026-11-23
-- Description :
--   Pour déterminer si un employé est en retard :
--   1. Prendre en compte en priorité son shift horaire attribué (magistere_work_schedules).
--   2. Dans le cas où ce n'est pas défini, prendre en compte les horaires du site (site_work_schedules).
--   3. Prise en compte rigoureuse des plages de jour et des shifts de nuit cross-midnight.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. FONCTION HELPER : OBTENIR L'HORAIRE APPLICABLE À UN EMPLOYÉ
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_employee_work_schedule(
    p_employee_id UUID,
    p_site_id UUID,
    p_date DATE
)
RETURNS TABLE (
    work_start TIME,
    work_end TIME,
    grace_period_minutes INTEGER,
    schedule_name TEXT,
    schedule_source TEXT,
    is_working_day BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_employee public.employees%ROWTYPE;
    v_mag_sched public.magistere_work_schedules%ROWTYPE;
    v_site_sched public.site_work_schedules%ROWTYPE;
    v_day_of_week INTEGER;
BEGIN
    SELECT * INTO v_employee
    FROM public.employees
    WHERE id = p_employee_id;

    -- Priorité 1 : Shift horaire attribué à l'employé (Magistère)
    IF v_employee.work_schedule_id IS NOT NULL THEN
        SELECT * INTO v_mag_sched
        FROM public.magistere_work_schedules
        WHERE id = v_employee.work_schedule_id
          AND is_active = true;

        IF FOUND THEN
            RETURN QUERY SELECT
                v_mag_sched.work_start,
                v_mag_sched.work_end,
                v_mag_sched.grace_period_minutes,
                v_mag_sched.name::TEXT,
                'assigned_shift'::TEXT,
                true;
            RETURN;
        END IF;
    END IF;

    -- Priorité 2 : Si non défini, horaire du site
    IF p_site_id IS NOT NULL AND p_date IS NOT NULL THEN
        v_day_of_week := EXTRACT(DOW FROM p_date)::INTEGER;

        SELECT * INTO v_site_sched
        FROM public.site_work_schedules
        WHERE site_id = p_site_id
          AND day_of_week = v_day_of_week
        LIMIT 1;

        IF FOUND THEN
            RETURN QUERY SELECT
                v_site_sched.work_start,
                v_site_sched.work_end,
                COALESCE(v_site_sched.grace_period_minutes, 0),
                ('Horaire site (' || COALESCE(to_char(v_site_sched.work_start, 'HH24:MI'), '') || ' - ' || COALESCE(to_char(v_site_sched.work_end, 'HH24:MI'), '') || ')')::TEXT,
                'site_schedule'::TEXT,
                COALESCE(v_site_sched.is_working_day, true);
            RETURN;
        END IF;
    END IF;

    -- Si aucun horaire trouvé
    RETURN QUERY SELECT
        NULL::TIME,
        NULL::TIME,
        0::INTEGER,
        'Aucun horaire'::TEXT,
        'none'::TEXT,
        true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_employee_work_schedule(UUID, UUID, DATE) TO authenticated;

-- ------------------------------------------------------------
-- 2. FONCTION HELPER : CALCULER LE RETARD D'UN POINTAGE
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calculate_attendance_lateness(
    p_employee_id UUID,
    p_site_id UUID,
    p_check_in TIMESTAMPTZ
)
RETURNS TABLE (
    is_late BOOLEAN,
    late_minutes INTEGER,
    scheduled_start TIME,
    scheduled_end TIME,
    schedule_name TEXT,
    schedule_source TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tz TEXT := 'Africa/Douala';
    v_site public.sites%ROWTYPE;
    v_date DATE;
    v_sched RECORD;
    v_local_time TIME;
    v_diff INTERVAL;
    v_late_mins INTEGER := 0;
    v_is_late BOOLEAN := false;
    v_start_with_grace TIME;
    v_shift_start_ts TIMESTAMPTZ;
    v_grace_ts TIMESTAMPTZ;
BEGIN
    IF p_check_in IS NULL THEN
        RETURN QUERY SELECT false, 0, NULL::TIME, NULL::TIME, 'Pas de pointage'::TEXT, 'none'::TEXT;
        RETURN;
    END IF;

    IF p_site_id IS NOT NULL THEN
        SELECT * INTO v_site FROM public.sites WHERE id = p_site_id;
        IF FOUND AND v_site.timezone IS NOT NULL THEN
            v_tz := v_site.timezone;
        END IF;
    END IF;

    v_date := (p_check_in AT TIME ZONE v_tz)::DATE;
    v_local_time := (p_check_in AT TIME ZONE v_tz)::TIME;

    SELECT * INTO v_sched
    FROM public.get_employee_work_schedule(p_employee_id, p_site_id, v_date);

    IF v_sched.work_start IS NULL THEN
        RETURN QUERY SELECT false, 0, NULL::TIME, NULL::TIME, 'Aucun horaire'::TEXT, 'none'::TEXT;
        RETURN;
    END IF;

    -- Calcul du retard
    IF v_sched.work_start <= v_sched.work_end THEN
        -- Shift de jour standard (ex: 06:00 - 14:00, 08:00 - 17:00, 14:00 - 22:00)
        v_start_with_grace := v_sched.work_start + make_interval(mins => COALESCE(v_sched.grace_period_minutes, 0));
        
        IF v_local_time > v_start_with_grace THEN
            v_diff := v_local_time - v_start_with_grace;
            v_late_mins := FLOOR(EXTRACT(EPOCH FROM v_diff) / 60)::INTEGER;
            v_is_late := true;
        END IF;
    ELSE
        -- Shift de nuit cross-midnight (ex: 22:00 - 06:00, grace 15 min)
        IF v_local_time < (v_sched.work_end + interval '4 hours')::TIME THEN
            -- Arrivée après minuit
            v_shift_start_ts := ((v_date - 1) + v_sched.work_start) AT TIME ZONE v_tz;
        ELSE
            -- Arrivée avant minuit
            v_shift_start_ts := (v_date + v_sched.work_start) AT TIME ZONE v_tz;
        END IF;

        v_grace_ts := v_shift_start_ts + make_interval(mins => COALESCE(v_sched.grace_period_minutes, 0));

        IF p_check_in > v_grace_ts THEN
            v_diff := p_check_in - v_grace_ts;
            v_late_mins := FLOOR(EXTRACT(EPOCH FROM v_diff) / 60)::INTEGER;
            v_is_late := true;
        END IF;
    END IF;

    RETURN QUERY SELECT
        v_is_late,
        v_late_mins,
        v_sched.work_start,
        v_sched.work_end,
        v_sched.schedule_name,
        v_sched.schedule_source;
END;
$$;

GRANT EXECUTE ON FUNCTION public.calculate_attendance_lateness(UUID, UUID, TIMESTAMPTZ) TO authenticated;

-- ------------------------------------------------------------
-- 3. MISE À JOUR DE CLOCK_IN POUR UTILISER LE SHIFT OU L'HORAIRE DU SITE
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.clock_in(
    p_site_id uuid,
    p_latitude double precision,
    p_longitude double precision,
    p_accuracy_m double precision,
    p_occurred_at timestamp with time zone,
    p_client_event_id uuid,
    p_device_recorded_at timestamp with time zone
)
RETURNS public.attendances
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_employee_id uuid;
    v_employee public.employees%ROWTYPE;
    v_site public.sites%ROWTYPE;
    v_assignment public.employee_sites%ROWTYPE;
    v_attendance public.attendances%ROWTYPE;
    v_existing_attendance public.attendances%ROWTYPE;
    v_distance_m double precision;
    v_attendance_date date;
    v_late_minutes integer := 0;
    v_validation_status text := 'valid';
    v_validation_method text := 'manual';
    v_check_in_method text := 'manual';
    v_validation_reason text;
    v_occurred_at timestamptz;
    v_server_now timestamptz := now();
    v_gps_problem text;
    v_gps_valid boolean := false;
    v_network_valid boolean := false;
    v_late_res RECORD;
    v_sched_start time;
    v_sched_end time;
BEGIN
    v_employee_id := public.current_employee_id();

    IF v_employee_id IS NULL THEN
        RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND';
    END IF;

    SELECT * INTO v_employee
    FROM public.employees
    WHERE id = v_employee_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPLOYEE_NOT_FOUND';
    END IF;

    IF v_employee.is_active IS NOT TRUE THEN
        RAISE EXCEPTION 'EMPLOYEE_INACTIVE';
    END IF;

    IF v_employee.account_status::text <> 'active' THEN
        RAISE EXCEPTION 'ACCOUNT_NOT_ACTIVE';
    END IF;

    IF v_employee.structure_id IS NULL THEN
        RAISE EXCEPTION 'EMPLOYEE_STRUCTURE_NOT_FOUND';
    END IF;

    SELECT * INTO v_site
    FROM public.sites
    WHERE id = p_site_id
      AND is_active = true;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'SITE_NOT_FOUND_OR_INACTIVE';
    END IF;

    IF v_site.structure_id <> v_employee.structure_id THEN
        RAISE EXCEPTION 'SITE_NOT_IN_EMPLOYEE_STRUCTURE';
    END IF;

    SELECT * INTO v_assignment
    FROM public.employee_sites
    WHERE employee_id = v_employee_id
      AND site_id = p_site_id
      AND is_active = true
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'EMPLOYEE_NOT_ASSIGNED_TO_SITE';
    END IF;

    v_occurred_at := COALESCE(p_occurred_at, v_server_now);

    v_attendance_date := (
        v_occurred_at AT TIME ZONE COALESCE(v_site.timezone, 'Africa/Douala')
    )::date;

    IF p_client_event_id IS NOT NULL THEN
        SELECT a.* INTO v_existing_attendance
        FROM public.attendances a
        INNER JOIN public.attendance_events ae ON ae.attendance_id = a.id
        WHERE ae.client_event_id = p_client_event_id
          AND ae.event_type = 'check_in'
          AND a.employee_id = v_employee_id
        LIMIT 1;

        IF FOUND THEN
            RETURN v_existing_attendance;
        END IF;
    END IF;

    -- Validation GPS
    IF p_latitude IS NOT NULL
       AND p_longitude IS NOT NULL
       AND p_accuracy_m IS NOT NULL
       AND v_site.latitude IS NOT NULL
       AND v_site.longitude IS NOT NULL THEN

        IF v_site.max_gps_accuracy_m IS NOT NULL
           AND p_accuracy_m > v_site.max_gps_accuracy_m THEN
            v_gps_problem := 'GPS_ACCURACY_TOO_LOW';
        ELSE
            v_distance_m :=
                6371000 * 2 * ASIN(
                    SQRT(
                        POWER(SIN(RADIANS(p_latitude - v_site.latitude) / 2), 2)
                        + COS(RADIANS(v_site.latitude))
                        * COS(RADIANS(p_latitude))
                        * POWER(SIN(RADIANS(p_longitude - v_site.longitude) / 2), 2)
                    )
                );

            IF v_site.location_radius_m IS NOT NULL
               AND v_distance_m > v_site.location_radius_m THEN
                v_gps_problem := 'GPS_OUTSIDE_SITE';
            ELSE
                v_gps_valid := true;
            END IF;
        END IF;
    ELSE
        v_gps_problem := 'GPS_UNAVAILABLE';
    END IF;

    IF v_gps_valid THEN
        v_validation_method := 'gps_auto';
        v_check_in_method := 'gps_auto';
        v_validation_reason := 'Pointage validé par GPS.';
    ELSE
        -- GPS en échec -> validation réseau IP
        IF v_site.wifi_required IS TRUE THEN
            v_network_valid := public.site_ip_matches_request(v_site.id);
        END IF;

        IF NOT v_network_valid THEN
            IF v_site.wifi_required IS TRUE
               AND NULLIF(trim(v_site.allowed_ip), '') IS NOT NULL THEN
                RAISE EXCEPTION 'NETWORK_IP_NOT_ALLOWED';
            END IF;

            CASE v_gps_problem
                WHEN 'GPS_ACCURACY_TOO_LOW' THEN
                    RAISE EXCEPTION 'GPS_ACCURACY_TOO_LOW';
                WHEN 'GPS_OUTSIDE_SITE' THEN
                    RAISE EXCEPTION 'GPS_OUTSIDE_SITE';
                ELSE
                    RAISE EXCEPTION 'GPS_REQUIRED';
            END CASE;
        END IF;

        v_validation_method := 'network_ip';
        v_check_in_method := 'network_ip';
        v_validation_reason :=
            'GPS indisponible ou non valide. Pointage validé par l''IP du réseau du site.';
        v_distance_m := NULL;
    END IF;

    SELECT * INTO v_existing_attendance
    FROM public.attendances
    WHERE employee_id = v_employee_id
      AND site_id = p_site_id
      AND attendance_date = v_attendance_date
      AND check_in IS NOT NULL
      AND check_out IS NULL
    ORDER BY check_in DESC
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'ALREADY_CLOCKED_IN';
    END IF;

    -- ========================================================
    -- DÉTERMINATION DE L'HORAIRE (SHIFT ATTRIBUÉ OU HORAIRE SITE)
    -- ========================================================
    SELECT * INTO v_late_res
    FROM public.calculate_attendance_lateness(v_employee_id, p_site_id, v_occurred_at);

    v_sched_start := v_late_res.scheduled_start;
    v_sched_end := v_late_res.scheduled_end;

    IF v_late_res.is_late THEN
        v_late_minutes := v_late_res.late_minutes;
        v_validation_status := 'late';
    ELSE
        v_late_minutes := 0;
        v_validation_status := 'valid';
    END IF;

    -- Insertion du pointage
    INSERT INTO public.attendances (
        employee_id, site_id, attendance_date,
        check_in, created_at,
        check_in_latitude, check_in_longitude, check_in_accuracy_m, check_in_distance_m,
        validation_method, validation_status,
        client_timestamp, synced_at,
        attendance_source, is_offline,
        client_event_id, device_recorded_at, server_received_at,
        validated_at, validation_reason, updated_at,
        scheduled_start, scheduled_end,
        late_minutes, attendance_status, check_in_method
    )
    VALUES (
        v_employee_id, p_site_id, v_attendance_date,
        v_occurred_at, v_server_now,
        p_latitude, p_longitude, p_accuracy_m, v_distance_m,
        v_validation_method, v_validation_status,
        p_occurred_at, v_server_now,
        'online'::attendance_source, false,
        p_client_event_id, p_device_recorded_at, v_server_now,
        v_server_now, v_validation_reason, v_server_now,
        v_sched_start, v_sched_end,
        v_late_minutes, 'present', v_check_in_method
    )
    RETURNING * INTO v_attendance;

    -- Événement physique immuable
    INSERT INTO public.attendance_events (
        attendance_id, employee_id, site_id,
        event_type, event_method, occurred_at,
        latitude, longitude, accuracy_m, distance_m,
        is_confirmed, confirmed_at,
        client_event_id, device_recorded_at,
        server_received_at, synced_at,
        metadata, created_at
    )
    VALUES (
        v_attendance.id, v_employee_id, p_site_id,
        'check_in', v_check_in_method, v_occurred_at,
        p_latitude, p_longitude, p_accuracy_m, v_distance_m,
        true, v_server_now,
        p_client_event_id, p_device_recorded_at,
        v_server_now, v_server_now,
        jsonb_build_object(
            'validation_method', v_validation_method,
            'validation_status', v_validation_status,
            'validation_reason', v_validation_reason,
            'late_minutes', v_late_minutes,
            'schedule_name', v_late_res.schedule_name,
            'schedule_source', v_late_res.schedule_source,
            'scheduled_start', v_sched_start,
            'scheduled_end', v_sched_end
        ),
        v_server_now
    );

    -- En cas de retard, notification et anomalie
    IF v_validation_status = 'late' THEN
        INSERT INTO public.attendance_anomalies (
            attendance_id, employee_id, site_id,
            type, severity, description, detected_at
        )
        VALUES (
            v_attendance.id, v_employee_id, p_site_id,
            'late'::public.anomaly_type, 'low'::public.anomaly_severity,
            'Retard de ' || v_late_minutes || ' min sur l''horaire ' || COALESCE(v_late_res.schedule_name, ''),
            v_server_now
        );
    END IF;

    RETURN v_attendance;
END;
$$;

GRANT EXECUTE ON FUNCTION public.clock_in(UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ, UUID, TIMESTAMPTZ) TO authenticated;

-- ------------------------------------------------------------
-- 4. MISE À JOUR DE LA RÉGULARISATION DIRECTE PAR LE MANAGER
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
    v_late_res RECORD;
    v_late_mins INTEGER := 0;
    v_val_status TEXT := 'valid';
    v_sched_start TIME;
    v_sched_end TIME;
BEGIN
    v_caller_id := public.current_employee_id();
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;

    IF p_reason IS NULL OR length(trim(p_reason)) < 5 THEN
        RAISE EXCEPTION 'REASON_REQUIRED: Un motif obligatoire d''au moins 5 caractères est requis';
    END IF;

    IF p_check_in IS NULL AND p_check_out IS NULL THEN
        RAISE EXCEPTION 'HOURS_REQUIRED: Vous devez spécifier au moins une heure d''arrivée ou de sortie';
    END IF;

    IF p_check_in IS NOT NULL AND p_check_out IS NOT NULL AND p_check_out < p_check_in THEN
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

    -- Recherche présence existante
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

        -- Recalcul du retard selon shift ou site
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
        'direct_regularization',
        v_prev_in,
        v_prev_out,
        v_final_in,
        v_final_out,
        trim(p_reason),
        jsonb_build_object(
            'regularized_by', v_caller_id,
            'regularized_at', NOW(),
            'late_minutes', v_late_mins,
            'validation_status', v_val_status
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
-- 5. RECALCUL AUTOMATIQUE DES POINTAGES EXISTANTS POUR MAGISTÈRE
-- ------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
    v_res RECORD;
    v_status TEXT;
BEGIN
    FOR r IN
        SELECT a.id, a.employee_id, a.site_id, a.check_in, a.validation_status
        FROM public.attendances a
        JOIN public.employees e ON e.id = a.employee_id
        JOIN public.structures s ON s.id = e.structure_id
        WHERE (s.code = 'MAGISTERE' OR s.name ILIKE '%magistere%')
          AND a.check_in IS NOT NULL
    LOOP
        SELECT * INTO v_res FROM public.calculate_attendance_lateness(r.employee_id, r.site_id, r.check_in);

        IF v_res.is_late THEN
            v_status := 'late';
        ELSIF r.validation_status = 'late' THEN
            v_status := 'valid';
        ELSE
            v_status := r.validation_status;
        END IF;

        UPDATE public.attendances
        SET late_minutes = v_res.late_minutes,
            scheduled_start = v_res.scheduled_start,
            scheduled_end = v_res.scheduled_end,
            validation_status = v_status,
            updated_at = NOW()
        WHERE id = r.id;
    END LOOP;
END $$;

COMMIT;

