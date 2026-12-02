-- 28: Geo procedures (GBR_ only) + PUT/DELETE ORDS handlers in girish_global_api
-- Zero changes to GIRISH_* objects, girish_opd_api, or existing POST handlers.

CREATE OR REPLACE PROCEDURE GBR_GEO_ASSERT_ROLE (p_actor_role IN VARCHAR2) IS
BEGIN
    IF UPPER(TRIM(NVL(p_actor_role, 'SUPER_ADMIN'))) <> 'SUPER_ADMIN' THEN
        RAISE_APPLICATION_ERROR(-20403, 'Access denied: only Super Admin can manage countries, states and cities.');
    END IF;
END;
/

-- ---------- COUNTRIES ----------
CREATE OR REPLACE PROCEDURE GBR_CREATE_COUNTRY (
    p_country_code     IN  VARCHAR2,
    p_country_name     IN  VARCHAR2,
    p_currency_code    IN  VARCHAR2,
    p_currency_symbol  IN  VARCHAR2 DEFAULT NULL,
    p_phone_dial_code  IN  VARCHAR2 DEFAULT NULL,
    p_default_timezone IN  VARCHAR2 DEFAULT NULL,
    p_fx_rate_to_inr   IN  NUMBER   DEFAULT NULL,
    p_actor_role       IN  VARCHAR2 DEFAULT 'SUPER_ADMIN',
    o_country_id       OUT NUMBER
) IS
    v_code VARCHAR2(10) := UPPER(TRIM(p_country_code));
    v_curr VARCHAR2(10) := UPPER(TRIM(p_currency_code));
    v_cnt  NUMBER;
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    IF v_code IS NULL OR TRIM(p_country_name) IS NULL OR v_curr IS NULL THEN
        RAISE_APPLICATION_ERROR(-20610, 'country_code, country_name and currency_code are required.');
    END IF;
    IF p_fx_rate_to_inr IS NOT NULL AND p_fx_rate_to_inr <= 0 THEN
        RAISE_APPLICATION_ERROR(-20611, 'fx_rate_to_inr must be greater than 0.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_COUNTRIES WHERE country_code = v_code;
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20612, 'Country code ' || v_code || ' already exists.');
    END IF;

    INSERT INTO GBR_COUNTRIES (country_code, country_name, currency_code, currency_symbol,
                               phone_dial_code, default_timezone, fx_rate_to_inr, is_active)
    VALUES (v_code, TRIM(p_country_name), v_curr, NVL(TRIM(p_currency_symbol), v_curr),
            NVL(TRIM(p_phone_dial_code), '+1'), NVL(TRIM(p_default_timezone), 'UTC'),
            NVL(p_fx_rate_to_inr, 1), 'Y')
    RETURNING country_id INTO o_country_id;
    COMMIT;
END;
/

CREATE OR REPLACE PROCEDURE GBR_UPDATE_COUNTRY (
    p_country_id       IN NUMBER,
    p_country_name     IN VARCHAR2 DEFAULT NULL,
    p_currency_code    IN VARCHAR2 DEFAULT NULL,
    p_currency_symbol  IN VARCHAR2 DEFAULT NULL,
    p_phone_dial_code  IN VARCHAR2 DEFAULT NULL,
    p_default_timezone IN VARCHAR2 DEFAULT NULL,
    p_fx_rate_to_inr   IN NUMBER   DEFAULT NULL,
    p_actor_role       IN VARCHAR2 DEFAULT 'SUPER_ADMIN'
) IS
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    IF p_fx_rate_to_inr IS NOT NULL AND p_fx_rate_to_inr <= 0 THEN
        RAISE_APPLICATION_ERROR(-20611, 'fx_rate_to_inr must be greater than 0.');
    END IF;
    UPDATE GBR_COUNTRIES
       SET country_name     = NVL(TRIM(p_country_name), country_name),
           currency_code    = NVL(UPPER(TRIM(p_currency_code)), currency_code),
           currency_symbol  = NVL(TRIM(p_currency_symbol), currency_symbol),
           phone_dial_code  = NVL(TRIM(p_phone_dial_code), phone_dial_code),
           default_timezone = NVL(TRIM(p_default_timezone), default_timezone),
           fx_rate_to_inr   = NVL(p_fx_rate_to_inr, fx_rate_to_inr)
     WHERE country_id = p_country_id;
    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20613, 'Country not found.');
    END IF;
    COMMIT;
