-- =====================================================================
-- 23_fb_reviews_ords_mutations.sql
-- PURPOSE :
--   Add missing ORDS mutation handlers for doctor feedback & reviews on
--   module girish_opd_api so ALL feedback operations (reads + writes)
--   work directly through ORDS as well as through OIC (HOSPITAL_FEEDBACK_API):
--     1) POST feedback/reviews                 -> GIRISH_FB_SUBMIT_REVIEW
--     2) PUT  feedback/reviews/:review_id      -> GIRISH_FB_UPDATE_REVIEW
--     3) POST feedback/reviews/:review_id/visibility -> GIRISH_FB_SET_VISIBILITY
--
-- SAFE / ADDITIVE ONLY :
--   - Does NOT modify GIRISH_FB_REVIEWS, GIRISH_FB_DOCTOR_RATING_V, or any
--     existing tables or procedures.
--   - Does NOT call ORDS.DEFINE_TEMPLATE on existing pattern 'feedback/reviews',
--     preserving the existing GET feedback/reviews handler intact.
--   - Only adds new ORDS handlers/templates for the missing mutation routes.
--
-- RUN AS  : NOV_2026_BATCH in Oracle APEX SQL Workshop (Run Script / F5)
-- =====================================================================
SET DEFINE OFF;

BEGIN
  -- 1. POST feedback/reviews (patient submits review for a COMPLETED appointment)
  --    Note: Template 'feedback/reviews' already exists with GET handler;
  --    calling ONLY ORDS.DEFINE_HANDLER preserves the existing GET handler.
  ORDS.DEFINE_HANDLER(
      p_module_name    => 'girish_opd_api',
      p_pattern        => 'feedback/reviews',
      p_method         => 'POST',
      p_source_type    => 'plsql/block',
      p_items_per_page => 0,
      p_mimes_allowed  => '',
      p_comments       => 'Submit patient feedback review for a completed appointment',
      p_source         => '
DECLARE
    v_appointment_id NUMBER;
    v_patient_id     NUMBER;
    v_rating         NUMBER;
    v_comment        VARCHAR2(4000);
    v_review_id      NUMBER;
    v_err_msg        VARCHAR2(4000);
BEGIN
    APEX_JSON.PARSE(:body_text);
    v_appointment_id := APEX_JSON.GET_NUMBER(''appointment_id'');
    v_patient_id     := APEX_JSON.GET_NUMBER(''patient_id'');
    v_rating         := APEX_JSON.GET_NUMBER(''rating'');
    v_comment        := NVL(APEX_JSON.GET_VARCHAR2(''comment''), APEX_JSON.GET_VARCHAR2(''comment_text''));

    GIRISH_FB_SUBMIT_REVIEW(
        P_APPOINTMENT_ID => v_appointment_id,
        P_PATIENT_ID     => v_patient_id,
        P_RATING         => v_rating,
        P_COMMENT        => v_comment,
        X_REVIEW_ID      => v_review_id
    );

    HTP.P(''{"status":"success","message":"Review submitted successfully","review_id":'' || v_review_id || ''}'' );
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        v_err_msg := REGEXP_REPLACE(SQLERRM, ''^ORA-[0-9]+:[[:space:]]*'', '''');
        v_err_msg := REPLACE(REPLACE(REPLACE(v_err_msg, ''\'', ''\\''), ''"'', ''\"''), CHR(10), '' '');
        HTP.P(''{"status":"error","message":"'' || v_err_msg || ''"}'');
END;');

  -- 2. PUT feedback/reviews/:review_id (patient edits their existing review)
  ORDS.DEFINE_TEMPLATE(
      p_module_name => 'girish_opd_api',
      p_pattern     => 'feedback/reviews/:review_id',
      p_priority    => 0,
      p_etag_type   => 'HASH',
      p_etag_query  => NULL,
      p_comments    => 'Update an existing patient feedback review');

  ORDS.DEFINE_HANDLER(
      p_module_name    => 'girish_opd_api',
      p_pattern        => 'feedback/reviews/:review_id',
      p_method         => 'PUT',
      p_source_type    => 'plsql/block',
      p_items_per_page => 0,
      p_mimes_allowed  => '',
      p_comments       => 'Update rating/comment on an existing review owned by patient',
      p_source         => '
DECLARE
    v_review_id  NUMBER;
    v_patient_id NUMBER;
    v_rating     NUMBER;
    v_comment    VARCHAR2(4000);
    v_err_msg    VARCHAR2(4000);
BEGIN
    v_review_id := TO_NUMBER(:review_id);
    APEX_JSON.PARSE(:body_text);
    v_patient_id := APEX_JSON.GET_NUMBER(''patient_id'');
    v_rating     := APEX_JSON.GET_NUMBER(''rating'');
    v_comment    := NVL(APEX_JSON.GET_VARCHAR2(''comment''), APEX_JSON.GET_VARCHAR2(''comment_text''));

    IF v_patient_id IS NULL THEN
        RAISE_APPLICATION_ERROR(-20301, ''patient_id is required'');
    END IF;

    GIRISH_FB_UPDATE_REVIEW(
        P_REVIEW_ID  => v_review_id,
        P_PATIENT_ID => v_patient_id,
        P_RATING     => v_rating,
        P_COMMENT    => v_comment
    );

    HTP.P(''{"status":"success","message":"Review updated successfully"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        v_err_msg := REGEXP_REPLACE(SQLERRM, ''^ORA-[0-9]+:[[:space:]]*'', '''');
        v_err_msg := REPLACE(REPLACE(REPLACE(v_err_msg, ''\'', ''\\''), ''"'', ''\"''), CHR(10), '' '');
        HTP.P(''{"status":"error","message":"'' || v_err_msg || ''"}'');
END;');

  -- 3. POST feedback/reviews/:review_id/visibility (admin hide/show review)
  ORDS.DEFINE_TEMPLATE(
      p_module_name => 'girish_opd_api',
      p_pattern     => 'feedback/reviews/:review_id/visibility',
      p_priority    => 0,
      p_etag_type   => 'HASH',
      p_etag_query  => NULL,
      p_comments    => 'Toggle visibility (Y/N) of a patient feedback review');

  ORDS.DEFINE_HANDLER(
      p_module_name    => 'girish_opd_api',
      p_pattern        => 'feedback/reviews/:review_id/visibility',
      p_method         => 'POST',
      p_source_type    => 'plsql/block',
      p_items_per_page => 0,
      p_mimes_allowed  => '',
      p_comments       => 'Admin moderation handler to show (Y) or hide (N) a review',
      p_source         => '
DECLARE
    v_review_id  NUMBER;
    v_is_visible VARCHAR2(10);
    v_err_msg    VARCHAR2(4000);
BEGIN
    v_review_id := TO_NUMBER(:review_id);
    APEX_JSON.PARSE(:body_text);
    v_is_visible := UPPER(TRIM(APEX_JSON.GET_VARCHAR2(''is_visible'')));

    GIRISH_FB_SET_VISIBILITY(
        P_REVIEW_ID  => v_review_id,
        P_IS_VISIBLE => v_is_visible
    );

    HTP.P(''{"status":"success","message":"Review visibility updated","is_visible":"'' || v_is_visible || ''"}'');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        v_err_msg := REGEXP_REPLACE(SQLERRM, ''^ORA-[0-9]+:[[:space:]]*'', '''');
        v_err_msg := REPLACE(REPLACE(REPLACE(v_err_msg, ''\'', ''\\''), ''"'', ''\"''), CHR(10), '' '');
        HTP.P(''{"status":"error","message":"'' || v_err_msg || ''"}'');
END;');

  COMMIT;
END;
/

-- Verification: confirm all feedback/* ORDS templates and handlers are registered
SELECT t.uri_template, h.method
FROM user_ords_modules m
JOIN user_ords_templates t ON t.module_id = m.id
JOIN user_ords_handlers h ON h.template_id = t.id
WHERE m.name = 'girish_opd_api'
  AND t.uri_template LIKE 'feedback/%'
ORDER BY t.uri_template, h.method;
