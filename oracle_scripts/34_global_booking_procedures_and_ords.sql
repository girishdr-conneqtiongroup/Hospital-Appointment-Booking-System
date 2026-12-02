-- ======================= BOOK (10-MINUTE HOLD) =======================
CREATE OR REPLACE PROCEDURE GBR_BOOK_GLOBAL_SLOT (
    p_patient_id        IN  NUMBER,
    p_slot_id           IN  NUMBER,
    p_booking_source    IN  VARCHAR2 DEFAULT 'ONLINE',
    p_consultation_mode IN  VARCHAR2 DEFAULT 'FACE_TO_FACE',
    p_appointment_id    OUT NUMBER,
    p_appointment_ref   OUT VARCHAR2,
    p_hold_expires_at   OUT TIMESTAMP
) IS
    v_patient_name VARCHAR2(160);
    v_branch_id    NUMBER;
    v_doc_id       NUMBER;
    v_slot_date    DATE;
    v_start        VARCHAR2(10);
    v_booked       NUMBER;
    v_max          NUMBER;
    v_slot_status  VARCHAR2(20);
    v_tz           VARCHAR2(80);
    v_slot_ts      TIMESTAMP WITH TIME ZONE;
    v_mode         VARCHAR2(20) := UPPER(TRIM(NVL(p_consultation_mode, 'FACE_TO_FACE')));
    v_tele         CHAR(1);
    v_cnt          NUMBER;
BEGIN
    IF v_mode NOT IN ('ONLINE', 'FACE_TO_FACE') THEN
        RAISE_APPLICATION_ERROR(-20930, 'Consultation mode must be ONLINE or FACE_TO_FACE');
    END IF;

    BEGIN
        SELECT TRIM(first_name || ' ' || last_name) INTO v_patient_name
          FROM GIRISH_PATIENTS WHERE patient_id = p_patient_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20931, 'Patient not found');
    END;

    BEGIN
        SELECT branch_id, global_doctor_id, slot_date, start_time, booked_patients, max_patients_per_slot, status
          INTO v_branch_id, v_doc_id, v_slot_date, v_start, v_booked, v_max, v_slot_status
          FROM GBR_GLOBAL_SLOTS WHERE slot_id = p_slot_id FOR UPDATE;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20903, 'Global slot not found');
    END;

    IF v_slot_status <> 'AVAILABLE' OR v_booked >= v_max THEN
        RAISE_APPLICATION_ERROR(-20932, 'Slot is not available');
    END IF;

    SELECT NVL(MAX(timezone_iana), 'UTC') INTO v_tz FROM GBR_BRANCHES WHERE branch_id = v_branch_id;
    v_slot_ts := FROM_TZ(CAST(TO_DATE(TO_CHAR(v_slot_date, 'YYYY-MM-DD') || ' ' || TRIM(v_start),
                                      'YYYY-MM-DD HH24:MI') AS TIMESTAMP), v_tz);
    IF v_slot_ts <= SYSTIMESTAMP THEN
        RAISE_APPLICATION_ERROR(-20933, 'Slot has already started');
    END IF;

    SELECT tele_consult_flag INTO v_tele FROM GBR_GLOBAL_DOCTORS WHERE global_doctor_id = v_doc_id;
    IF v_mode = 'ONLINE' AND v_tele <> 'Y' THEN
        RAISE_APPLICATION_ERROR(-20934, 'Doctor does not offer online consultations');
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM GBR_GLOBAL_DOCTOR_LEAVES
     WHERE global_doctor_id = v_doc_id AND leave_status = 'APPROVED'
       AND v_slot_date BETWEEN start_date AND end_date;
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20902, 'Doctor is on approved leave on this date');
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM GBR_GLOBAL_APPOINTMENTS
     WHERE slot_id = p_slot_id AND patient_id = p_patient_id AND status IN ('HELD', 'CONFIRMED');
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20935, 'Patient already has an active appointment on this slot');
    END IF;

    p_appointment_ref := 'GAP' || SUBSTR(RAWTOHEX(SYS_GUID()), 1, 12);
    p_hold_expires_at := SYS_EXTRACT_UTC(SYSTIMESTAMP) + INTERVAL '10' MINUTE;

    INSERT INTO GBR_GLOBAL_APPOINTMENTS (
        appointment_ref, patient_id, patient_name, slot_id, branch_id, global_doctor_id,
        booking_source, consultation_mode, status, hold_expires_at
    ) VALUES (
        p_appointment_ref, p_patient_id, NVL(v_patient_name, 'Patient'), p_slot_id, v_branch_id, v_doc_id,
        UPPER(NVL(TRIM(p_booking_source), 'ONLINE')), v_mode, 'HELD', p_hold_expires_at
    ) RETURNING appointment_id INTO p_appointment_id;

    UPDATE GBR_GLOBAL_SLOTS
       SET booked_patients = booked_patients + 1,
           status = CASE WHEN booked_patients + 1 >= max_patients_per_slot THEN 'SOLD_OUT' ELSE 'AVAILABLE' END
     WHERE slot_id = p_slot_id;
