-- ======================= GLOBAL DEPARTMENTS =======================
CREATE OR REPLACE PROCEDURE GBR_UPDATE_GLOBAL_DEPT (
    p_global_dept_id         IN NUMBER,
    p_actor_role             IN VARCHAR2 DEFAULT 'SUPER_ADMIN',
    p_actor_branch_id        IN NUMBER   DEFAULT NULL,
    p_actor_name             IN VARCHAR2 DEFAULT 'SYSTEM',
    p_department_name        IN VARCHAR2 DEFAULT NULL,
    p_description            IN VARCHAR2 DEFAULT NULL,
    p_local_consultation_fee IN NUMBER   DEFAULT NULL,
    p_is_specialized         IN VARCHAR2 DEFAULT NULL
) IS
    v_branch_id NUMBER;
BEGIN
    BEGIN
        SELECT branch_id INTO v_branch_id FROM GBR_GLOBAL_DEPARTMENTS WHERE global_dept_id = p_global_dept_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20801, 'Global department not found');
    END;

    GBR_ASSERT_BRANCH_ADMIN_SCOPE(
        p_actor_role       => p_actor_role,
        p_actor_branch_id  => p_actor_branch_id,
        p_target_branch_id => v_branch_id,
        p_entity_type      => 'DEPARTMENT',
        p_entity_name      => NVL(p_department_name, 'DEPT_' || p_global_dept_id),
        p_actor_name       => p_actor_name
    );

    UPDATE GBR_GLOBAL_DEPARTMENTS
       SET department_name        = NVL(TRIM(p_department_name), department_name),
           description            = NVL(TRIM(p_description), description),
           local_consultation_fee = NVL(p_local_consultation_fee, local_consultation_fee),
           is_specialized         = NVL(UPPER(TRIM(p_is_specialized)), is_specialized)
     WHERE global_dept_id = p_global_dept_id;
END GBR_UPDATE_GLOBAL_DEPT;
/

-- ======================= GLOBAL CONSULTATION TYPES =======================
CREATE OR REPLACE PROCEDURE GBR_UPDATE_GLOBAL_CTYPE (
    p_global_ctype_id        IN NUMBER,
    p_actor_role             IN VARCHAR2 DEFAULT 'SUPER_ADMIN',
    p_actor_branch_id        IN NUMBER   DEFAULT NULL,
    p_actor_name             IN VARCHAR2 DEFAULT 'SYSTEM',
    p_consultation_type_name IN VARCHAR2 DEFAULT NULL,
    p_description            IN VARCHAR2 DEFAULT NULL,
    p_duration_mins          IN NUMBER   DEFAULT NULL,
    p_local_consultation_fee IN NUMBER   DEFAULT NULL,
    p_global_dept_id         IN NUMBER   DEFAULT NULL
) IS
    v_branch_id NUMBER;
    v_cnt       NUMBER;
BEGIN
    BEGIN
        SELECT branch_id INTO v_branch_id FROM GBR_GLOBAL_CONSULTATION_TYPES WHERE global_ctype_id = p_global_ctype_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20802, 'Global consultation type not found');
    END;

    GBR_ASSERT_BRANCH_ADMIN_SCOPE(
        p_actor_role       => p_actor_role,
        p_actor_branch_id  => p_actor_branch_id,
        p_target_branch_id => v_branch_id,
        p_entity_type      => 'CONSULTATION_TYPE',
        p_entity_name      => NVL(p_consultation_type_name, 'CTYPE_' || p_global_ctype_id),
        p_actor_name       => p_actor_name
    );

    IF p_global_dept_id IS NOT NULL THEN
        SELECT COUNT(*) INTO v_cnt FROM GBR_GLOBAL_DEPARTMENTS
         WHERE global_dept_id = p_global_dept_id AND branch_id = v_branch_id;
        IF v_cnt = 0 THEN
            RAISE_APPLICATION_ERROR(-20400, 'Selected global department does not belong to target branch.');
        END IF;
    END IF;

    UPDATE GBR_GLOBAL_CONSULTATION_TYPES
       SET consultation_type_name = NVL(TRIM(p_consultation_type_name), consultation_type_name),
           description            = NVL(TRIM(p_description), description),
           duration_mins          = NVL(p_duration_mins, duration_mins),
           local_consultation_fee = NVL(p_local_consultation_fee, local_consultation_fee),
           global_dept_id         = NVL(p_global_dept_id, global_dept_id)
     WHERE global_ctype_id = p_global_ctype_id;
END GBR_UPDATE_GLOBAL_CTYPE;
/

-- ======================= GLOBAL DOCTORS =======================
CREATE OR REPLACE PROCEDURE GBR_UPDATE_GLOBAL_DOCTOR (
    p_global_doctor_id       IN NUMBER,
    p_actor_role             IN VARCHAR2 DEFAULT 'SUPER_ADMIN',
    p_actor_branch_id        IN NUMBER   DEFAULT NULL,
    p_actor_name             IN VARCHAR2 DEFAULT 'SYSTEM',
    p_first_name             IN VARCHAR2 DEFAULT NULL,
    p_last_name              IN VARCHAR2 DEFAULT NULL,
    p_specialization         IN VARCHAR2 DEFAULT NULL,
    p_local_consultation_fee IN NUMBER   DEFAULT NULL,
    p_tele_consult_flag      IN VARCHAR2 DEFAULT NULL,
    p_employment_type        IN VARCHAR2 DEFAULT NULL
) IS
    v_branch_id NUMBER;
