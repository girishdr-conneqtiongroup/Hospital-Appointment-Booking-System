import test from 'node:test';
import assert from 'node:assert/strict';
import { canAdminMutateBranch, canBookOnGlobalNetwork } from './rbac.ts';
import { generateHistoricalAnalyticsSeed } from './analyticsSeed.ts';
import { computeHospitalAnalytics, filterAnalyticsRecords } from './analytics.ts';
import { getDefaultCustomSlotWindow } from './calendar.ts';
import {
  expireOverdueGlobalHoldsInMemory,
  filterConfirmedActiveGlobalSlots,
  mergeCoreAndGlobalAppointments,
  mergeGlobalSlotsWithSidecar,
  releaseGlobalSlotCapacityInMemory,
} from './globalBranch.ts';
import type { Appointment, GlobalAppointment, GlobalBranch, GlobalBranchDoctor, GlobalSlot } from '../types/opd.ts';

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

test('filterConfirmedActiveGlobalSlots shows only doctor-confirmed, non-expired, available slots and returns empty when none confirmed', () => {
  const now = new Date('2026-11-29T16:45:00.000Z'); // 22:15 Asia/Kolkata
  const baseSlot = {
    branch_id: 2,
    branch_code: 'IN-BLR-HQ',
    branch_name: 'CarePulse Bengaluru Indiranagar',
    branch_timezone: 'Asia/Kolkata',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    branch_resolution: 'LINKED' as const,
    max_patients_per_slot: 1,
    booked_patients: 0,
  };

  const slots: GlobalSlot[] = [
    // Unconfirmed future seed slot -> MUST be hidden
    {
      ...baseSlot,
      slot_id: 25206,
      doctor_id: 1,
      doctor_name: 'Dr. Rohit Ramachandra',
      department_id: 1,
      department_name: 'Dermatology',
      slot_date: '2026-12-05',
      start_time: '05:30',
      end_time: '06:00',
      status: 'AVAILABLE',
      confirmed_by_doctor: undefined,
    },
    // Explicitly declined/unconfirmed slot -> MUST be hidden
    {
      ...baseSlot,
      slot_id: 25207,
      doctor_id: 1,
      doctor_name: 'Dr. Rohit Ramachandra',
      department_id: 1,
      department_name: 'Dermatology',
      slot_date: '2026-12-05',
      start_time: '09:00',
      end_time: '09:30',
      status: 'AVAILABLE',
      confirmed_by_doctor: 'N',
    },
    // Confirmed but expired past date -> MUST be hidden
    {
      ...baseSlot,
      slot_id: 25209,
      doctor_id: 2,
      doctor_name: 'Dr. Priya Sharma',
      department_id: 2,
      department_name: 'Cardiology',
      slot_date: '2026-11-26',
      start_time: '10:00',
      end_time: '10:30',
      status: 'AVAILABLE',
      confirmed_by_doctor: 'Y',
    },
    // Confirmed today, already ended at 22:00 (< 22:15) -> MUST be hidden
    {
      ...baseSlot,
      slot_id: 25299,
      doctor_id: 2,
      doctor_name: 'Dr. Priya Sharma',
      department_id: 2,
      department_name: 'Cardiology',
      slot_date: '2026-11-29',
      start_time: '21:30',
      end_time: '22:00',
      status: 'AVAILABLE',
      confirmed_by_doctor: 'Y',
    },
    // Confirmed SOLD_OUT -> MUST be hidden
    {
      ...baseSlot,
      slot_id: 25300,
      doctor_id: 2,
      doctor_name: 'Dr. Priya Sharma',
      department_id: 2,
      department_name: 'Cardiology',
      slot_date: '2026-11-29',
      start_time: '22:30',
      end_time: '23:00',
      booked_patients: 1,
      status: 'SOLD_OUT',
      confirmed_by_doctor: 'Y',
    },
    // Confirmed active today (ends 22:30 > 22:15) -> MUST be visible
    {
      ...baseSlot,
      slot_id: 25301,
      doctor_id: 2,
      doctor_name: 'Dr. Priya Sharma',
      department_id: 2,
      department_name: 'Cardiology',
      slot_date: '2026-11-29',
      start_time: '22:00',
      end_time: '22:30',
      status: 'AVAILABLE',
      confirmed_by_doctor: 'Y',
    },
  ];

  const visible = filterConfirmedActiveGlobalSlots(slots, {
    branchTimezone: 'Asia/Kolkata',
    now,
  });
  assert.deepEqual(
    visible.map((s) => s.slot_id),
    [25301],
  );

  // When no slots are confirmed, nothing is returned
  const unconfirmedOnly = slots.filter((s) => s.confirmed_by_doctor !== 'Y');
  assert.equal(filterConfirmedActiveGlobalSlots(unconfirmedOnly, { now }).length, 0);

  // Department filter excludes slots outside selected department
  const branchDoctors: GlobalBranchDoctor[] = [
    {
      global_doctor_id: 2,
      branch_id: 2,
      branch_name: 'CarePulse Bengaluru Indiranagar',
      city: 'Bengaluru',
      global_dept_id: 20,
      department_name: 'Cardiology',
      first_name: 'Priya',
      last_name: 'Sharma',
      specialization: 'Electrophysiology',
      local_consultation_fee: 600,
      currency_code: 'INR',
      tele_consult_flag: 'Y',
      is_active: 'Y',
    },
  ];
  assert.equal(
    filterConfirmedActiveGlobalSlots(slots, {
      selectedDeptId: '20',
      branchDoctors,
      now,
    }).length,
    1,
  );
  assert.equal(
    filterConfirmedActiveGlobalSlots(slots, {
      selectedDeptId: '99',
      branchDoctors,
      now,
    }).length,
    0,
  );
});

