-- ======================= COLUMNS FOR CANCELLATION AND REFUNDS =======================
DECLARE
    PROCEDURE add_col(p_table VARCHAR2, p_col VARCHAR2, p_def VARCHAR2) IS
        v_cnt NUMBER;
    BEGIN
        SELECT COUNT(*) INTO v_cnt FROM USER_TAB_COLUMNS
         WHERE TABLE_NAME = p_table AND COLUMN_NAME = p_col;
        IF v_cnt = 0 THEN
            EXECUTE IMMEDIATE 'ALTER TABLE ' || p_table || ' ADD (' || p_col || ' ' || p_def || ')';
        END IF;
    END;
BEGIN
    add_col('GBR_GLOBAL_APPOINTMENTS', 'CANCELLED_ON',  'TIMESTAMP(6)');
    add_col('GBR_GLOBAL_APPOINTMENTS', 'CANCELLED_BY',  'VARCHAR2(20)');
    add_col('GBR_GLOBAL_APPOINTMENTS', 'CANCEL_REASON', 'VARCHAR2(500)');

    add_col('GBR_GLOBAL_PAYMENTS', 'REFUND_PERCENTAGE',   'NUMBER(5,2)');
    add_col('GBR_GLOBAL_PAYMENTS', 'CANCELLATION_FEE',    'NUMBER(12,2)');
    add_col('GBR_GLOBAL_PAYMENTS', 'REFUND_AMOUNT',       'NUMBER(12,2)');
    add_col('GBR_GLOBAL_PAYMENTS', 'REFUND_STATUS',       'VARCHAR2(20)');
    add_col('GBR_GLOBAL_PAYMENTS', 'REFUND_DUE_AT',       'TIMESTAMP(6)');
    add_col('GBR_GLOBAL_PAYMENTS', 'REFUND_COMPLETED_ON', 'TIMESTAMP(6)');
END;
/

-- ======================= CORE: CANCEL ONE APPOINTMENT WITH REFUND POLICY =======================
CREATE OR REPLACE PROCEDURE GBR_CANCEL_GLOBAL_APPOINTMENT (
    p_appointment_id IN  NUMBER,
    p_cancelled_by   IN  VARCHAR2 DEFAULT 'PATIENT',
    p_reason         IN  VARCHAR2 DEFAULT NULL,
    p_refund_status  OUT VARCHAR2,
    p_refund_amount  OUT NUMBER,
    p_refund_due_at  OUT TIMESTAMP
) IS
    v_by         VARCHAR2(20) := UPPER(TRIM(NVL(p_cancelled_by, 'PATIENT')));
    v_slot_id    NUMBER;
    v_status     VARCHAR2(20);
    v_branch_id  NUMBER;
    v_slot_date  DATE;
    v_start_time VARCHAR2(10);
    v_tz         VARCHAR2(80);
    v_slot_ts    TIMESTAMP WITH TIME ZONE;
    v_hours      NUMBER;
    v_now        TIMESTAMP := SYS_EXTRACT_UTC(SYSTIMESTAMP);
    v_pay_id     NUMBER;
    v_paid       NUMBER;
    v_fx         NUMBER;
    v_pct        NUMBER := 0;
    v_fee_inr    NUMBER := 0;
    v_fee_local  NUMBER := 0;
    v_refund     NUMBER := 0;
    v_found      BOOLEAN := FALSE;
