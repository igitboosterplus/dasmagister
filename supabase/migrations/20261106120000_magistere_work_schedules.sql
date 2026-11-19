-- ============================================================
-- MIGRATION : 3 TYPES D'HORAIRES & ATTRIBUTION POUR MAGISTÈRE
-- ============================================================

-- 1. Table des types / plages horaires de Magistère
CREATE TABLE IF NOT EXISTS public.magistere_work_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structure_id UUID NOT NULL REFERENCES public.structures(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    code VARCHAR(50),
    work_start TIME NOT NULL,
    work_end TIME NOT NULL,
    grace_period_minutes INTEGER NOT NULL DEFAULT 15,
    color VARCHAR(30) DEFAULT 'blue',
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index pour la structure
CREATE INDEX IF NOT EXISTS idx_magistere_schedules_structure 
    ON public.magistere_work_schedules(structure_id);

-- 2. Ajout de la colonne work_schedule_id sur la table employees
ALTER TABLE public.employees
    ADD COLUMN IF NOT EXISTS work_schedule_id UUID 
    REFERENCES public.magistere_work_schedules(id) 
    ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_employees_work_schedule 
    ON public.employees(work_schedule_id);

-- 3. Sécurité RLS sur magistere_work_schedules
ALTER TABLE public.magistere_work_schedules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS magistere_schedules_select ON public.magistere_work_schedules;
CREATE POLICY magistere_schedules_select
ON public.magistere_work_schedules
FOR SELECT
TO authenticated
USING (true);

DROP POLICY IF EXISTS magistere_schedules_modify ON public.magistere_work_schedules;
CREATE POLICY magistere_schedules_modify
ON public.magistere_work_schedules
FOR ALL
TO authenticated
USING (
    public.is_admin()
    OR public.is_manager()
    OR public.is_responsable_rh(public.current_employee_id())
)
WITH CHECK (
    public.is_admin()
    OR public.is_manager()
    OR public.is_responsable_rh(public.current_employee_id())
);

-- 4. Initialisation des 3 types d'horaires par défaut pour la structure Magistère
INSERT INTO public.magistere_work_schedules (
    structure_id,
    name,
    code,
    work_start,
    work_end,
    grace_period_minutes,
    color,
    description
)
SELECT
    s.id,
    v.name,
    v.code,
    v.work_start::time,
    v.work_end::time,
    v.grace,
    v.color,
    v.schedule_description
FROM public.structures s
CROSS JOIN (
    VALUES
        ('Shift Matin', 'MATIN', '06:00', '14:00', 15, 'blue', 'Plage horaire matinale standard'),
        ('Shift Soir', 'SOIR', '14:00', '22:00', 15, 'amber', 'Plage horaire de soirée / après-midi'),
        ('Shift Nuit', 'NUIT', '22:00', '06:00', 15, 'purple', 'Plage horaire nocturne et surveillance')
) AS v(name, code, work_start, work_end, grace, color, schedule_description)
WHERE
    s.code = 'MAGISTERE'
    OR s.name ILIKE '%magistere%';

-- 5. RPC : Attribution / Changement de la plage horaire d'un employé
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
    IF NOT public.is_admin()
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

GRANT EXECUTE ON FUNCTION public.assign_employee_schedule(UUID, UUID) TO authenticated;

-- 6. RPC record_clock_in : Intégration de la plage horaire assignée pour calcul des retards
CREATE OR REPLACE FUNCTION public.record_clock_in(
    p_site_id uuid,
    p_latitude double precision DEFAULT NULL::double precision,
    p_longitude double precision DEFAULT NULL::double precision,
    p_accuracy_m double precision DEFAULT NULL::double precision,
    p_client_event_id text DEFAULT NULL::text,
    p_occurred_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
    p_device_recorded_at timestamp with time zone DEFAULT NULL::timestamp with time zone
)
RETURNS jsonb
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
    v_day_of_week integer;
    v_late_minutes integer := 0;
    v_validation_status text := 'valid';
    v_validation_method text := 'manual';
    v_check_in_method text := 'manual';
    v_validation_reason text;
    v_occurred_at timestamptz;
    v_server_now timestamptz := now();
    v_local_time time;
    v_start_with_grace time;
    v_diff interval;
    v_gps_problem text;
    v_gps_valid boolean := false;
    v_network_valid boolean := false;
    v_is_rh boolean := false;
    v_sched_start time;
    v_sched_end time;
    v_grace_minutes integer := 0;
    v_is_working_day boolean := true;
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

    v_is_rh := public.is_responsable_rh(v_employee_id);

    IF NOT v_is_rh THEN
        SELECT * INTO v_assignment
        FROM public.employee_sites
        WHERE employee_id = v_employee_id
          AND site_id = p_site_id
          AND is_active = true
        LIMIT 1;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'SITE_ASSIGNMENT_NOT_FOUND';
        END IF;
    END IF;

    v_occurred_at := COALESCE(p_occurred_at, v_server_now);

    IF v_occurred_at > (v_server_now + interval '5 minutes') THEN
        v_occurred_at := v_server_now;
    END IF;

    IF v_occurred_at < (v_server_now - interval '7 days') THEN
        RAISE EXCEPTION 'ATTENDANCE_EVENT_TOO_OLD';
    END IF;

    v_attendance_date := (
        v_occurred_at AT TIME ZONE COALESCE(v_site.timezone, 'Africa/Douala')
    )::date;

    SELECT * INTO v_existing_attendance
    FROM public.attendances
    WHERE employee_id = v_employee_id
      AND attendance_date = v_attendance_date
    LIMIT 1;

    IF FOUND AND v_existing_attendance.check_in IS NOT NULL THEN
        RAISE EXCEPTION 'ALREADY_CHECKED_IN';
    END IF;

    -- Validation GPS / Réseau
    IF p_latitude IS NOT NULL AND p_longitude IS NOT NULL AND v_site.latitude IS NOT NULL AND v_site.longitude IS NOT NULL THEN
        v_distance_m := public.calculate_distance_meters(
            p_latitude, p_longitude,
            v_site.latitude, v_site.longitude
        );

        IF v_distance_m <= v_site.radius_meters THEN
            IF p_accuracy_m IS NULL OR p_accuracy_m <= COALESCE(v_site.max_gps_accuracy_m, 100) THEN
                v_gps_valid := true;
            ELSE
                v_gps_problem := 'GPS_ACCURACY_TOO_LOW';
            END IF;
        ELSE
            v_gps_problem := 'OUT_OF_SITE_RADIUS';
        END IF;
    ELSE
        IF v_site.gps_required THEN
            v_gps_problem := 'GPS_REQUIRED_BUT_MISSING';
        END IF;
    END IF;

    IF v_site.gps_required AND NOT v_gps_valid THEN
        v_validation_status := 'flagged';
        v_validation_method := 'gps_flagged';
        v_validation_reason := COALESCE(v_gps_problem, 'GPS_VALIDATION_FAILED');
    ELSIF v_gps_valid THEN
        v_validation_status := 'valid';
        v_validation_method := 'gps';
        v_check_in_method := 'gps';
    ELSE
        v_validation_status := 'valid';
        v_validation_method := 'manual';
        v_check_in_method := 'manual';
    END IF;

    -- DÉTERMINATION DE LA PLAGE HORAIRE ET CALCUL DU RETARD
    v_day_of_week := EXTRACT(ISODOW FROM v_attendance_date)::integer;

    -- Priorité 1 : Plage horaire assignée à l'employé (Magistère / Shifts)
    IF v_employee.work_schedule_id IS NOT NULL THEN
        SELECT work_start, work_end, grace_period_minutes
        INTO v_sched_start, v_sched_end, v_grace_minutes
        FROM public.magistere_work_schedules
        WHERE id = v_employee.work_schedule_id
          AND is_active = true;
    END IF;

    -- Priorité 2 : Horaire configuré sur le site
    IF v_sched_start IS NULL THEN
        SELECT work_start, work_end, grace_period_minutes, is_working_day
        INTO v_sched_start, v_sched_end, v_grace_minutes, v_is_working_day
        FROM public.site_work_schedules
        WHERE site_id = p_site_id
          AND day_of_week = v_day_of_week
        LIMIT 1;

        IF FOUND AND v_is_working_day IS NOT TRUE THEN
            RAISE EXCEPTION 'NON_WORKING_DAY';
        END IF;
    END IF;

    -- Calcul du retard si heure de début définie
    IF v_sched_start IS NOT NULL THEN
        v_local_time := (
            v_occurred_at AT TIME ZONE COALESCE(v_site.timezone, 'Africa/Douala')
        )::time;

        v_start_with_grace := v_sched_start + make_interval(
            mins => COALESCE(v_grace_minutes, 0)
        );

        IF v_local_time > v_start_with_grace THEN
            v_diff := v_local_time - v_start_with_grace;
            v_late_minutes := FLOOR(EXTRACT(EPOCH FROM v_diff) / 60)::integer;
            v_validation_status := 'late';
        END IF;
    END IF;

    -- Enregistrement du pointage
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
        'CLOCK_IN'::event_type, v_check_in_method::event_method, v_occurred_at,
        p_latitude, p_longitude, p_accuracy_m, v_distance_m,
        true, v_server_now,
        p_client_event_id, p_device_recorded_at,
        v_server_now, v_server_now,
        jsonb_build_object(
            'validation_status', v_validation_status,
            'validation_method', v_validation_method,
            'validation_reason', v_validation_reason,
            'distance_m', v_distance_m,
            'late_minutes', v_late_minutes,
            'scheduled_start', v_sched_start,
            'scheduled_end', v_sched_end,
            'is_rh_clock_in', v_is_rh
        ),
        v_server_now
    );

    RETURN jsonb_build_object(
        'success', true,
        'attendance', row_to_json(v_attendance),
        'late_minutes', v_late_minutes,
        'validation_status', v_validation_status,
        'scheduled_start', v_sched_start,
        'scheduled_end', v_sched_end,
        'distance_m', v_distance_m
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_clock_in(UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;

