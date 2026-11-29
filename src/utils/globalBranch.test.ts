import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertInrToLocal,
  convertLocalToInr,
  filterBranchesByHierarchy,
  filterCitiesByStateOrCountry,
  filterStatesByCountry,
  formatGlobalCurrency,
  getBranchDepartments,
  getBranchDoctors,
  resolveBranchOrHqFallback,
  summarizeNetworkCoverage,
  validateCreateBranchPayload,
  validateCreateCityPayload,
  validateCreateCountryPayload,
  validateCreateGlobalDepartmentPayload,
  validateCreateGlobalDoctorPayload,
  validateCreateStatePayload,
} from './globalBranch.ts';
import type {
  GlobalBranch,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
  GlobalCity,
  GlobalCountry,
  GlobalState,
} from '../types/opd.ts';

const COUNTRIES: GlobalCountry[] = [
  {
    country_id: 5,
    country_code: 'IN',
    country_name: 'India',
    currency_code: 'INR',
    currency_symbol: 'Rs.',
    phone_dial_code: '+91',
    default_timezone: 'Asia/Kolkata',
    fx_rate_to_inr: 1,
    is_active: 'Y',
  },
  {
    country_id: 1,
    country_code: 'AE',
    country_name: 'United Arab Emirates',
    currency_code: 'AED',
    currency_symbol: 'AED',
    phone_dial_code: '+971',
    default_timezone: 'Asia/Dubai',
    fx_rate_to_inr: 22.85,
    is_active: 'Y',
  },
];

const STATES: GlobalState[] = [
  { state_id: 2, country_id: 5, country_code: 'IN', country_name: 'India', state_code: 'KA', state_name: 'Karnataka', is_active: 'Y' },
  { state_id: 4, country_id: 1, country_code: 'AE', country_name: 'United Arab Emirates', state_code: 'DU', state_name: 'Dubai', is_active: 'Y' },
];

const CITIES: GlobalCity[] = [
  { city_id: 1, state_id: 2, country_id: 5, country_code: 'IN', state_code: 'KA', state_name: 'Karnataka', city_code: 'BLR', city_name: 'Bengaluru', timezone_iana: 'Asia/Kolkata', is_active: 'Y' },
  { city_id: 2, state_id: 2, country_id: 5, country_code: 'IN', state_code: 'KA', state_name: 'Karnataka', city_code: 'MYS', city_name: 'Mysuru', timezone_iana: 'Asia/Kolkata', is_active: 'Y' },
  { city_id: 7, state_id: 4, country_id: 1, country_code: 'AE', state_code: 'DU', state_name: 'Dubai', city_code: 'DXB', city_name: 'Dubai', timezone_iana: 'Asia/Dubai', is_active: 'Y' },
];

const BRANCHES: GlobalBranch[] = [
  {
    branch_id: 2,
    country_id: 5,
    country_code: 'IN',
    country_name: 'India',
    state_id: 2,
    state_code: 'KA',
    state_name: 'Karnataka',
    city_id: 1,
    currency_symbol: 'Rs.',
    fx_rate_to_inr: 1,
    branch_code: 'IN-BLR-HQ',
    branch_name: 'CarePulse Bengaluru Headquarters',
    city: 'Bengaluru',
    timezone_iana: 'Asia/Kolkata',
    currency_code: 'INR',
    branch_tier: 'FLAGSHIP_HQ',
    bed_capacity: 240,
    emergency_24x7: 'Y',
    telehealth_enabled: 'Y',
    is_headquarters: 'Y',
    is_active: 'Y',
  },
  {
    branch_id: 10,
    country_id: 1,
    country_code: 'AE',
    country_name: 'United Arab Emirates',
    state_id: 4,
    state_code: 'DU',
    state_name: 'Dubai',
    city_id: 7,
    currency_symbol: 'AED',
    fx_rate_to_inr: 22.85,
    branch_code: 'AE-DXB-01',
    branch_name: 'CarePulse Dubai Healthcare City',
    city: 'Dubai',
    timezone_iana: 'Asia/Dubai',
    currency_code: 'AED',
    branch_tier: 'REGIONAL_HUB',
    bed_capacity: 120,
    emergency_24x7: 'Y',
    telehealth_enabled: 'Y',
    is_headquarters: 'N',
    is_active: 'Y',
  },
];

const DEPTS: GlobalBranchDepartment[] = [
  {
    global_dept_id: 1010,
    branch_id: 10,
    branch_code: 'AE-DXB-01',
    branch_name: 'CarePulse Dubai Healthcare City',
    city: 'Dubai',
    currency_code: 'AED',
    department_code: 'EXEC',
    department_name: 'Executive Preventive Cardiology',
    is_specialized: 'Y',
    local_consultation_fee: 340,
    is_active: 'Y',
  },
];