END;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_COUNTRY (
    p_country_id IN NUMBER,
    p_actor_role IN VARCHAR2 DEFAULT 'SUPER_ADMIN'
) IS
    v_cnt NUMBER;
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    SELECT COUNT(*) INTO v_cnt FROM GBR_COUNTRIES WHERE country_id = p_country_id;
    IF v_cnt = 0 THEN
        RAISE_APPLICATION_ERROR(-20613, 'Country not found.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_BRANCHES WHERE country_id = p_country_id AND is_active = 'Y';
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20614, 'Cannot deactivate: country still has active branches.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_STATES WHERE country_id = p_country_id AND is_active = 'Y';
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20614, 'Cannot deactivate: country still has active states.');
    END IF;
    UPDATE GBR_COUNTRIES SET is_active = 'N' WHERE country_id = p_country_id;
    COMMIT;
END;
/

-- ---------- STATES ----------
CREATE OR REPLACE PROCEDURE GBR_CREATE_STATE (
    p_country_id IN  NUMBER,
    p_state_code IN  VARCHAR2,
    p_state_name IN  VARCHAR2,
    p_actor_role IN  VARCHAR2 DEFAULT 'SUPER_ADMIN',
    o_state_id   OUT NUMBER
) IS
    v_code VARCHAR2(20) := UPPER(TRIM(p_state_code));
    v_cnt  NUMBER;
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    IF p_country_id IS NULL OR v_code IS NULL OR TRIM(p_state_name) IS NULL THEN
        RAISE_APPLICATION_ERROR(-20610, 'country_id, state_code and state_name are required.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_COUNTRIES WHERE country_id = p_country_id AND is_active = 'Y';
    IF v_cnt = 0 THEN
        RAISE_APPLICATION_ERROR(-20615, 'Active country not found.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_STATES WHERE country_id = p_country_id AND state_code = v_code;
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20612, 'State code ' || v_code || ' already exists in this country.');
    END IF;
    INSERT INTO GBR_STATES (country_id, state_code, state_name, is_active)
    VALUES (p_country_id, v_code, TRIM(p_state_name), 'Y')
    RETURNING state_id INTO o_state_id;
    COMMIT;
END;
/

CREATE OR REPLACE PROCEDURE GBR_UPDATE_STATE (
    p_state_id   IN NUMBER,
    p_state_name IN VARCHAR2,
    p_actor_role IN VARCHAR2 DEFAULT 'SUPER_ADMIN'
) IS
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    UPDATE GBR_STATES SET state_name = NVL(TRIM(p_state_name), state_name)
     WHERE state_id = p_state_id;
    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20616, 'State not found.');
    END IF;
    COMMIT;
END;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_STATE (
    p_state_id   IN NUMBER,
    p_actor_role IN VARCHAR2 DEFAULT 'SUPER_ADMIN'
) IS
    v_cnt NUMBER;
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    SELECT COUNT(*) INTO v_cnt FROM GBR_STATES WHERE state_id = p_state_id;
    IF v_cnt = 0 THEN
        RAISE_APPLICATION_ERROR(-20616, 'State not found.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_BRANCHES WHERE state_id = p_state_id AND is_active = 'Y';
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20614, 'Cannot deactivate: state still has active branches.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_CITIES WHERE state_id = p_state_id AND is_active = 'Y';
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20614, 'Cannot deactivate: state still has active cities.');
    END IF;
    UPDATE GBR_STATES SET is_active = 'N' WHERE state_id = p_state_id;
    COMMIT;
END;
/

