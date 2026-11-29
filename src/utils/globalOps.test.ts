import test from 'node:test';
import assert from 'node:assert/strict';
import { canAdminMutateBranch, canBookOnGlobalNetwork } from './rbac.ts';
import { generateHistoricalAnalyticsSeed } from './analyticsSeed.ts';
import { computeHospitalAnalytics, filterAnalyticsRecords } from './analytics.ts';
import { getDefaultCustomSlotWindow } from './calendar.ts';

test('canBookOnGlobalNetwork permits only PATIENT role', () => {
  assert.equal(canBookOnGlobalNetwork('PATIENT'), true);
  assert.equal(canBookOnGlobalNetwork('DOCTOR'), false);
  assert.equal(canBookOnGlobalNetwork('ADMIN'), false);
  assert.equal(canBookOnGlobalNetwork('SUPER_ADMIN'), false);
  assert.equal(canBookOnGlobalNetwork('RECEPTIONIST'), false);
  assert.equal(canBookOnGlobalNetwork(null), false);
});

test('canAdminMutateBranch allows SUPER_ADMIN globally and restricts ADMIN strictly to own branch', () => {
  assert.equal(
    canAdminMutateBranch({ actorRole: 'SUPER_ADMIN', actorBranchId: null, targetBranchId: 10 }),
    true,
  );
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: 1, targetBranchId: 1 }),
    true,
  );
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: 1, targetBranchId: 2 }),
    false,
  );
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: 2, targetBranchId: 3 }),
    false,
  );
  assert.equal(
    canAdminMutateBranch({ actorRole: 'DOCTOR', actorBranchId: 1, targetBranchId: 1 }),
    false,
  );
});

test('generateHistoricalAnalyticsSeed and computeHospitalAnalytics cover global countries & branches', () => {
  const records = generateHistoricalAnalyticsSeed(
    [
      {
        doctor_id: 1,
        department_id: 1,
        first_name: 'Vikram',
        last_name: 'Menon',
        specialization: 'Cardiology',
        consultation_fee: 800,
        tele_consult_flag: 'Y',
        is_active: 'Y',
      },
    ],
    [{ department_id: 1, department_name: 'Cardiology', is_active: 'Y' }],
    {
      branches: [
        {
          branch_id: 2,
          country_id: 1,
          country_code: 'IN',
          country_name: 'India',
          city: 'Bengaluru',
          branch_code: 'IN-BLR-HQ',
          branch_name: 'CarePulse Bengaluru Indiranagar',
          timezone_iana: 'Asia/Kolkata',
          currency_code: 'INR',
          is_headquarters: 'Y',
          is_active: 'Y',
        },
        {
          branch_id: 1,
          country_id: 2,
          country_code: 'SG',
          country_name: 'Singapore',
          city: 'Singapore',
          branch_code: 'SG-SIN-01',
          branch_name: 'CarePulse Singapore Orchard',
          timezone_iana: 'Asia/Singapore',
          currency_code: 'SGD',
          is_headquarters: 'N',
          is_active: 'Y',
        },
      ],
      globalDepartments: [
        {
          global_dept_id: 101,
          branch_id: 1,
          branch_name: 'CarePulse Singapore Orchard',
          city: 'Singapore',
          department_code: 'CARD',
          department_name: 'Heart & Vascular SG',
          is_specialized: 'Y',
          local_consultation_fee: 180,
          currency_code: 'SGD',
          is_active: 'Y',
        },
      ],
      globalDoctors: [
        {
          global_doctor_id: 2001,
          branch_id: 1,
          branch_name: 'CarePulse Singapore Orchard',
          city: 'Singapore',
          global_dept_id: 101,
          department_name: 'Heart & Vascular SG',
          first_name: 'Wei',
          last_name: 'Tan',
          specialization: 'Electrophysiology',
          local_consultation_fee: 220,
          currency_code: 'SGD',
          tele_consult_flag: 'Y',
          is_active: 'Y',
        },
      ],
    },
  );

  assert.ok(records.length > 100);
  const countries = new Set(records.map((r) => r.country_name));
  assert.ok(countries.has('India'));
  assert.ok(countries.has('Singapore'));
  assert.ok(countries.has('United Arab Emirates'));
  assert.ok(countries.has('United Kingdom'));
  assert.ok(countries.has('United States'));

  const fullReport = computeHospitalAnalytics(records);
  assert.ok(fullReport.topCountries.length >= 5);
  assert.ok(fullReport.topBranches.length >= 5);

  const sgFiltered = filterAnalyticsRecords(records, {
    source: 'ALL',
    fromMonth: '',
    toMonth: '',
    department: 'ALL',
    city: 'ALL',
    country: 'Singapore',
    branch: 'ALL',
  });
  assert.ok(sgFiltered.length > 0);
  assert.equal(
    sgFiltered.every((r) => r.country_name === 'Singapore'),
    true,
  );
});

test('getDefaultCustomSlotWindow picks non-expired window for today and 09:00 window for future dates', () => {
  const nowMorning = new Date('2026-11-29T04:10:00.000Z'); // 09:40 IST
  const todayWindow = getDefaultCustomSlotWindow('2026-11-29', nowMorning, 'Asia/Kolkata', 30);
  assert.equal(todayWindow.start_time, '09:45');
  assert.equal(todayWindow.end_time, '10:15');

  const futureWindow = getDefaultCustomSlotWindow('2026-12-05', nowMorning, 'Asia/Kolkata', 30);
  assert.equal(futureWindow.start_time, '09:00');
  assert.equal(futureWindow.end_time, '09:30');
});