BEGIN
    IF v_by NOT IN ('PATIENT', 'HOSPITAL') THEN
        RAISE_APPLICATION_ERROR(-20920, 'cancelled_by must be PATIENT or HOSPITAL');
    END IF;

    BEGIN
        SELECT slot_id, status, branch_id INTO v_slot_id, v_status, v_branch_id
          FROM GBR_GLOBAL_APPOINTMENTS WHERE appointment_id = p_appointment_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20921, 'Global appointment not found');
    END;

    SELECT slot_date, start_time INTO v_slot_date, v_start_time
      FROM GBR_GLOBAL_SLOTS WHERE slot_id = v_slot_id FOR UPDATE;

    SELECT status INTO v_status
      FROM GBR_GLOBAL_APPOINTMENTS WHERE appointment_id = p_appointment_id FOR UPDATE;

    IF v_status = 'CANCELLED' THEN
        SELECT refund_status, refund_amount, refund_due_at
          INTO p_refund_status, p_refund_amount, p_refund_due_at
          FROM (SELECT refund_status, refund_amount, refund_due_at
                  FROM GBR_GLOBAL_PAYMENTS
                 WHERE appointment_id = p_appointment_id
                 ORDER BY payment_id DESC)
         WHERE ROWNUM = 1;
        RETURN;
    END IF;

    IF v_status NOT IN ('HELD', 'CONFIRMED') THEN
        RAISE_APPLICATION_ERROR(-20922, 'Only held or confirmed appointments can be cancelled');
    END IF;

    UPDATE GBR_GLOBAL_APPOINTMENTS
       SET status = 'CANCELLED', hold_expires_at = NULL,
           cancelled_on = v_now, cancelled_by = v_by, cancel_reason = TRIM(p_reason)
     WHERE appointment_id = p_appointment_id;

    UPDATE GBR_GLOBAL_SLOTS
       SET booked_patients = GREATEST(booked_patients - 1, 0),
           status = CASE WHEN status = 'CANCELLED' THEN status ELSE 'AVAILABLE' END
     WHERE slot_id = v_slot_id;

    -- Refund: find the successful payment, if any
    BEGIN
        SELECT payment_id, local_amount, fx_rate_to_inr INTO v_pay_id, v_paid, v_fx
          FROM (SELECT payment_id, local_amount, fx_rate_to_inr
                  FROM GBR_GLOBAL_PAYMENTS
                 WHERE appointment_id = p_appointment_id AND status = 'SUCCESS'
                 ORDER BY payment_id DESC)
         WHERE ROWNUM = 1;
        v_found := TRUE;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            v_found := FALSE;
    END;

    IF NOT v_found OR NVL(v_paid, 0) <= 0 THEN
        p_refund_status := NULL;
        p_refund_amount := 0;
        p_refund_due_at := NULL;
        RETURN;
    END IF;

    IF v_by = 'HOSPITAL' THEN
        v_pct := 100;
        v_fee_local := 0;
    ELSE
        SELECT NVL(MAX(timezone_iana), 'UTC') INTO v_tz FROM GBR_BRANCHES WHERE branch_id = v_branch_id;
        v_slot_ts := FROM_TZ(CAST(TO_DATE(TO_CHAR(v_slot_date, 'YYYY-MM-DD') || ' ' || TRIM(v_start_time),
                                          'YYYY-MM-DD HH24:MI') AS TIMESTAMP), v_tz);
        v_hours := (CAST(SYS_EXTRACT_UTC(v_slot_ts) AS DATE) - CAST(v_now AS DATE)) * 24;

        BEGIN
            SELECT refund_percentage, cancellation_fee INTO v_pct, v_fee_inr
              FROM (SELECT refund_percentage, cancellation_fee
                      FROM GIRISH_CANCELLATION_RULES
                     WHERE is_active = 'Y'
                       AND v_hours >= min_hours_before
                       AND (max_hours_before IS NULL OR v_hours < max_hours_before)
                     ORDER BY min_hours_before DESC)
             WHERE ROWNUM = 1;
        EXCEPTION
            WHEN NO_DATA_FOUND THEN
                BEGIN
                    SELECT refund_percentage, cancellation_fee INTO v_pct, v_fee_inr
                      FROM (SELECT refund_percentage, cancellation_fee
                              FROM GIRISH_CANCELLATION_RULES
                             WHERE is_active = 'Y'
                             ORDER BY min_hours_before ASC)
                     WHERE ROWNUM = 1;
                EXCEPTION
                    WHEN NO_DATA_FOUND THEN
                        v_pct := 0;
                        v_fee_inr := 0;
                END;
        END;

        v_fee_local := CASE WHEN NVL(v_fx, 0) > 0 THEN ROUND(NVL(v_fee_inr, 0) / v_fx, 2) ELSE NVL(v_fee_inr, 0) END;
    END IF;

    v_pct := LEAST(100, GREATEST(0, NVL(v_pct, 0)));
    v_refund := CASE WHEN v_pct <= 0 THEN 0
                     ELSE GREATEST(0, ROUND(v_paid * v_pct / 100, 2) - v_fee_local) END;

    IF v_refund <= 0 THEN
        p_refund_status := 'NO_REFUND';
        p_refund_amount := 0;
        p_refund_due_at := NULL;
    ELSE
        p_refund_status := 'REFUND_PENDING';
        p_refund_amount := v_refund;
        p_refund_due_at := v_now + INTERVAL '2' HOUR;
    END IF;

    UPDATE GBR_GLOBAL_PAYMENTS
       SET refund_percentage = v_pct,
           cancellation_fee  = v_fee_local,
           refund_amount     = p_refund_amount,
           refund_status     = p_refund_status,
           refund_due_at     = p_refund_due_at,
           status            = p_refund_status
     WHERE payment_id = v_pay_id;