const DOCTORS: GlobalBranchDoctor[] = [
  {
    global_doctor_id: 2010,
    branch_id: 10,
    branch_code: 'AE-DXB-01',
    branch_name: 'CarePulse Dubai Healthcare City',
    city: 'Dubai',
    global_dept_id: 1010,
    department_name: 'Executive Preventive Cardiology',
    first_name: 'Tariq',
    last_name: 'Al Mansoor',
    specialization: 'Preventive Cardiology',
    local_consultation_fee: 360,
    currency_code: 'AED',
    tele_consult_flag: 'Y',
    employment_type: 'FULL_TIME',
    is_primary_branch: 'Y',
    is_active: 'Y',
  },
];

test('currency formatting and FX conversion', () => {
  assert.equal(formatGlobalCurrency(500, 'INR', 'Rs.'), 'Rs. 500');
  assert.equal(formatGlobalCurrency(360, 'AED', 'AED'), 'AED 360.00');
  assert.equal(formatGlobalCurrency(275, 'USD', '$'), '$ 275.00');
  assert.equal(convertLocalToInr(100, 22.85), 2285);
  assert.equal(convertInrToLocal(2285, 22.85), 100);
});

test('hierarchy cascade filters states, cities, branches, depts, and doctors', () => {
  assert.equal(filterStatesByCountry(STATES, 5).length, 1);
  assert.equal(filterCitiesByStateOrCountry(CITIES, { countryId: 5, stateId: 2 }).length, 2);
  assert.equal(filterBranchesByHierarchy(BRANCHES, { countryId: 1, search: 'Dubai' }).length, 1);
  assert.equal(getBranchDepartments(DEPTS, 10).length, 1);
  assert.equal(getBranchDoctors(DOCTORS, 10, 1010).length, 1);
});

test('unlinked records resolve cleanly to HQ_DEFAULT', () => {
  const fallback = resolveBranchOrHqFallback(BRANCHES, null);
  assert.equal(fallback.resolution, 'HQ_DEFAULT');
  assert.equal(fallback.branch?.branch_code, 'IN-BLR-HQ');

  const linked = resolveBranchOrHqFallback(BRANCHES, 10);
  assert.equal(linked.resolution, 'LINKED');
  assert.equal(linked.branch?.branch_code, 'AE-DXB-01');
});

test('validation helpers catch missing fields and succeed on valid payloads', () => {
  assert.ok(validateCreateCountryPayload({ country_code: '', country_name: 'Japan', currency_code: 'JPY', fx_rate_to_inr: 0.55 }));
  assert.equal(validateCreateCountryPayload({ country_code: 'JP', country_name: 'Japan', currency_code: 'JPY', fx_rate_to_inr: 0.55 }), null);
  assert.ok(validateCreateStatePayload({ country_id: '', state_code: 'TG', state_name: 'Telangana' }));
  assert.equal(validateCreateStatePayload({ country_id: 5, state_code: 'TG', state_name: 'Telangana' }), null);
  assert.ok(validateCreateCityPayload({ country_id: 5, state_id: '', city_code: 'HYD', city_name: 'Hyderabad' }));
  assert.equal(validateCreateCityPayload({ country_id: 5, state_id: 2, city_code: 'HYD', city_name: 'Hyderabad' }), null);
  assert.ok(validateCreateBranchPayload({ country_id: 5, state_id: 2, city_id: 1, branch_code: '', branch_name: 'Test', city: 'BLR' }));
  assert.equal(validateCreateBranchPayload({ country_id: 5, state_id: 2, city_id: 1, branch_code: 'IN-BLR-3', branch_name: 'CarePulse Koramangala', city: 'Bengaluru' }), null);
  assert.ok(validateCreateGlobalDepartmentPayload({ branch_id: 2, department_code: '', department_name: 'Cardiology' }));
  assert.equal(validateCreateGlobalDepartmentPayload({ branch_id: 2, department_code: 'CARD', department_name: 'Cardiology', local_consultation_fee: 800 }), null);
  assert.ok(validateCreateGlobalDoctorPayload({ branch_id: 2, global_dept_id: 1001, first_name: 'Asha', last_name: 'Rao', local_consultation_fee: 0 }));
  assert.equal(validateCreateGlobalDoctorPayload({ branch_id: 2, global_dept_id: 1001, first_name: 'Asha', last_name: 'Rao', local_consultation_fee: 900 }), null);
});

test('summarizeNetworkCoverage aggregates network totals', () => {
  const summary = summarizeNetworkCoverage({
    countries: COUNTRIES,
    states: STATES,
    cities: CITIES,
    branches: BRANCHES,
    globalDepartments: DEPTS,
    globalDoctors: DOCTORS,
  });
  assert.equal(summary.activeCountries, 2);
  assert.equal(summary.activeBranches, 2);
  assert.equal(summary.totalBeds, 360);
  assert.equal(summary.totalGlobalDoctors, 1);
});