test('mergeGlobalSlotsWithSidecar marks global-slots as confirmed while preserving unconfirmed HQ slots and applying sidecar overlays', () => {
  const remoteSlots: GlobalSlot[] = [
    {
      slot_id: 25206,
      doctor_id: 1,
      doctor_name: 'Dr. Rohit Ramachandra',
      department_id: 1,
      department_name: 'Dermatology',
      slot_date: '2026-12-05',
      start_time: '05:30',
      end_time: '06:00',
      max_patients_per_slot: 1,
      booked_patients: 0,
      status: 'AVAILABLE',
      confirmed_by_doctor: undefined,
      branch_id: 2,
      branch_code: 'IN-BLR-HQ',
      branch_name: 'CarePulse Bengaluru Indiranagar',
      branch_timezone: 'Asia/Kolkata',
      currency_code: 'INR',
      country_code: 'IN',
      country_name: 'India',
      branch_resolution: 'LINKED',
    },
  ];
  const remoteGlobalSlots: GlobalSlot[] = [
    {
      slot_id: 90001,
      doctor_id: 2001,
      doctor_name: 'Dr. Kavitha Krishnamurthy',
      department_id: 1001,
      department_name: 'Pulmonology',
      slot_date: '2026-11-30',
      start_time: '09:00',
      end_time: '09:30',
      max_patients_per_slot: 1,
      booked_patients: 0,
      status: 'AVAILABLE',
      branch_id: 36,
      branch_code: 'IN-BLR-WF',
      branch_name: 'CarePulse Bengaluru Whitefield',
      branch_timezone: 'Asia/Kolkata',
      currency_code: 'INR',
      country_code: 'IN',
      country_name: 'India',
      branch_resolution: 'LINKED',
    },
  ];
  const sidecarSlots: GlobalSlot[] = [
    {
      ...remoteGlobalSlots[0],
      booked_patients: 1,
      status: 'SOLD_OUT',
      confirmed_by_doctor: 'Y',
    },
  ];

  const mergedAll = mergeGlobalSlotsWithSidecar(remoteSlots, remoteGlobalSlots, [], null);
  const hqSlot = mergedAll.find((s) => s.slot_id === 25206);
  const gbrSlot = mergedAll.find((s) => s.slot_id === 90001);
  assert.equal(hqSlot?.confirmed_by_doctor, undefined);
  assert.equal(gbrSlot?.confirmed_by_doctor, 'Y');
  assert.equal(gbrSlot?.status, 'AVAILABLE');

  const overlaid = mergeGlobalSlotsWithSidecar([], remoteGlobalSlots, sidecarSlots, 36);
  assert.equal(overlaid.length, 1);
  assert.equal(overlaid[0].status, 'SOLD_OUT');
  assert.equal(overlaid[0].booked_patients, 1);
});

