-- ======================= BRANCHES =======================
CREATE OR REPLACE PROCEDURE GBR_CREATE_BRANCH (
    p_actor_role         IN  VARCHAR2 DEFAULT 'SUPER_ADMIN',
    p_country_id         IN  NUMBER,
    p_state_id           IN  NUMBER,
    p_city_id            IN  NUMBER,
    p_branch_code        IN  VARCHAR2,
    p_branch_name        IN  VARCHAR2,
    p_city               IN  VARCHAR2,
    p_address_line       IN  VARCHAR2 DEFAULT NULL,
    p_postal_code        IN  VARCHAR2 DEFAULT NULL,
    p_phone              IN  VARCHAR2 DEFAULT NULL,
    p_email              IN  VARCHAR2 DEFAULT NULL,
    p_timezone_iana      IN  VARCHAR2 DEFAULT 'UTC',
    p_currency_code      IN  VARCHAR2 DEFAULT 'USD',
    p_branch_tier        IN  VARCHAR2 DEFAULT 'CITY_CLINIC',
    p_bed_capacity       IN  NUMBER   DEFAULT 40,
    p_emergency_24x7     IN  VARCHAR2 DEFAULT 'N',
    p_telehealth_enabled IN  VARCHAR2 DEFAULT 'Y',
    p_branch_id          OUT NUMBER
) IS
    v_cnt NUMBER;
BEGIN
    IF UPPER(TRIM(NVL(p_actor_role, 'SUPER_ADMIN'))) <> 'SUPER_ADMIN' THEN
        RAISE_APPLICATION_ERROR(-20601, 'Only Super Admin can manage branches');
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM GBR_COUNTRIES WHERE country_id = p_country_id AND is_active = 'Y';
    IF v_cnt = 0 THEN
        RAISE_APPLICATION_ERROR(-20602, 'Active country not found');
    END IF;

    INSERT INTO GBR_BRANCHES (
        country_id, state_id, city_id, branch_code, branch_name, city, address_line, postal_code,
        phone, email, timezone_iana, currency_code, branch_tier, bed_capacity,
        emergency_24x7, telehealth_enabled, is_headquarters, is_active
    ) VALUES (
        p_country_id, p_state_id, p_city_id, UPPER(TRIM(p_branch_code)), TRIM(p_branch_name), TRIM(p_city),
        TRIM(p_address_line), TRIM(p_postal_code), TRIM(p_phone), TRIM(p_email),
        NVL(TRIM(p_timezone_iana), 'UTC'), UPPER(NVL(TRIM(p_currency_code), 'USD')),
        NVL(TRIM(p_branch_tier), 'CITY_CLINIC'), NVL(p_bed_capacity, 40),
        NVL(TRIM(p_emergency_24x7), 'N'), NVL(TRIM(p_telehealth_enabled), 'Y'), 'N', 'Y'
    ) RETURNING branch_id INTO p_branch_id;
END GBR_CREATE_BRANCH;
/

CREATE OR REPLACE PROCEDURE GBR_UPDATE_BRANCH (
    p_actor_role         IN VARCHAR2 DEFAULT 'SUPER_ADMIN',
    p_branch_id          IN NUMBER,
    p_branch_name        IN VARCHAR2 DEFAULT NULL,
    p_state_id           IN NUMBER   DEFAULT NULL,
    p_city_id            IN NUMBER   DEFAULT NULL,
    p_city               IN VARCHAR2 DEFAULT NULL,
    p_address_line       IN VARCHAR2 DEFAULT NULL,
    p_postal_code        IN VARCHAR2 DEFAULT NULL,
    p_phone              IN VARCHAR2 DEFAULT NULL,
    p_email              IN VARCHAR2 DEFAULT NULL,
    p_timezone_iana      IN VARCHAR2 DEFAULT NULL,
    p_currency_code      IN VARCHAR2 DEFAULT NULL,
    p_branch_tier        IN VARCHAR2 DEFAULT NULL,
    p_bed_capacity       IN NUMBER   DEFAULT NULL,
    p_emergency_24x7     IN VARCHAR2 DEFAULT NULL,
    p_telehealth_enabled IN VARCHAR2 DEFAULT NULL
) IS
BEGIN
    IF UPPER(TRIM(NVL(p_actor_role, 'SUPER_ADMIN'))) <> 'SUPER_ADMIN' THEN
        RAISE_APPLICATION_ERROR(-20601, 'Only Super Admin can manage branches');
    END IF;

    UPDATE GBR_BRANCHES
       SET branch_name        = NVL(TRIM(p_branch_name), branch_name),
           state_id           = NVL(p_state_id, state_id),
           city_id            = NVL(p_city_id, city_id),
           city               = NVL(TRIM(p_city), city),
           address_line       = NVL(TRIM(p_address_line), address_line),
           postal_code        = NVL(TRIM(p_postal_code), postal_code),
           phone              = NVL(TRIM(p_phone), phone),
           email              = NVL(TRIM(p_email), email),
           timezone_iana      = NVL(TRIM(p_timezone_iana), timezone_iana),
           currency_code      = NVL(UPPER(TRIM(p_currency_code)), currency_code),
           branch_tier        = NVL(TRIM(p_branch_tier), branch_tier),
           bed_capacity       = NVL(p_bed_capacity, bed_capacity),
           emergency_24x7     = NVL(TRIM(p_emergency_24x7), emergency_24x7),
           telehealth_enabled = NVL(TRIM(p_telehealth_enabled), telehealth_enabled)
     WHERE branch_id = p_branch_id;

    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20603, 'Branch not found');
    END IF;