END GBR_CANCEL_GLOBAL_APPOINTMENT;
/

-- ======================= COMPLETE DUE REFUNDS (2-hour window) =======================
CREATE OR REPLACE PROCEDURE GBR_COMPLETE_DUE_REFUNDS IS
BEGIN
    UPDATE GBR_GLOBAL_PAYMENTS
       SET refund_status       = 'REFUNDED',
           status              = 'REFUNDED',
           refund_completed_on = refund_due_at
     WHERE refund_status = 'REFUND_PENDING'
       AND refund_due_at <= SYS_EXTRACT_UTC(SYSTIMESTAMP);
END GBR_COMPLETE_DUE_REFUNDS;
/

BEGIN
    BEGIN
        DBMS_SCHEDULER.DROP_JOB(job_name => 'GBR_COMPLETE_REFUNDS_JOB', force => TRUE);
    EXCEPTION
        WHEN OTHERS THEN NULL;
    END;
    DBMS_SCHEDULER.CREATE_JOB(
        job_name        => 'GBR_COMPLETE_REFUNDS_JOB',
        job_type        => 'PLSQL_BLOCK',
        job_action      => 'BEGIN GBR_COMPLETE_DUE_REFUNDS; COMMIT; END;',
        start_date      => SYSTIMESTAMP,
        repeat_interval => 'FREQ=MINUTELY;INTERVAL=5',
        enabled         => TRUE,
        comments        => 'Marks global appointment refunds as REFUNDED once the 2-hour window has passed.');
EXCEPTION
    WHEN OTHERS THEN NULL;
END;
/

-- ======================= CANCEL SLOT: CANCELS ITS APPOINTMENTS WITH FULL REFUND =======================
CREATE OR REPLACE PROCEDURE GBR_CANCEL_GLOBAL_SLOT (
    p_slot_id IN NUMBER,
    p_reason  IN VARCHAR2 DEFAULT 'Slot cancelled by hospital'
) IS
    v_cnt NUMBER;
    v_rs  VARCHAR2(20);
    v_ra  NUMBER;
    v_rd  TIMESTAMP;
BEGIN
    SELECT COUNT(*) INTO v_cnt FROM GBR_GLOBAL_SLOTS WHERE slot_id = p_slot_id;
    IF v_cnt = 0 THEN
        RAISE_APPLICATION_ERROR(-20903, 'Global slot not found');
    END IF;

    FOR r IN (SELECT appointment_id FROM GBR_GLOBAL_APPOINTMENTS
               WHERE slot_id = p_slot_id AND status IN ('HELD', 'CONFIRMED')) LOOP
        GBR_CANCEL_GLOBAL_APPOINTMENT(r.appointment_id, 'HOSPITAL', p_reason, v_rs, v_ra, v_rd);
    END LOOP;

    UPDATE GBR_GLOBAL_SLOTS SET status = 'CANCELLED' WHERE slot_id = p_slot_id;