test('expireOverdueGlobalHoldsInMemory cancels expired global holds and releases slot capacity', () => {
  const nowMs = new Date('2026-11-29T18:15:00.000Z').getTime();
  const baseGlobalAppt: GlobalAppointment = {
    appointment_id: 95001,
    appointment_ref: 'GBR-IN-BLR-WF-95001',
    branch_id: 36,
    branch_code: 'IN-BLR-WF',
    branch_name: 'CarePulse Bengaluru Whitefield',
    branch_timezone: 'Asia/Kolkata',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    branch_resolution: 'LINKED',
    patient_id: 101,
    patient_name: 'Nagarathna C',
    slot_id: 90001,
    status: 'HELD',
    hold_expires_at: '2026-11-29T18:10:00.000Z',
    created_on: '2026-11-29T18:00:00.000Z',
    booking_source: 'ONLINE',
    consultation_mode: 'FACE_TO_FACE',
    slot_date: '2026-11-30',
    start_time: '09:00',
    end_time: '09:30',
    doctor_id: 2001,
    doctor_name: 'Dr. Kavitha Krishnamurthy',
    department_id: 1001,
    department_name: 'Pulmonology',
  };
  const activeHold: GlobalAppointment = {
    ...baseGlobalAppt,
    appointment_id: 95002,
    appointment_ref: 'GBR-IN-BLR-WF-95002',
    slot_id: 90002,
    hold_expires_at: '2026-11-29T18:22:00.000Z',
  };
  const initialStore = {
    global_slots: [
      {
        slot_id: 90001,
        doctor_id: 2001,
        doctor_name: 'Dr. Kavitha Krishnamurthy',
        department_id: 1001,
        department_name: 'Pulmonology',
        slot_date: '2026-11-30',
        start_time: '09:00',
        end_time: '09:30',
        max_patients_per_slot: 1,
        booked_patients: 1,
        status: 'SOLD_OUT' as const,
        confirmed_by_doctor: 'Y' as const,
        branch_id: 36,
        branch_code: 'IN-BLR-WF',
        branch_name: 'CarePulse Bengaluru Whitefield',
        branch_timezone: 'Asia/Kolkata',
        currency_code: 'INR',
        country_code: 'IN',
        country_name: 'India',
        branch_resolution: 'LINKED' as const,
      },
    ],
    global_appointments: [baseGlobalAppt, activeHold],
  };

  const { updated, expiredAppointments, nextStore } = expireOverdueGlobalHoldsInMemory(initialStore, nowMs);
  assert.equal(updated, true);
  assert.deepEqual(expiredAppointments.map((a) => a.appointment_id), [95001]);
  assert.equal(nextStore.global_appointments[0].status, 'CANCELLED');
  assert.equal(nextStore.global_appointments[0].hold_expires_at, null);
  assert.equal(nextStore.global_appointments[1].status, 'HELD');
  assert.equal(nextStore.global_slots[0].status, 'AVAILABLE');
  assert.equal(nextStore.global_slots[0].booked_patients, 0);

  // Explicit fallback release creates AVAILABLE slot record if missing from sidecar overlay
  const releasedFallback = releaseGlobalSlotCapacityInMemory([], 90003, {
    doctor_id: 2001,
    branch_id: 36,
    slot_date: '2026-12-01',
    start_time: '10:00',
    end_time: '10:30',
  });
  assert.equal(releasedFallback.length, 1);
  assert.equal(releasedFallback[0].status, 'AVAILABLE');
  assert.equal(releasedFallback[0].confirmed_by_doctor, 'Y');
});

test('mergeCoreAndGlobalAppointments deduplicates, enriches fees/branch metadata, and sorts newest first', () => {
  const core: Appointment[] = [
    {
      appointment_id: 501,
      appointment_ref: 'APT-501',
      patient_id: 101,
      patient_name: 'Nagarathna C',
      slot_id: 25001,
      status: 'CONFIRMED',
      hold_expires_at: null,
      created_on: '2026-11-28T10:00:00.000Z',
      booking_source: 'ONLINE',
      doctor_id: 1,
      doctor_name: 'Dr. Rohit Ramachandra',
      department_name: 'Dermatology',
    },
  ];
  const globalAppts: GlobalAppointment[] = [
    {
      appointment_id: 95001,
      appointment_ref: 'GBR-IN-BLR-WF-95001',
      branch_id: 36,
      branch_code: 'IN-BLR-WF',
      branch_name: 'CarePulse Bengaluru Whitefield',
      branch_timezone: 'Asia/Kolkata',
      currency_code: 'INR',
      country_code: 'IN',
      country_name: 'India',
      branch_resolution: 'LINKED',
      patient_id: 101,
      patient_name: 'Nagarathna C',
      slot_id: 90001,
      status: 'HELD',
      hold_expires_at: '2026-11-29T18:10:00.000Z',
      created_on: '2026-11-29T18:00:00.000Z',
      booking_source: 'ONLINE',
      consultation_mode: 'FACE_TO_FACE',
      slot_date: '2026-11-30',
      start_time: '09:00',
      end_time: '09:30',
      doctor_id: 2001,
      doctor_name: 'Dr. Kavitha Krishnamurthy',
      department_id: 1001,
      department_name: 'Pulmonology',
    },
  ];
  const gDocs: GlobalBranchDoctor[] = [
    {
      global_doctor_id: 2001,
      branch_id: 36,
      branch_name: 'CarePulse Bengaluru Whitefield',
      city: 'Bengaluru',
      global_dept_id: 1001,
      department_name: 'Pulmonology',
      first_name: 'Kavitha',
      last_name: 'Krishnamurthy',
      specialization: 'Pulmonology',
      local_consultation_fee: 950,
      currency_code: 'INR',
      tele_consult_flag: 'Y',
      is_active: 'Y',
    },
  ];
  const branches: GlobalBranch[] = [
    {
      branch_id: 36,
      country_id: 1,
      country_code: 'IN',
      country_name: 'India',
      city: 'Bengaluru',
      branch_code: 'IN-BLR-WF',
      branch_name: 'CarePulse Bengaluru Whitefield',
      timezone_iana: 'Asia/Kolkata',
      currency_code: 'INR',
      is_headquarters: 'N',
      is_active: 'Y',
    },
  ];

  const merged = mergeCoreAndGlobalAppointments(core, globalAppts, gDocs, branches);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].appointment_id, 95001);
  assert.equal(merged[0].consultation_fee, 950);
  assert.equal(merged[0].branch_name, 'CarePulse Bengaluru Whitefield');
  assert.equal(merged[0].currency_code, 'INR');
  assert.equal(merged[1].appointment_id, 501);
});