END GBR_BOOK_GLOBAL_SLOT;
/

-- ======================= PAY AND CONFIRM =======================
CREATE OR REPLACE PROCEDURE GBR_PAY_CONFIRM_GLOBAL (
    p_appointment_id IN  NUMBER,
    p_payment_method IN  VARCHAR2 DEFAULT 'UPI',
    p_payment_id     OUT NUMBER,
    p_payment_ref    OUT VARCHAR2
) IS
    v_ref       VARCHAR2(40);
    v_status    VARCHAR2(20);
    v_branch_id NUMBER;
    v_doc_id    NUMBER;
    v_slot_id   NUMBER;
    v_hold      TIMESTAMP;
    v_fee       NUMBER;
    v_currency  VARCHAR2(10);
    v_fx        NUMBER;
BEGIN
    BEGIN
        SELECT appointment_ref, status, branch_id, global_doctor_id, slot_id, hold_expires_at
          INTO v_ref, v_status, v_branch_id, v_doc_id, v_slot_id, v_hold
          FROM GBR_GLOBAL_APPOINTMENTS WHERE appointment_id = p_appointment_id FOR UPDATE;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20921, 'Global appointment not found');
    END;

    IF v_status <> 'HELD' THEN
        RAISE_APPLICATION_ERROR(-20936, 'Only held appointments can be paid and confirmed');
    END IF;
    IF v_hold IS NOT NULL AND v_hold <= SYS_EXTRACT_UTC(SYSTIMESTAMP) THEN
        RAISE_APPLICATION_ERROR(-20937, 'Appointment hold has expired');
    END IF;

    SELECT NVL(local_consultation_fee, 0) INTO v_fee
      FROM GBR_GLOBAL_DOCTORS WHERE global_doctor_id = v_doc_id;

    SELECT b.currency_code, c.fx_rate_to_inr INTO v_currency, v_fx
      FROM GBR_BRANCHES b JOIN GBR_COUNTRIES c ON c.country_id = b.country_id
     WHERE b.branch_id = v_branch_id;

    p_payment_ref := 'GPY' || SUBSTR(RAWTOHEX(SYS_GUID()), 1, 12);

    INSERT INTO GBR_GLOBAL_PAYMENTS (
        appointment_id, appointment_ref, payment_ref, branch_id, local_currency,
        local_amount, base_inr_amount, fx_rate_to_inr, payment_method, status
    ) VALUES (
        p_appointment_id, v_ref, p_payment_ref, v_branch_id, v_currency,
        v_fee, ROUND(v_fee * v_fx, 2), v_fx, UPPER(NVL(TRIM(p_payment_method), 'UPI')), 'SUCCESS'
    ) RETURNING payment_id INTO p_payment_id;

    UPDATE GBR_GLOBAL_APPOINTMENTS
       SET status = 'CONFIRMED', hold_expires_at = NULL
     WHERE appointment_id = p_appointment_id;
END GBR_PAY_CONFIRM_GLOBAL;
/

-- ======================= OUTCOME =======================
CREATE OR REPLACE PROCEDURE GBR_UPDATE_GLOBAL_OUTCOME (
    p_appointment_id IN NUMBER,
    p_outcome        IN VARCHAR2
) IS
    v_outcome   VARCHAR2(20) := UPPER(TRIM(p_outcome));
    v_status    VARCHAR2(20);
    v_slot_id   NUMBER;
    v_branch_id NUMBER;
    v_date      DATE;
    v_end       VARCHAR2(10);
    v_tz        VARCHAR2(80);
    v_end_ts    TIMESTAMP WITH TIME ZONE;