END GBR_UPDATE_BRANCH;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_BRANCH (
    p_actor_role IN VARCHAR2 DEFAULT 'SUPER_ADMIN',
    p_branch_id  IN NUMBER
) IS
    v_cnt NUMBER;
BEGIN
    IF UPPER(TRIM(NVL(p_actor_role, 'SUPER_ADMIN'))) <> 'SUPER_ADMIN' THEN
        RAISE_APPLICATION_ERROR(-20601, 'Only Super Admin can manage branches');
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM GBR_BRANCHES WHERE branch_id = p_branch_id;
    IF v_cnt = 0 THEN
        RAISE_APPLICATION_ERROR(-20603, 'Branch not found');
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM GBR_BRANCH_DEPARTMENTS WHERE branch_id = p_branch_id AND is_active = 'Y';
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20604, 'Cannot deactivate branch: active branch departments exist');
    END IF;

    SELECT COUNT(*) INTO v_cnt FROM GBR_DOCTOR_BRANCHES WHERE branch_id = p_branch_id AND is_active = 'Y';
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20605, 'Cannot deactivate branch: active doctor assignments exist');
    END IF;

    UPDATE GBR_BRANCHES SET is_active = 'N' WHERE branch_id = p_branch_id;
END GBR_DEACTIVATE_BRANCH;
/

-- ======================= BRANCH DEPARTMENTS =======================
CREATE OR REPLACE PROCEDURE GBR_UPDATE_BRANCH_DEPT (
    p_branch_dept_id IN NUMBER,
    p_is_specialized IN VARCHAR2 DEFAULT NULL,
    p_local_fee      IN NUMBER   DEFAULT NULL,
    p_is_active      IN VARCHAR2 DEFAULT NULL
) IS
BEGIN
    UPDATE GBR_BRANCH_DEPARTMENTS
       SET is_specialized         = NVL(UPPER(TRIM(p_is_specialized)), is_specialized),
           local_consultation_fee = NVL(p_local_fee, local_consultation_fee),
           is_active              = NVL(UPPER(TRIM(p_is_active)), is_active)
     WHERE branch_dept_id = p_branch_dept_id;

    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20606, 'Branch department not found');
    END IF;
END GBR_UPDATE_BRANCH_DEPT;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_BRANCH_DEPT (
    p_branch_dept_id IN NUMBER
) IS
BEGIN
    UPDATE GBR_BRANCH_DEPARTMENTS SET is_active = 'N' WHERE branch_dept_id = p_branch_dept_id;
    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20606, 'Branch department not found');
    END IF;
END GBR_DEACTIVATE_BRANCH_DEPT;
/

-- ======================= DOCTOR BRANCHES =======================
CREATE OR REPLACE PROCEDURE GBR_UPDATE_DOCTOR_BRANCH (
    p_doc_branch_id IN NUMBER,
    p_is_primary    IN VARCHAR2 DEFAULT NULL,
    p_local_fee     IN NUMBER   DEFAULT NULL,
    p_is_active     IN VARCHAR2 DEFAULT NULL
) IS
    v_doctor_id NUMBER;
BEGIN
    BEGIN
        SELECT doctor_id INTO v_doctor_id FROM GBR_DOCTOR_BRANCHES WHERE doc_branch_id = p_doc_branch_id;
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20607, 'Doctor branch assignment not found');
    END;

    IF UPPER(TRIM(p_is_primary)) = 'Y' THEN
        UPDATE GBR_DOCTOR_BRANCHES
           SET is_primary_branch = 'N'
         WHERE doctor_id = v_doctor_id AND doc_branch_id <> p_doc_branch_id;
    END IF;

    UPDATE GBR_DOCTOR_BRANCHES
       SET is_primary_branch      = NVL(UPPER(TRIM(p_is_primary)), is_primary_branch),
           local_consultation_fee = NVL(p_local_fee, local_consultation_fee),
           is_active              = NVL(UPPER(TRIM(p_is_active)), is_active)
     WHERE doc_branch_id = p_doc_branch_id;