-- ---------- CITIES ----------
CREATE OR REPLACE PROCEDURE GBR_CREATE_CITY (
    p_state_id      IN  NUMBER,
    p_country_id    IN  NUMBER   DEFAULT NULL,
    p_city_code     IN  VARCHAR2,
    p_city_name     IN  VARCHAR2,
    p_timezone_iana IN  VARCHAR2 DEFAULT NULL,
    p_actor_role    IN  VARCHAR2 DEFAULT 'SUPER_ADMIN',
    o_city_id       OUT NUMBER
) IS
    v_code    VARCHAR2(20) := UPPER(TRIM(p_city_code));
    v_country NUMBER;
    v_cnt     NUMBER;
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    IF p_state_id IS NULL OR v_code IS NULL OR TRIM(p_city_name) IS NULL THEN
        RAISE_APPLICATION_ERROR(-20610, 'state_id, city_code and city_name are required.');
    END IF;
    BEGIN
        SELECT country_id INTO v_country FROM GBR_STATES WHERE state_id = p_state_id AND is_active = 'Y';
    EXCEPTION
        WHEN NO_DATA_FOUND THEN
            RAISE_APPLICATION_ERROR(-20616, 'Active state not found.');
    END;
    IF p_country_id IS NOT NULL AND p_country_id <> v_country THEN
        RAISE_APPLICATION_ERROR(-20617, 'State does not belong to the given country.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_CITIES WHERE state_id = p_state_id AND city_code = v_code;
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20612, 'City code ' || v_code || ' already exists in this state.');
    END IF;
    INSERT INTO GBR_CITIES (state_id, country_id, city_code, city_name, timezone_iana, is_active)
    VALUES (p_state_id, v_country, v_code, TRIM(p_city_name), NVL(TRIM(p_timezone_iana), 'UTC'), 'Y')
    RETURNING city_id INTO o_city_id;
    COMMIT;
END;
/

CREATE OR REPLACE PROCEDURE GBR_UPDATE_CITY (
    p_city_id       IN NUMBER,
    p_city_name     IN VARCHAR2 DEFAULT NULL,
    p_timezone_iana IN VARCHAR2 DEFAULT NULL,
    p_actor_role    IN VARCHAR2 DEFAULT 'SUPER_ADMIN'
) IS
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    UPDATE GBR_CITIES
       SET city_name     = NVL(TRIM(p_city_name), city_name),
           timezone_iana = NVL(TRIM(p_timezone_iana), timezone_iana)
     WHERE city_id = p_city_id;
    IF SQL%ROWCOUNT = 0 THEN
        RAISE_APPLICATION_ERROR(-20618, 'City not found.');
    END IF;
    COMMIT;
END;
/

CREATE OR REPLACE PROCEDURE GBR_DEACTIVATE_CITY (
    p_city_id    IN NUMBER,
    p_actor_role IN VARCHAR2 DEFAULT 'SUPER_ADMIN'
) IS
    v_cnt NUMBER;
BEGIN
    GBR_GEO_ASSERT_ROLE(p_actor_role);
    SELECT COUNT(*) INTO v_cnt FROM GBR_CITIES WHERE city_id = p_city_id;
    IF v_cnt = 0 THEN
        RAISE_APPLICATION_ERROR(-20618, 'City not found.');
    END IF;
    SELECT COUNT(*) INTO v_cnt FROM GBR_BRANCHES WHERE city_id = p_city_id AND is_active = 'Y';
    IF v_cnt > 0 THEN
        RAISE_APPLICATION_ERROR(-20614, 'Cannot deactivate: city still has active branches.');
    END IF;
    UPDATE GBR_CITIES SET is_active = 'N' WHERE city_id = p_city_id;
    COMMIT;
END;
/

-- ---------- ORDS: PUT / DELETE in girish_global_api only ----------
BEGIN
  -- countries/:id
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'countries/:id');
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_global_api', p_pattern => 'countries/:id',
      p_method => 'PUT', p_source_type => 'plsql/block', p_source => q'~
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_UPDATE_COUNTRY(
        p_country_id       => :id,
        p_country_name     => APEX_JSON.GET_VARCHAR2('country_name'),
        p_currency_code    => APEX_JSON.GET_VARCHAR2('currency_code'),
        p_currency_symbol  => APEX_JSON.GET_VARCHAR2('currency_symbol'),
        p_phone_dial_code  => APEX_JSON.GET_VARCHAR2('phone_dial_code'),
        p_default_timezone => APEX_JSON.GET_VARCHAR2('default_timezone'),
        p_fx_rate_to_inr   => APEX_JSON.GET_NUMBER('fx_rate_to_inr'),
        p_actor_role       => NVL(APEX_JSON.GET_VARCHAR2('actor_role'), 'SUPER_ADMIN'));
    HTP.P('{"status":"success","country_id":' || :id || '}');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P('{"status":"error","message":"' || REPLACE(SQLERRM, '"', '\"') || '"}');
END;~');
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_global_api', p_pattern => 'countries/:id',
      p_method => 'DELETE', p_source_type => 'plsql/block', p_source => q'~