BEGIN
    IF v_outcome NOT IN ('COMPLETED', 'NO_SHOW') THEN
        RAISE_APPLICATION_ERROR(-20938, 'Outcome must be COMPLETED or NO_SHOW');
    END IF;

    BEGIN
        SELECT status, slot_id, branch_id INTO v_status, v_slot_id, v_branch_id
          FROM GBR_GLOBAL_APPOINTMENTS WHERE appointment_id = p_appointment_id FOR UPDATE;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20921, 'Global appointment not found');
    END;

    IF v_status <> 'CONFIRMED' THEN
        RAISE_APPLICATION_ERROR(-20939, 'Only confirmed appointments can be completed or marked no-show');
    END IF;

    SELECT slot_date, end_time INTO v_date, v_end FROM GBR_GLOBAL_SLOTS WHERE slot_id = v_slot_id;
    SELECT NVL(MAX(timezone_iana), 'UTC') INTO v_tz FROM GBR_BRANCHES WHERE branch_id = v_branch_id;

    v_end_ts := FROM_TZ(CAST(TO_DATE(TO_CHAR(v_date, 'YYYY-MM-DD') || ' ' || TRIM(v_end),
                                     'YYYY-MM-DD HH24:MI') AS TIMESTAMP), v_tz);
    IF v_end_ts > SYSTIMESTAMP THEN
        RAISE_APPLICATION_ERROR(-20940, 'Appointment end time has not passed');
    END IF;

    UPDATE GBR_GLOBAL_APPOINTMENTS SET status = v_outcome WHERE appointment_id = p_appointment_id;
END GBR_UPDATE_GLOBAL_OUTCOME;
/

-- ======================= EXPIRE OVERDUE HOLDS =======================
CREATE OR REPLACE PROCEDURE GBR_EXPIRE_GLOBAL_HOLDS (
    p_expired_count OUT NUMBER
) IS
BEGIN
    p_expired_count := 0;
    FOR r IN (SELECT appointment_id, slot_id FROM GBR_GLOBAL_APPOINTMENTS
               WHERE status = 'HELD' AND hold_expires_at <= SYS_EXTRACT_UTC(SYSTIMESTAMP)) LOOP
        UPDATE GBR_GLOBAL_APPOINTMENTS
           SET status = 'EXPIRED', hold_expires_at = NULL
         WHERE appointment_id = r.appointment_id AND status = 'HELD';

        IF SQL%ROWCOUNT > 0 THEN
            UPDATE GBR_GLOBAL_SLOTS
               SET booked_patients = GREATEST(booked_patients - 1, 0),
                   status = CASE WHEN status = 'CANCELLED' THEN status ELSE 'AVAILABLE' END
             WHERE slot_id = r.slot_id;
            p_expired_count := p_expired_count + 1;
        END IF;
    END LOOP;
END GBR_EXPIRE_GLOBAL_HOLDS;
/

BEGIN
    BEGIN
        DBMS_SCHEDULER.DROP_JOB(job_name => 'GBR_EXPIRE_HOLDS_JOB', force => TRUE);
    EXCEPTION
        WHEN OTHERS THEN NULL;
    END;
    DBMS_SCHEDULER.CREATE_JOB(
        job_name        => 'GBR_EXPIRE_HOLDS_JOB',
        job_type        => 'PLSQL_BLOCK',
        job_action      => 'DECLARE v_cnt NUMBER; BEGIN GBR_EXPIRE_GLOBAL_HOLDS(v_cnt); COMMIT; END;',
        start_date      => SYSTIMESTAMP,
        repeat_interval => 'FREQ=MINUTELY;INTERVAL=1',
        enabled         => TRUE,
        comments        => 'Expires overdue 10-minute holds on global appointments and releases slot capacity.');
EXCEPTION
    WHEN OTHERS THEN NULL;
END;
/

-- ======================= ORDS HANDLERS (girish_global_api only) =======================
BEGIN
  -- global-appointments (book)
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'global-appointments');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'global-appointments',
      p_method => 'POST', p_source_type => 'plsql/block',
      p_source => '
