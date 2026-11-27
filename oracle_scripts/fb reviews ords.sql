-- 22_fb_reviews_ords.sql  (adds feedback/* to the existing girish_opd_api module; nothing existing is redefined)
SET DEFINE OFF;
BEGIN
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_opd_api', p_pattern => 'feedback/doctor-ratings',
      p_priority => 0, p_etag_type => 'HASH', p_etag_query => NULL, p_comments => NULL);
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_opd_api', p_pattern => 'feedback/doctor-ratings',
      p_method => 'GET', p_source_type => 'json/collection', p_items_per_page => 0,
      p_mimes_allowed => '', p_comments => NULL, p_source => '
SELECT d.doctor_id, d.first_name, d.last_name, d.specialization,
       NVL(r.review_count, 0) AS review_count,
       NVL(r.avg_rating, 0)   AS avg_rating
FROM GIRISH_DOCTORS d
LEFT JOIN GIRISH_FB_DOCTOR_RATING_V r ON r.doctor_id = d.doctor_id
WHERE d.is_active = ''Y''
ORDER BY NVL(r.avg_rating, 0) DESC, NVL(r.review_count, 0) DESC, d.doctor_id');

  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_opd_api', p_pattern => 'feedback/doctors/:doctor_id/rating',
      p_priority => 0, p_etag_type => 'HASH', p_etag_query => NULL, p_comments => NULL);
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_opd_api', p_pattern => 'feedback/doctors/:doctor_id/rating',
      p_method => 'GET', p_source_type => 'json/collection', p_items_per_page => 0,
      p_mimes_allowed => '', p_comments => NULL, p_source => '
SELECT d.doctor_id,
       NVL(r.review_count, 0) AS review_count,
       NVL(r.avg_rating, 0)   AS avg_rating
FROM GIRISH_DOCTORS d
LEFT JOIN GIRISH_FB_DOCTOR_RATING_V r ON r.doctor_id = d.doctor_id
WHERE d.doctor_id = :doctor_id');

  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_opd_api', p_pattern => 'feedback/doctors/:doctor_id/reviews',
      p_priority => 0, p_etag_type => 'HASH', p_etag_query => NULL, p_comments => NULL);
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_opd_api', p_pattern => 'feedback/doctors/:doctor_id/reviews',
      p_method => 'GET', p_source_type => 'json/collection', p_items_per_page => 0,
      p_mimes_allowed => '', p_comments => NULL, p_source => '
SELECT fr.review_id, fr.appointment_id, fr.rating, fr.comment_text,
       p.first_name || '' '' || SUBSTR(p.last_name, 1, 1) || ''.'' AS patient_name,
       fr.created_on
FROM GIRISH_FB_REVIEWS fr
JOIN GIRISH_PATIENTS p ON p.patient_id = fr.patient_id
WHERE fr.doctor_id = :doctor_id AND fr.is_visible = ''Y''
ORDER BY fr.created_on DESC, fr.review_id DESC');

  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_opd_api', p_pattern => 'feedback/patients/:patient_id/reviews',
      p_priority => 0, p_etag_type => 'HASH', p_etag_query => NULL, p_comments => NULL);
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_opd_api', p_pattern => 'feedback/patients/:patient_id/reviews',
      p_method => 'GET', p_source_type => 'json/collection', p_items_per_page => 0,
      p_mimes_allowed => '', p_comments => NULL, p_source => '
SELECT fr.review_id, fr.appointment_id, fr.doctor_id,
       d.first_name || '' '' || d.last_name AS doctor_name,
       fr.rating, fr.comment_text, fr.is_visible, fr.created_on, fr.updated_on
FROM GIRISH_FB_REVIEWS fr
JOIN GIRISH_DOCTORS d ON d.doctor_id = fr.doctor_id
WHERE fr.patient_id = :patient_id
ORDER BY fr.created_on DESC, fr.review_id DESC');

  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_opd_api', p_pattern => 'feedback/reviews',
      p_priority => 0, p_etag_type => 'HASH', p_etag_query => NULL, p_comments => NULL);
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_opd_api', p_pattern => 'feedback/reviews',
      p_method => 'GET', p_source_type => 'json/collection', p_items_per_page => 0,
      p_mimes_allowed => '', p_comments => NULL, p_source => '
SELECT fr.review_id, fr.appointment_id, fr.patient_id,
       p.first_name || '' '' || p.last_name AS patient_name,
       fr.doctor_id,
       d.first_name || '' '' || d.last_name AS doctor_name,
       fr.rating, fr.comment_text, fr.is_visible, fr.created_on
FROM GIRISH_FB_REVIEWS fr
JOIN GIRISH_PATIENTS p ON p.patient_id = fr.patient_id
JOIN GIRISH_DOCTORS  d ON d.doctor_id  = fr.doctor_id
ORDER BY fr.created_on DESC, fr.review_id DESC');
  COMMIT;
END;
/