DECLARE
    v_role VARCHAR2(30) := 'SUPER_ADMIN';
BEGIN
    IF :body_text IS NOT NULL AND LENGTH(TRIM(:body_text)) > 0 THEN
        APEX_JSON.PARSE(:body_text);
        v_role := NVL(APEX_JSON.GET_VARCHAR2('actor_role'), 'SUPER_ADMIN');
    END IF;
    GBR_DEACTIVATE_COUNTRY(p_country_id => :id, p_actor_role => v_role);
    HTP.P('{"status":"success","country_id":' || :id || '}');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P('{"status":"error","message":"' || REPLACE(SQLERRM, '"', '\"') || '"}');
END;~');

  -- states/:id
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'states/:id');
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_global_api', p_pattern => 'states/:id',
      p_method => 'PUT', p_source_type => 'plsql/block', p_source => q'~
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_UPDATE_STATE(
        p_state_id   => :id,
        p_state_name => APEX_JSON.GET_VARCHAR2('state_name'),
        p_actor_role => NVL(APEX_JSON.GET_VARCHAR2('actor_role'), 'SUPER_ADMIN'));
    HTP.P('{"status":"success","state_id":' || :id || '}');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P('{"status":"error","message":"' || REPLACE(SQLERRM, '"', '\"') || '"}');
END;~');
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_global_api', p_pattern => 'states/:id',
      p_method => 'DELETE', p_source_type => 'plsql/block', p_source => q'~
DECLARE
    v_role VARCHAR2(30) := 'SUPER_ADMIN';
BEGIN
    IF :body_text IS NOT NULL AND LENGTH(TRIM(:body_text)) > 0 THEN
        APEX_JSON.PARSE(:body_text);
        v_role := NVL(APEX_JSON.GET_VARCHAR2('actor_role'), 'SUPER_ADMIN');
    END IF;
    GBR_DEACTIVATE_STATE(p_state_id => :id, p_actor_role => v_role);
    HTP.P('{"status":"success","state_id":' || :id || '}');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P('{"status":"error","message":"' || REPLACE(SQLERRM, '"', '\"') || '"}');
END;~');

  -- cities/:id
  ORDS.DEFINE_TEMPLATE(p_module_name => 'girish_global_api', p_pattern => 'cities/:id');
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_global_api', p_pattern => 'cities/:id',
      p_method => 'PUT', p_source_type => 'plsql/block', p_source => q'~
BEGIN
    APEX_JSON.PARSE(:body_text);
    GBR_UPDATE_CITY(
        p_city_id       => :id,
        p_city_name     => APEX_JSON.GET_VARCHAR2('city_name'),
        p_timezone_iana => APEX_JSON.GET_VARCHAR2('timezone_iana'),
        p_actor_role    => NVL(APEX_JSON.GET_VARCHAR2('actor_role'), 'SUPER_ADMIN'));
    HTP.P('{"status":"success","city_id":' || :id || '}');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P('{"status":"error","message":"' || REPLACE(SQLERRM, '"', '\"') || '"}');
END;~');
  ORDS.DEFINE_HANDLER(p_module_name => 'girish_global_api', p_pattern => 'cities/:id',
      p_method => 'DELETE', p_source_type => 'plsql/block', p_source => q'~
DECLARE
    v_role VARCHAR2(30) := 'SUPER_ADMIN';
BEGIN
    IF :body_text IS NOT NULL AND LENGTH(TRIM(:body_text)) > 0 THEN
        APEX_JSON.PARSE(:body_text);
        v_role := NVL(APEX_JSON.GET_VARCHAR2('actor_role'), 'SUPER_ADMIN');
    END IF;
    GBR_DEACTIVATE_CITY(p_city_id => :id, p_actor_role => v_role);
    HTP.P('{"status":"success","city_id":' || :id || '}');
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        :status := CASE WHEN SQLCODE = -20403 THEN 403 ELSE 400 END;
        HTP.P('{"status":"error","message":"' || REPLACE(SQLERRM, '"', '\"') || '"}');
END;~');

  COMMIT;
END;
/

SELECT object_name, status FROM user_objects
WHERE object_name LIKE 'GBR_%COUNTRY' OR object_name LIKE 'GBR_%STATE'
   OR object_name LIKE 'GBR_%CITY' OR object_name = 'GBR_GEO_ASSERT_ROLE'
ORDER BY object_name;