DECLARE
    v_id   NUMBER;
    v_ref  VARCHAR2(40);
    v_hold TIMESTAMP;
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_BOOK_GLOBAL_SLOT(
        p_patient_id        => APEX_JSON.GET_NUMBER(''patient_id''),
        p_slot_id           => APEX_JSON.GET_NUMBER(''slot_id''),
        p_booking_source    => NVL(APEX_JSON.GET_VARCHAR2(''booking_source''), ''ONLINE''),
        p_consultation_mode => NVL(APEX_JSON.GET_VARCHAR2(''consultation_mode''), ''FACE_TO_FACE''),
        p_appointment_id    => v_id,
        p_appointment_ref   => v_ref,
        p_hold_expires_at   => v_hold
    );
    COMMIT;
    HTP.P(''{"status":"success","appointment_id":'' || v_id || '',"appointment_ref":"'' || v_ref ||
          ''","hold_expires_at":"'' || TO_CHAR(v_hold, ''YYYY-MM-DD"T"HH24:MI:SS"Z"'') ||
          ''","message":"Appointment held"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  -- global-appointments/expire-holds
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'global-appointments/expire-holds');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'global-appointments/expire-holds',
      p_method => 'POST', p_source_type => 'plsql/block',
      p_source => '
DECLARE
    v_cnt NUMBER;
BEGIN
    GBR_EXPIRE_GLOBAL_HOLDS(v_cnt);
    COMMIT;
    HTP.P(''{"status":"success","expired_count":'' || v_cnt || '',"message":"Expired holds released"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  -- global-appointments/:id/pay-and-confirm
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'global-appointments/:id/pay-and-confirm');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'global-appointments/:id/pay-and-confirm',
      p_method => 'POST', p_source_type => 'plsql/block',
      p_source => '
DECLARE
    v_pay_id  NUMBER;
    v_pay_ref VARCHAR2(40);
BEGIN
    IF :body_text IS NOT NULL THEN APEX_JSON.PARSE(:body_text); END IF;
    GBR_PAY_CONFIRM_GLOBAL(
        p_appointment_id => TO_NUMBER(:id),
        p_payment_method => NVL(APEX_JSON.GET_VARCHAR2(''payment_method''), ''UPI''),
        p_payment_id     => v_pay_id,
        p_payment_ref    => v_pay_ref
    );
    COMMIT;
    HTP.P(''{"status":"success","appointment_id":'' || :id || '',"payment_id":'' || v_pay_id ||
          '',"payment_ref":"'' || v_pay_ref || ''","message":"Appointment paid and confirmed"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  -- global-appointments/:id/cancel
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'global-appointments/:id/cancel');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'global-appointments/:id/cancel',
      p_method => 'POST', p_source_type => 'plsql/block',
      p_source => '
DECLARE
    v_rs VARCHAR2(20);
    v_ra NUMBER;
    v_rd TIMESTAMP;
BEGIN
    IF :body_text IS NOT NULL THEN APEX_JSON.PARSE(:body_text); END IF;
    GBR_CANCEL_GLOBAL_APPOINTMENT(
        p_appointment_id => TO_NUMBER(:id),
        p_cancelled_by   => NVL(APEX_JSON.GET_VARCHAR2(''cancelled_by''), ''PATIENT''),
        p_reason         => APEX_JSON.GET_VARCHAR2(''reason''),
        p_refund_status  => v_rs,
        p_refund_amount  => v_ra,
        p_refund_due_at  => v_rd
    );
    COMMIT;
    HTP.P(''{"status":"success","appointment_id":'' || :id ||
          '',"refund_status":'' || CASE WHEN v_rs IS NULL THEN ''null'' ELSE ''"'' || v_rs || ''"'' END ||
          '',"refund_amount":'' || TO_CHAR(NVL(v_ra, 0), ''FM999999990.00'') ||
          '',"refund_due_at":'' || CASE WHEN v_rd IS NULL THEN ''null'' ELSE ''"'' || TO_CHAR(v_rd, ''YYYY-MM-DD"T"HH24:MI:SS"Z"'') || ''"'' END ||
          '',"message":"Appointment cancelled"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  -- global-appointments/:id/outcome
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'global-appointments/:id/outcome');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'global-appointments/:id/outcome',
      p_method => 'POST', p_source_type => 'plsql/block',
      p_source => '
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_UPDATE_GLOBAL_OUTCOME(
        p_appointment_id => TO_NUMBER(:id),
        p_outcome        => APEX_JSON.GET_VARCHAR2(''outcome'')
    );
    COMMIT;
    HTP.P(''{"status":"success","appointment_id":'' || :id || '',"message":"Appointment outcome updated"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  COMMIT;
END;
/