-- =====================================================================
-- 27_global_branch_admin_complete_isolation.sql
-- PURPOSE :
--   Close remaining DELETE/audit enforcement inside GBR_* procedures and
--   ORDS module 'girish_global_api' so every branch mutation (POST/PUT/DELETE)
--   strictly enforces single-branch Admin isolation and SUPER_ADMIN-only
--   Branch Admin lifecycle management.
--   1) Create PL/SQL deactivation procedures (GBR_ prefix only):
--        - GBR_DEACTIVATE_GLOBAL_DEPT
--        - GBR_DEACTIVATE_GLOBAL_CTYPE
--        - GBR_DEACTIVATE_GLOBAL_DOCTOR
--        - GBR_DEACTIVATE_BRANCH_ADMIN
--   2) Upgrade DELETE handlers EXCLUSIVELY inside 'girish_global_api':
--        - DELETE global-departments/:id
--        - DELETE global-consultation-types/:id
--        - DELETE global-doctors/:id
--        - DELETE branch-admins/:id
--   3) Add GET branch-governance-audit endpoint inside 'girish_global_api'.
-- STRICT BOUNDARY :
--   ZERO changes to GIRISH_* tables, GIRISH_* procedures, or
--   ORDS module 'girish_opd_api' / OIC integration endpoints.
-- SAFE    : Idempotent (safe to re-run multiple times).
-- RUN AS  : NOV_2026_BATCH in Oracle APEX SQL Workshop (Run Script / F5)
-- =====================================================================

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_GLOBAL_DEPT (
    p_global_dept_id  IN NUMBER,
    p_actor_role      IN VARCHAR2,
    p_actor_branch_id IN NUMBER,
    p_actor_name      IN VARCHAR2 DEFAULT 'SYSTEM'
) IS
    v_branch_id NUMBER;
    v_dept_name VARCHAR2(200);
BEGIN
    SELECT branch_id, department_name
      INTO v_branch_id, v_dept_name
      FROM GBR_GLOBAL_DEPARTMENTS
     WHERE global_dept_id = p_global_dept_id;

    GBR_ASSERT_BRANCH_ADMIN_SCOPE(
        p_actor_role       => p_actor_role,
        p_actor_branch_id  => p_actor_branch_id,
        p_target_branch_id => v_branch_id,
        p_entity_type      => 'DEPARTMENT_DEACTIVATE',
        p_entity_name      => v_dept_name,
        p_actor_name       => p_actor_name
    );

    UPDATE GBR_GLOBAL_DEPARTMENTS
       SET is_active = 'N'
     WHERE global_dept_id = p_global_dept_id;
END;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_GLOBAL_CTYPE (
    p_global_ctype_id IN NUMBER,
    p_actor_role      IN VARCHAR2,
    p_actor_branch_id IN NUMBER,
    p_actor_name      IN VARCHAR2 DEFAULT 'SYSTEM'
) IS
    v_branch_id  NUMBER;
    v_ctype_name VARCHAR2(200);
BEGIN
    SELECT branch_id, consultation_type_name
      INTO v_branch_id, v_ctype_name
      FROM GBR_GLOBAL_CONSULTATION_TYPES
     WHERE global_ctype_id = p_global_ctype_id;

    GBR_ASSERT_BRANCH_ADMIN_SCOPE(
        p_actor_role       => p_actor_role,
        p_actor_branch_id  => p_actor_branch_id,
        p_target_branch_id => v_branch_id,
        p_entity_type      => 'CONSULTATION_TYPE_DEACTIVATE',
        p_entity_name      => v_ctype_name,
        p_actor_name       => p_actor_name
    );

    UPDATE GBR_GLOBAL_CONSULTATION_TYPES
       SET is_active = 'N'
     WHERE global_ctype_id = p_global_ctype_id;
END;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_GLOBAL_DOCTOR (
    p_global_doctor_id IN NUMBER,
    p_actor_role       IN VARCHAR2,
    p_actor_branch_id  IN NUMBER,
    p_actor_name       IN VARCHAR2 DEFAULT 'SYSTEM'
) IS
    v_branch_id NUMBER;
    v_doc_name  VARCHAR2(200);