BEGIN
    BEGIN
        SELECT branch_id INTO v_branch_id FROM GBR_GLOBAL_DOCTORS WHERE global_doctor_id = p_global_doctor_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20803, 'Global doctor not found');
    END;

    GBR_ASSERT_BRANCH_ADMIN_SCOPE(
        p_actor_role       => p_actor_role,
        p_actor_branch_id  => p_actor_branch_id,
        p_target_branch_id => v_branch_id,
        p_entity_type      => 'DOCTOR',
        p_entity_name      => 'DOC_' || p_global_doctor_id,
        p_actor_name       => p_actor_name
    );

    UPDATE GBR_GLOBAL_DOCTORS
       SET first_name             = NVL(TRIM(p_first_name), first_name),
           last_name              = NVL(TRIM(p_last_name), last_name),
           specialization         = NVL(TRIM(p_specialization), specialization),
           local_consultation_fee = NVL(p_local_consultation_fee, local_consultation_fee),
           tele_consult_flag      = NVL(UPPER(TRIM(p_tele_consult_flag)), tele_consult_flag),
           employment_type        = NVL(UPPER(TRIM(p_employment_type)), employment_type)
     WHERE global_doctor_id = p_global_doctor_id;
END GBR_UPDATE_GLOBAL_DOCTOR;
/

-- ======================= DOCTOR CREDENTIALS =======================
CREATE OR REPLACE PROCEDURE GBR_CREATE_DOCTOR_CREDENTIAL (
    p_global_doctor_id IN  NUMBER,
    p_portal_email     IN  VARCHAR2,
    p_username         IN  VARCHAR2 DEFAULT NULL,
    p_portal_status    IN  VARCHAR2 DEFAULT 'ACTIVE',
    p_cred_id          OUT NUMBER
) IS
    v_br_id NUMBER;
    v_email VARCHAR2(180) := LOWER(TRIM(p_portal_email));
    v_user  VARCHAR2(100);
    v_stat  VARCHAR2(20)  := NVL(UPPER(TRIM(p_portal_status)), 'ACTIVE');
BEGIN
    IF v_email IS NULL OR INSTR(v_email, '@') = 0 THEN
        RAISE_APPLICATION_ERROR(-20804, 'A valid portal_email is required');
    END IF;

    v_user := NVL(TRIM(p_username), REPLACE(SUBSTR(v_email, 1, INSTR(v_email, '@') - 1), '.', '_'));

    BEGIN
        SELECT branch_id INTO v_br_id FROM GBR_GLOBAL_DOCTORS WHERE global_doctor_id = p_global_doctor_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20803, 'Global doctor not found');
    END;

    MERGE INTO GBR_GLOBAL_DOCTOR_CREDENTIALS tgt
    USING (SELECT p_global_doctor_id AS doc_id FROM DUAL) src
    ON (tgt.global_doctor_id = src.doc_id)
    WHEN MATCHED THEN
        UPDATE SET tgt.portal_email  = v_email,
                   tgt.username      = v_user,
                   tgt.portal_status = v_stat,
                   tgt.updated_on    = CURRENT_TIMESTAMP
    WHEN NOT MATCHED THEN
        INSERT (global_doctor_id, branch_id, portal_email, username, portal_status)
        VALUES (p_global_doctor_id, v_br_id, v_email, v_user, v_stat);

    SELECT cred_id INTO p_cred_id FROM GBR_GLOBAL_DOCTOR_CREDENTIALS WHERE global_doctor_id = p_global_doctor_id;
END GBR_CREATE_DOCTOR_CREDENTIAL;
/

CREATE OR REPLACE PROCEDURE GBR_UPDATE_DOCTOR_CREDENTIAL (
    p_cred_id       IN NUMBER,
    p_portal_email  IN VARCHAR2 DEFAULT NULL,
    p_username      IN VARCHAR2 DEFAULT NULL,
    p_portal_status IN VARCHAR2 DEFAULT NULL
) IS
BEGIN
    UPDATE GBR_GLOBAL_DOCTOR_CREDENTIALS
       SET portal_email  = NVL(LOWER(TRIM(p_portal_email)), portal_email),
           username      = NVL(TRIM(p_username), username),
           portal_status = NVL(UPPER(TRIM(p_portal_status)), portal_status),
           updated_on    = CURRENT_TIMESTAMP
     WHERE cred_id = p_cred_id;

    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20805, 'Doctor credential not found');
    END IF;
END GBR_UPDATE_DOCTOR_CREDENTIAL;
/

-- ======================= ORDS HANDLER (girish_global_api only) =======================
BEGIN
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'doctor-credentials/:id');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'doctor-credentials/:id',
      p_method => 'PUT', p_source_type => 'plsql/block',
      p_source => '
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_UPDATE_DOCTOR_CREDENTIAL(
        p_cred_id       => TO_NUMBER(:id),
        p_portal_email  => APEX_JSON.GET_VARCHAR2(''portal_email''),
        p_username      => APEX_JSON.GET_VARCHAR2(''username''),
        p_portal_status => APEX_JSON.GET_VARCHAR2(''portal_status'')
    );
    COMMIT;
    HTP.P(''{"status":"success","cred_id":'' || :id || '',"message":"Doctor credential updated"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  COMMIT;
END;
/