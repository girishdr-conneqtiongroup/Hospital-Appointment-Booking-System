import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Doctor, GlobalBranchDoctor } from '../src/types/opd.ts';
import {
  buildGlobalDoctorProfileAdapter,
  derivePortalEmailSlug,
  doesDoctorEmailMatch,
  resolveDoctorPortalEmail,
  resolveGlobalBranchDoctorByCredentials,
  resolveHqDoctorByCredentials,
} from './accountSync.ts';

const SAMPLE_GLOBAL_DOCTORS: GlobalBranchDoctor[] = [
  {
    global_doctor_id: 2001,
    branch_id: 1,
    branch_code: 'IN-BLR-WFD',
    branch_name: 'CarePulse Bengaluru Whitefield',
    city: 'Bengaluru',
    global_dept_id: 101,
    department_name: 'Cardiology & Heart Rhythm',
    first_name: 'Kavitha',
    last_name: 'Krishnamurthy',
    specialization: 'Interventional Cardiology',
    local_consultation_fee: 950,
    currency_code: 'INR',
    tele_consult_flag: 'Y',
    employment_type: 'FULL_TIME',
    is_primary_branch: 'Y',
    is_active: 'Y',
  },
  {
    global_doctor_id: 2042,
    branch_id: 5,
    branch_code: 'US-NYC-01',
    branch_name: 'CarePulse Manhattan Midtown',
    city: 'New York',
    global_dept_id: 501,
    department_name: 'Neurology & Stroke Center',
    first_name: 'Kavitha',
    last_name: 'Krishnamurthy',
    specialization: 'Neurovascular Surgery',
    local_consultation_fee: 240,
    currency_code: 'USD',
    tele_consult_flag: 'Y',
    employment_type: 'FULL_TIME',
    is_primary_branch: 'Y',
    is_active: 'Y',
  },
];

const SAMPLE_HQ_DOCTORS: Doctor[] = [
  {
    doctor_id: 2,
    department_id: 1,
    first_name: 'Priya',
    last_name: 'Sharma',
    specialization: 'Senior Cardiologist',
    consultation_fee: 800,
    tele_consult_flag: 'Y',
    employment_type: 'FULL_TIME',
    is_active: 'Y',
  },
  {
    doctor_id: 82,
    department_id: 2,
    first_name: 'Sachin',
    last_name: 'Ram',
    specialization: 'Orthopedics',
    consultation_fee: 700,
    tele_consult_flag: 'Y',
    employment_type: 'FULL_TIME',
    is_active: 'Y',
  },
];

describe('accountSync pure helpers', () => {
  it('derives clean dot-separated portal email slugs', () => {
    assert.equal(derivePortalEmailSlug('Kavitha', 'Krishnamurthy'), 'kavitha.krishnamurthy');
    assert.equal(derivePortalEmailSlug('Dr. Sachin', 'Ram'), 'sachin.ram');
    assert.equal(derivePortalEmailSlug('Jean-Luc', "O'Connor"), 'jean.luc.o.connor');
  });

  it('disambiguates colliding doctor emails with doctor ID', () => {
    const taken = new Set<string>(['kavitha.krishnamurthy@hospital.com']);
    assert.equal(
      resolveDoctorPortalEmail({
        doctorId: 2042,
        firstName: 'Kavitha',
        lastName: 'Krishnamurthy',
        takenEmails: taken,
        isGlobalBranch: true,
      }),
      'kavitha.krishnamurthy.2042@hospital.com',
    );
  });

  it('preserves priya@hospital.com for HQ doctor_id=2 when available', () => {
    assert.equal(
      resolveDoctorPortalEmail({
        doctorId: 2,
        firstName: 'Priya',
        lastName: 'Sharma',
        takenEmails: new Set(),
        isGlobalBranch: false,
      }),
      'priya@hospital.com',
    );
  });

  it('matches both primary and disambiguated doctor emails', () => {
    assert.equal(
      doesDoctorEmailMatch({
        emailInput: 'kavitha.krishnamurthy@hospital.com',
        doctorId: 2001,
        firstName: 'Kavitha',
        lastName: 'Krishnamurthy',
        isGlobalBranch: true,
      }),
      true,
    );
    assert.equal(
      doesDoctorEmailMatch({
        emailInput: 'kavitha.krishnamurthy.2042@hospital.com',
        doctorId: 2042,
        firstName: 'Kavitha',
        lastName: 'Krishnamurthy',
        isGlobalBranch: true,
      }),
      true,
    );
  });

  it('resolves Global Branch Doctors by email and name (with or without Dr. prefix)', () => {
    const hit1 = resolveGlobalBranchDoctorByCredentials({
      emailInput: 'kavitha.krishnamurthy@hospital.com',
      fullNameInput: 'Kavitha Krishnamurthy',
      globalDoctors: SAMPLE_GLOBAL_DOCTORS,
    });
    assert.equal(hit1?.global_doctor_id, 2001);

    const hit2 = resolveGlobalBranchDoctorByCredentials({
      emailInput: 'kavitha.krishnamurthy.2042@hospital.com',
      fullNameInput: 'Dr. Kavitha Krishnamurthy',
      globalDoctors: SAMPLE_GLOBAL_DOCTORS,
    });
    assert.equal(hit2?.global_doctor_id, 2042);
  });

  it('resolves HQ Doctors missing from GIRISH_USERS by email and name', () => {
    const hit = resolveHqDoctorByCredentials({
      emailInput: 'sachin.ram@hospital.com',
      fullNameInput: 'Sachin Ram',
      doctors: SAMPLE_HQ_DOCTORS,
    });
    assert.equal(hit?.doctor_id, 82);
  });

  it('builds a Doctor-compatible profile adapter for Global Branch Doctors', () => {
    const adapter = buildGlobalDoctorProfileAdapter(SAMPLE_GLOBAL_DOCTORS[1]);
    assert.equal(adapter.doctor_id, 2042);
    assert.equal(adapter.department_id, 501);
    assert.equal(adapter.department_name, 'Neurology & Stroke Center');
    assert.equal(adapter.consultation_fee, 240);
  });
});