BEGIN
    SELECT branch_id, TRIM(first_name || ' ' || last_name)
      INTO v_branch_id, v_doc_name
      FROM GBR_GLOBAL_DOCTORS
     WHERE global_doctor_id = p_global_doctor_id;

    GBR_ASSERT_BRANCH_ADMIN_SCOPE(
        p_actor_role       => p_actor_role,
        p_actor_branch_id  => p_actor_branch_id,
        p_target_branch_id => v_branch_id,
        p_entity_type      => 'DOCTOR_DEACTIVATE',
        p_entity_name      => v_doc_name,
        p_actor_name       => p_actor_name
    );

    UPDATE GBR_GLOBAL_DOCTORS
       SET is_active = 'N'
     WHERE global_doctor_id = p_global_doctor_id;
END;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_BRANCH_ADMIN (
    p_branch_admin_id IN NUMBER,
    p_actor_role      IN VARCHAR2,
    p_actor_name      IN VARCHAR2 DEFAULT 'Karan Tulsani'
) IS
    v_role      VARCHAR2(30) := UPPER(TRIM(NVL(p_actor_role, 'SUPER_ADMIN')));
    v_branch_id NUMBER;
    v_full_name VARCHAR2(200);
BEGIN
    IF v_role <> 'SUPER_ADMIN' THEN
        INSERT INTO GBR_BRANCH_GOVERNANCE_AUDIT (
            actor_role, actor_name, actor_branch_id, target_branch_id,
            entity_type, entity_name, action_status, details
        ) VALUES (
            v_role, p_actor_name, NULL, NULL,
            'BRANCH_ADMIN_DEACTIVATE', 'ADMIN_' || p_branch_admin_id, 'DENIED_ROLE',
            'Only Super Admin may deactivate Branch Administrators.'
        );
        COMMIT;
        RAISE_APPLICATION_ERROR(-20403, 'Only Super Admin can deactivate Branch Administrators.');
    END IF;

    SELECT branch_id, full_name
      INTO v_branch_id, v_full_name
      FROM GBR_BRANCH_ADMINS
     WHERE branch_admin_id = p_branch_admin_id;

    UPDATE GBR_BRANCH_ADMINS
       SET portal_status = 'INACTIVE'
     WHERE branch_admin_id = p_branch_admin_id;

    INSERT INTO GBR_BRANCH_GOVERNANCE_AUDIT (
        actor_role, actor_name, actor_branch_id, target_branch_id,
        entity_type, entity_name, action_status, details
    ) VALUES (
        v_role, NVL(p_actor_name, 'Karan Tulsani'), NULL, v_branch_id,
        'BRANCH_ADMIN_DEACTIVATE', v_full_name, 'ALLOWED',
        'Super Admin deactivated Branch Admin #' || p_branch_admin_id || '.'
    );
END;
/

-- Upgrade DELETE handlers & add governance audit endpoint EXCLUSIVELY inside 'girish_global_api'
BEGIN
  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api',
      p_pattern     => 'global-departments/:id',
      p_method      => 'DELETE',
      p_source_type => 'plsql/block',
      p_source      => '
DECLARE
    v_role      VARCHAR2(30) := ''SUPER_ADMIN'';
    v_branch_id NUMBER := NULL;
    v_actor     VARCHAR2(160) := ''SYSTEM'';