END GBR_UPDATE_DOCTOR_BRANCH;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_DOCTOR_BRANCH (
    p_doc_branch_id IN NUMBER
) IS
BEGIN
    UPDATE GBR_DOCTOR_BRANCHES
       SET is_active = 'N', is_primary_branch = 'N'
     WHERE doc_branch_id = p_doc_branch_id;
    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20607, 'Doctor branch assignment not found');
    END IF;
END GBR_DEACTIVATE_DOCTOR_BRANCH;
/

-- ======================= ORDS HANDLERS (girish_global_api only) =======================
BEGIN
  -- branches/:id
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'branches/:id');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'branches/:id',
      p_method => 'PUT', p_source_type => 'plsql/block',
      p_source => '
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_UPDATE_BRANCH(
        p_actor_role         => APEX_JSON.GET_VARCHAR2(''actor_role''),
        p_branch_id          => TO_NUMBER(:id),
        p_branch_name        => APEX_JSON.GET_VARCHAR2(''branch_name''),
        p_state_id           => APEX_JSON.GET_NUMBER(''state_id''),
        p_city_id            => APEX_JSON.GET_NUMBER(''city_id''),
        p_city               => APEX_JSON.GET_VARCHAR2(''city''),
        p_address_line       => APEX_JSON.GET_VARCHAR2(''address_line''),
        p_postal_code        => APEX_JSON.GET_VARCHAR2(''postal_code''),
        p_phone              => APEX_JSON.GET_VARCHAR2(''phone''),
        p_email              => APEX_JSON.GET_VARCHAR2(''email''),
        p_timezone_iana      => APEX_JSON.GET_VARCHAR2(''timezone_iana''),
        p_currency_code      => APEX_JSON.GET_VARCHAR2(''currency_code''),
        p_branch_tier        => APEX_JSON.GET_VARCHAR2(''branch_tier''),
        p_bed_capacity       => APEX_JSON.GET_NUMBER(''bed_capacity''),
        p_emergency_24x7     => APEX_JSON.GET_VARCHAR2(''emergency_24x7''),
        p_telehealth_enabled => APEX_JSON.GET_VARCHAR2(''telehealth_enabled'')
    );
    COMMIT;
    HTP.P(''{"status":"success","branch_id":'' || :id || '',"message":"Branch updated"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'branches/:id',
      p_method => 'DELETE', p_source_type => 'plsql/block',
      p_source => '
BEGIN
    GBR_DEACTIVATE_BRANCH(p_actor_role => :actor_role, p_branch_id => TO_NUMBER(:id));
    COMMIT;
    HTP.P(''{"status":"success","branch_id":'' || :id || '',"message":"Branch deactivated"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  -- branch-departments/:id
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'branch-departments/:id');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'branch-departments/:id',
      p_method => 'PUT', p_source_type => 'plsql/block',
      p_source => '
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_UPDATE_BRANCH_DEPT(
        p_branch_dept_id => TO_NUMBER(:id),
        p_is_specialized => APEX_JSON.GET_VARCHAR2(''is_specialized''),
        p_local_fee      => APEX_JSON.GET_NUMBER(''local_consultation_fee''),
        p_is_active      => APEX_JSON.GET_VARCHAR2(''is_active'')
    );
    COMMIT;
    HTP.P(''{"status":"success","branch_dept_id":'' || :id || '',"message":"Branch department updated"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'branch-departments/:id',
      p_method => 'DELETE', p_source_type => 'plsql/block',
      p_source => '
BEGIN
    GBR_DEACTIVATE_BRANCH_DEPT(p_branch_dept_id => TO_NUMBER(:id));
    COMMIT;
    HTP.P(''{"status":"success","branch_dept_id":'' || :id || '',"message":"Branch department deactivated"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  -- doctor-branches/:id
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'doctor-branches/:id');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'doctor-branches/:id',
      p_method => 'PUT', p_source_type => 'plsql/block',
      p_source => '
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_UPDATE_DOCTOR_BRANCH(
        p_doc_branch_id => TO_NUMBER(:id),
        p_is_primary    => APEX_JSON.GET_VARCHAR2(''is_primary_branch''),
        p_local_fee     => APEX_JSON.GET_NUMBER(''local_consultation_fee''),
        p_is_active     => APEX_JSON.GET_VARCHAR2(''is_active'')
    );
    COMMIT;
    HTP.P(''{"status":"success","doc_branch_id":'' || :id || '',"message":"Doctor branch updated"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api', p_pattern => 'doctor-branches/:id',
      p_method => 'DELETE', p_source_type => 'plsql/block',
      p_source => '
BEGIN
    GBR_DEACTIVATE_DOCTOR_BRANCH(p_doc_branch_id => TO_NUMBER(:id));
    COMMIT;
    HTP.P(''{"status":"success","doc_branch_id":'' || :id || '',"message":"Doctor branch deactivated"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  COMMIT;
END;
/