END GBR_CANCEL_GLOBAL_SLOT;
/

-- ======================= DECIDE LEAVE: APPROVAL CANCELS APPOINTMENTS WITH FULL REFUND =======================
CREATE OR REPLACE PROCEDURE GBR_DECIDE_GLOBAL_LEAVE (
    p_leave_id        IN NUMBER,
    p_decision        IN VARCHAR2,
    p_actor_role      IN VARCHAR2 DEFAULT 'SUPER_ADMIN',
    p_actor_branch_id IN NUMBER   DEFAULT NULL,
    p_decided_by      IN VARCHAR2 DEFAULT 'SYSTEM',
    p_comments        IN VARCHAR2 DEFAULT NULL
) IS
    v_decision  VARCHAR2(20) := UPPER(TRIM(p_decision));
    v_branch_id NUMBER;
    v_doc_id    NUMBER;
    v_start     DATE;
    v_end       DATE;
    v_status    VARCHAR2(20);
    v_rs        VARCHAR2(20);
    v_ra        NUMBER;
    v_rd        TIMESTAMP;
BEGIN
    IF v_decision NOT IN ('APPROVED', 'REJECTED') THEN
        RAISE_APPLICATION_ERROR(-20909, 'Decision must be APPROVED or REJECTED');
    END IF;

    BEGIN
        SELECT branch_id, global_doctor_id, start_date, end_date, leave_status
          INTO v_branch_id, v_doc_id, v_start, v_end, v_status
          FROM GBR_GLOBAL_DOCTOR_LEAVES WHERE leave_id = p_leave_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20910, 'Leave request not found');
    END;

    GBR_ASSERT_BRANCH_ADMIN_SCOPE(
        p_actor_role       => p_actor_role,
        p_actor_branch_id  => p_actor_branch_id,
        p_target_branch_id => v_branch_id,
        p_entity_type      => 'DOCTOR',
        p_entity_name      => 'LEAVE_' || p_leave_id,
        p_actor_name       => p_decided_by
    );

    IF v_status <> 'PENDING' THEN
        RAISE_APPLICATION_ERROR(-20911, 'Leave request has already been decided');
    END IF;

    IF v_decision = 'APPROVED' THEN
        FOR r IN (SELECT a.appointment_id
                    FROM GBR_GLOBAL_APPOINTMENTS a
                    JOIN GBR_GLOBAL_SLOTS s ON s.slot_id = a.slot_id
                   WHERE s.global_doctor_id = v_doc_id
                     AND s.slot_date BETWEEN v_start AND v_end
                     AND a.status IN ('HELD', 'CONFIRMED')) LOOP
            GBR_CANCEL_GLOBAL_APPOINTMENT(r.appointment_id, 'HOSPITAL', 'Doctor on approved leave', v_rs, v_ra, v_rd);
        END LOOP;

        UPDATE GBR_GLOBAL_SLOTS
           SET status = 'CANCELLED'
         WHERE global_doctor_id = v_doc_id
           AND slot_date BETWEEN v_start AND v_end
           AND status <> 'CANCELLED';
    END IF;

    UPDATE GBR_GLOBAL_DOCTOR_LEAVES
       SET leave_status      = v_decision,
           decided_by        = NVL(TRIM(p_decided_by), 'SYSTEM'),
           decision_comments = TRIM(p_comments),
           decided_on        = CURRENT_TIMESTAMP
     WHERE leave_id = p_leave_id;
END GBR_DECIDE_GLOBAL_LEAVE;
/