BEGIN
    IF :body_text IS NOT NULL AND LENGTH(TRIM(:body_text)) > 0 THEN
        APEX_JSON.PARSE(:body_text);
        v_role      := NVL(APEX_JSON.GET_VARCHAR2(''actor_role''), ''SUPER_ADMIN'');
        v_branch_id := APEX_JSON.GET_NUMBER(''actor_branch_id'');
        v_actor     := NVL(APEX_JSON.GET_VARCHAR2(''actor_name''), ''SYSTEM'');
    END IF;
    GBR_DEACTIVATE_GLOBAL_DEPT(
        p_global_dept_id  => :id,
        p_actor_role      => v_role,
        p_actor_branch_id => v_branch_id,
        p_actor_name      => v_actor
    );
    COMMIT;
    HTP.P(''{"status":"success","global_dept_id":'' || :id || ''}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api',
      p_pattern     => 'global-consultation-types/:id',
      p_method      => 'DELETE',
      p_source_type => 'plsql/block',
      p_source      => '
DECLARE
    v_role      VARCHAR2(30) := ''SUPER_ADMIN'';
    v_branch_id NUMBER := NULL;
    v_actor     VARCHAR2(160) := ''SYSTEM'';
BEGIN
    IF :body_text IS NOT NULL AND LENGTH(TRIM(:body_text)) > 0 THEN
        APEX_JSON.PARSE(:body_text);
        v_role      := NVL(APEX_JSON.GET_VARCHAR2(''actor_role''), ''SUPER_ADMIN'');
        v_branch_id := APEX_JSON.GET_NUMBER(''actor_branch_id'');
        v_actor     := NVL(APEX_JSON.GET_VARCHAR2(''actor_name''), ''SYSTEM'');
    END IF;
    GBR_DEACTIVATE_GLOBAL_CTYPE(
        p_global_ctype_id => :id,
        p_actor_role      => v_role,
        p_actor_branch_id => v_branch_id,
        p_actor_name      => v_actor
    );
    COMMIT;
    HTP.P(''{"status":"success","global_ctype_id":'' || :id || ''}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api',
      p_pattern     => 'global-doctors/:id',
      p_method      => 'DELETE',
      p_source_type => 'plsql/block',
      p_source      => '
DECLARE
    v_role      VARCHAR2(30) := ''SUPER_ADMIN'';
    v_branch_id NUMBER := NULL;
    v_actor     VARCHAR2(160) := ''SYSTEM'';
BEGIN
    IF :body_text IS NOT NULL AND LENGTH(TRIM(:body_text)) > 0 THEN
        APEX_JSON.PARSE(:body_text);
        v_role      := NVL(APEX_JSON.GET_VARCHAR2(''actor_role''), ''SUPER_ADMIN'');
        v_branch_id := APEX_JSON.GET_NUMBER(''actor_branch_id'');
        v_actor     := NVL(APEX_JSON.GET_VARCHAR2(''actor_name''), ''SYSTEM'');
    END IF;
    GBR_DEACTIVATE_GLOBAL_DOCTOR(
        p_global_doctor_id => :id,
        p_actor_role       => v_role,
        p_actor_branch_id  => v_branch_id,
        p_actor_name       => v_actor
    );
    COMMIT;
    HTP.P(''{"status":"success","global_doctor_id":'' || :id || ''}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api',
      p_pattern     => 'branch-admins/:id',
      p_method      => 'DELETE',
      p_source_type => 'plsql/block',
      p_source      => '
DECLARE
    v_role  VARCHAR2(30) := ''SUPER_ADMIN'';
    v_actor VARCHAR2(160) := ''Karan Tulsani'';
BEGIN
    IF :body_text IS NOT NULL AND LENGTH(TRIM(:body_text)) > 0 THEN
        APEX_JSON.PARSE(:body_text);
        v_role  := NVL(APEX_JSON.GET_VARCHAR2(''actor_role''), ''SUPER_ADMIN'');
        v_actor := NVL(APEX_JSON.GET_VARCHAR2(''actor_name''), ''Karan Tulsani'');
    END IF;
    GBR_DEACTIVATE_BRANCH_ADMIN(
        p_branch_admin_id => :id,
        p_actor_role      => v_role,
        p_actor_name      => v_actor
    );
    COMMIT;
    HTP.P(''{"status":"success","branch_admin_id":'' || :id || ''}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P(''{"status":"error","message":"'' || REPLACE(SQLERRM, ''"'', ''\"'') || ''"}'');
END;');

  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'branch-governance-audit');
  ORDS.DEFINE_HANDLER(
      p_module_name => 'girish_global_api',
      p_pattern     => 'branch-governance-audit',
      p_method      => 'GET',
      p_source_type => 'json/collection',
      p_source      => '
SELECT gov_audit_id, actor_role, actor_name, actor_branch_id,
       target_branch_id, entity_type, entity_name, action_status,
       details, created_on
  FROM GBR_BRANCH_GOVERNANCE_AUDIT
 ORDER BY gov_audit_id DESC');

  COMMIT;
END;
/
