import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BranchAdminRecord,
  GlobalAppointment,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
  GlobalConsultationType,
  GlobalPayment,
  GlobalSlot,
} from '../src/types/opd.ts';
import {
  applyConsultationTypeOverlaysPure,
  reconcileBranchAdminsWithBranches,
} from '../src/utils/globalBranch.ts';
import { SINGLE_ADMIN_EMAIL, SINGLE_ADMIN_NAME } from '../src/utils/rbac.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const SIDECAR_STORE_PATH = path.join(DATA_DIR, 'global_sidecar_store.json');

export interface GlobalSidecarStoreData {
  branch_admins: BranchAdminRecord[];
  deactivated_branch_admin_ids: number[];
  consultation_types: GlobalConsultationType[];
  consultation_type_updates: Record<number, Partial<GlobalConsultationType>>;
  deactivated_ctype_ids: number[];
  created_departments: GlobalBranchDepartment[];
  department_updates: Record<number, Partial<GlobalBranchDepartment>>;
  deactivated_dept_ids: number[];
  created_doctors: GlobalBranchDoctor[];
  doctor_updates: Record<number, Partial<GlobalBranchDoctor>>;
  deactivated_doctor_ids: number[];
  global_slots: Array<GlobalSlot & { confirmed_by_doctor?: 'Y' | 'N' }>;
  global_appointments: GlobalAppointment[];
  global_payments: GlobalPayment[];
}

const DEFAULT_BRANCH_ADMINS: Array<{
  branch_id: number;
  branch_code: string;
  branch_name: string;
  city: string;
  currency_code: string;
  country_code: string;
  country_name: string;
  full_name: string;
  email: string;
  username: string;
  phone_number: string;
}> = [
  {
    branch_id: 2,
    branch_code: 'IN-BLR-HQ',
    branch_name: 'CarePulse Bengaluru Headquarters',
    city: 'Bengaluru',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    full_name: SINGLE_ADMIN_NAME,
    email: SINGLE_ADMIN_EMAIL,
    username: 'girish.hq.admin',
    phone_number: '+91-80-4000-1001',
  },
  {
    branch_id: 3,
    branch_code: 'IN-BLR-WF',
    branch_name: 'CarePulse Bengaluru Whitefield',
    city: 'Bengaluru',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    full_name: 'Neha Subramanian',
    email: 'admin.blr.wf@hospital.com',
    username: 'admin_blr_wf',
    phone_number: '+91-80-4000-1201',
  },
  {
    branch_id: 4,
    branch_code: 'IN-MYS-01',
    branch_name: 'CarePulse Mysuru Vijayanagar',
    city: 'Mysuru',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    full_name: 'Harish Gowda',
    email: 'admin.mys@hospital.com',
    username: 'admin_mys',
    phone_number: '+91-821-400-1301',
  },
  {
    branch_id: 5,
    branch_code: 'IN-BOM-BKC',
    branch_name: 'CarePulse Mumbai Bandra Kurla',
    city: 'Mumbai',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    full_name: 'Rohan Deshmukh',
    email: 'admin.mumbai.bkc@hospital.com',
    username: 'admin_bom_bkc',
    phone_number: '+91-22-4100-2101',
  },
  {
    branch_id: 6,
    branch_code: 'IN-BOM-POW',
    branch_name: 'CarePulse Mumbai Powai',
    city: 'Mumbai',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    full_name: 'Shruti Joshi',
    email: 'admin.mumbai.powai@hospital.com',
    username: 'admin_bom_pow',
    phone_number: '+91-22-4100-2201',
  },
  {
    branch_id: 7,
    branch_code: 'IN-PNQ-KP',
    branch_name: 'CarePulse Pune Koregaon Park',
    city: 'Pune',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    full_name: 'Aditya Kulkarni',
    email: 'admin.pune@hospital.com',
    username: 'admin_pnq',
    phone_number: '+91-20-4100-2301',
  },
  {
    branch_id: 8,
    branch_code: 'IN-MAA-ADY',
    branch_name: 'CarePulse Chennai Adyar',
    city: 'Chennai',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    full_name: 'Karthik Natarajan',
    email: 'admin.chennai@hospital.com',
    username: 'admin_maa',
    phone_number: '+91-44-4100-2401',
  },
  {
    branch_id: 9,
    branch_code: 'IN-DEL-SKT',
    branch_name: 'CarePulse New Delhi Saket',
    city: 'New Delhi',
    currency_code: 'INR',
    country_code: 'IN',
    country_name: 'India',
    full_name: 'Vikram Malhotra',
    email: 'admin.delhi@hospital.com',
    username: 'admin_del',
    phone_number: '+91-11-4100-2501',
  },
  {
    branch_id: 1,
    branch_code: 'SG-ORC-01',
    branch_name: 'CarePulse Singapore Orchard',
    city: 'Singapore',
    currency_code: 'SGD',
    country_code: 'SG',
    country_name: 'Singapore',
    full_name: 'Rachel Tan',
    email: 'admin.singapore@hospital.com',
    username: 'admin_sg_orc',
    phone_number: '+65-6500-3301',
  },
  {
    branch_id: 10,
    branch_code: 'AE-DXB-01',
    branch_name: 'CarePulse Dubai Healthcare City',
    city: 'Dubai',
    currency_code: 'AED',
    country_code: 'AE',
    country_name: 'United Arab Emirates',
    full_name: 'Tariq Al Hashimi',
    email: 'admin.dubai@hospital.com',
    username: 'admin_dxb',
    phone_number: '+971-4-500-2201',
  },
  {
    branch_id: 11,
    branch_code: 'GB-LON-01',
    branch_name: 'CarePulse London Harley Street',
    city: 'London',
    currency_code: 'GBP',
    country_code: 'GB',
    country_name: 'United Kingdom',
    full_name: 'Edward Bennett',
    email: 'admin.london@hospital.com',
    username: 'admin_lon_hs',
    phone_number: '+44-20-7946-0912',
  },
  {
    branch_id: 12,
    branch_code: 'US-NYC-01',
    branch_name: 'CarePulse New York Midtown',
    city: 'New York',
    currency_code: 'USD',
    country_code: 'US',
    country_name: 'United States',
    full_name: 'Rachel Sterling',
    email: 'admin.nyc@hospital.com',
    username: 'admin_nyc',
    phone_number: '+1-212-555-0191',
  },
];

function createInitialStore(): GlobalSidecarStoreData {
  const admins: BranchAdminRecord[] = DEFAULT_BRANCH_ADMINS.map((a, idx) => ({
    branch_admin_id: 5001 + idx,
    user_id: 5001 + idx,
    branch_id: a.branch_id,
    branch_code: a.branch_code,
    branch_name: a.branch_name,
    city: a.city,
    currency_code: a.currency_code,
    country_code: a.country_code,
    country_name: a.country_name,
    full_name: a.full_name,
    portal_email: a.email.toLowerCase(),
    username: a.username,
    phone_number: a.phone_number,
    portal_status: 'ACTIVE',
    created_on: '2026-01-10T09:00:00.000Z',
  }));

  const consultationTypes: GlobalConsultationType[] = [
    {
      global_ctype_id: 3001,
      branch_id: 3,
      branch_code: 'IN-BLR-WF',
      branch_name: 'CarePulse Bengaluru Whitefield',
      country_code: 'IN',
      country_name: 'India',
      global_dept_id: 1001,
      department_name: 'Cardiology & Heart Rhythm',
      consultation_type_name: 'Interventional Cardiology OPD',
      description: 'Specialist cardiac screening, ECG review, and preventive plan',
      duration_mins: 30,
      local_consultation_fee: 950,
      currency_code: 'INR',
      is_active: 'Y',
    },
    {
      global_ctype_id: 3002,
      branch_id: 1,
      branch_code: 'SG-ORC-01',
      branch_name: 'CarePulse Singapore Orchard',
      country_code: 'SG',
      country_name: 'Singapore',
      global_dept_id: 1018,
      department_name: 'Genomic Oncology & Screening',
      consultation_type_name: 'Genomic Screening Consultation',
      description: 'Targeted oncology consultation and biomarker assessment',
      duration_mins: 40,
      local_consultation_fee: 185,
      currency_code: 'SGD',
      is_active: 'Y',
    },
    {
      global_ctype_id: 3003,
      branch_id: 10,
      branch_code: 'AE-DXB-01',
      branch_name: 'CarePulse Dubai Healthcare City',
      country_code: 'AE',
      country_name: 'United Arab Emirates',
      global_dept_id: 1011,
      department_name: 'Executive Preventive Cardiology',
      consultation_type_name: 'Executive Cardiac Checkup',
      description: 'Comprehensive cardiovascular evaluation and lipid profile',
      duration_mins: 45,
      local_consultation_fee: 350,
      currency_code: 'AED',
      is_active: 'Y',
    },
    {
      global_ctype_id: 3004,
      branch_id: 11,
      branch_code: 'GB-LON-01',
      branch_name: 'CarePulse London Harley Street',
      country_code: 'GB',
      country_name: 'United Kingdom',
      global_dept_id: 1024,
      department_name: 'Cardiac Electrophysiology',
      consultation_type_name: 'Harley Street Rhythm Assessment',
      description: 'Specialist arrhythmia and Holter diagnostics consultation',
      duration_mins: 30,
      local_consultation_fee: 220,
      currency_code: 'GBP',
      is_active: 'Y',
    },
    {
      global_ctype_id: 3005,
      branch_id: 12,
      branch_code: 'US-NYC-01',
      branch_name: 'CarePulse New York Midtown',
      country_code: 'US',
      country_name: 'United States',
      global_dept_id: 1032,
      department_name: 'Structural Heart & Valve Lab',
      consultation_type_name: 'Midtown Valve Clinic Consult',
      description: 'Echocardiography & structural heart evaluation',
      duration_mins: 30,
      local_consultation_fee: 285,
      currency_code: 'USD',
      is_active: 'Y',
    },
  ];

  return {
    branch_admins: admins,
    deactivated_branch_admin_ids: [],
    consultation_types: consultationTypes,
    consultation_type_updates: {},
    deactivated_ctype_ids: [],
    created_departments: [],
    department_updates: {},
    deactivated_dept_ids: [],
    created_doctors: [],
    doctor_updates: {},
    deactivated_doctor_ids: [],
    global_slots: [],
    global_appointments: [],
    global_payments: [],
  };
}

export function readGlobalSidecarStore(): GlobalSidecarStoreData {
  try {
    if (!fs.existsSync(SIDECAR_STORE_PATH)) {
      const initial = createInitialStore();
      writeGlobalSidecarStore(initial);
      return initial;
    }
    const raw = JSON.parse(fs.readFileSync(SIDECAR_STORE_PATH, 'utf8')) as Partial<GlobalSidecarStoreData>;
    const base = createInitialStore();
    return {
      branch_admins: Array.isArray(raw.branch_admins) && raw.branch_admins.length > 0
        ? raw.branch_admins
        : base.branch_admins,
      deactivated_branch_admin_ids: Array.isArray(raw.deactivated_branch_admin_ids)
        ? raw.deactivated_branch_admin_ids
        : [],
      consultation_types: Array.isArray(raw.consultation_types)
        ? raw.consultation_types
        : base.consultation_types,
      consultation_type_updates:
        raw.consultation_type_updates && typeof raw.consultation_type_updates === 'object'
          ? raw.consultation_type_updates
          : {},
      deactivated_ctype_ids: Array.isArray(raw.deactivated_ctype_ids)
        ? raw.deactivated_ctype_ids
        : [],
      created_departments: Array.isArray(raw.created_departments) ? raw.created_departments : [],
      department_updates: raw.department_updates && typeof raw.department_updates === 'object' ? raw.department_updates : {},
      deactivated_dept_ids: Array.isArray(raw.deactivated_dept_ids) ? raw.deactivated_dept_ids : [],
      created_doctors: Array.isArray(raw.created_doctors) ? raw.created_doctors : [],
      doctor_updates: raw.doctor_updates && typeof raw.doctor_updates === 'object' ? raw.doctor_updates : {},
      deactivated_doctor_ids: Array.isArray(raw.deactivated_doctor_ids) ? raw.deactivated_doctor_ids : [],
      global_slots: Array.isArray(raw.global_slots) ? raw.global_slots : [],
      global_appointments: Array.isArray(raw.global_appointments) ? raw.global_appointments : [],
      global_payments: Array.isArray(raw.global_payments) ? raw.global_payments : [],
    };
  } catch {
    const initial = createInitialStore();
    writeGlobalSidecarStore(initial);
    return initial;
  }
}

export function writeGlobalSidecarStore(data: GlobalSidecarStoreData): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SIDECAR_STORE_PATH, JSON.stringify(data, null, 2), 'utf8');
}

export function findBranchAdminByEmail(
  email: string,
  branches: import('../src/types/opd.ts').GlobalBranch[] = [],
): BranchAdminRecord | undefined {
  const clean = email.trim().toLowerCase();
  if (!clean) return undefined;
  const store = readGlobalSidecarStore();
  const deactivatedSet = new Set(store.deactivated_branch_admin_ids.map(Number));
  const match = store.branch_admins.find(
    (a) =>
      a.portal_email.trim().toLowerCase() === clean &&
      a.portal_status !== 'INACTIVE' &&
      !deactivatedSet.has(Number(a.branch_admin_id)),
  );
  if (!match) return undefined;
  return branches.length > 0 ? reconcileBranchAdminsWithBranches([match], branches)[0] : match;
}

export function upsertBranchAdmin(entry: Omit<BranchAdminRecord, 'branch_admin_id'> & { branch_admin_id?: number }): BranchAdminRecord {
  const store = readGlobalSidecarStore();
  const cleanEmail = entry.portal_email.trim().toLowerCase();
  const existingIdx = store.branch_admins.findIndex(
    (a) =>
      a.portal_email.trim().toLowerCase() === cleanEmail ||
      (entry.branch_admin_id != null && Number(a.branch_admin_id) === Number(entry.branch_admin_id)),
  );
  const nextId =
    entry.branch_admin_id ||
    (existingIdx >= 0
      ? store.branch_admins[existingIdx].branch_admin_id
      : store.branch_admins.reduce((m, a) => Math.max(m, a.branch_admin_id || 5100), 5100) + 1);
  const record: BranchAdminRecord = {
    ...entry,
    branch_admin_id: nextId,
    user_id: entry.user_id ?? nextId,
    portal_email: cleanEmail,
    username: entry.username || cleanEmail.split('@')[0],
    portal_status: entry.portal_status || 'ACTIVE',
    created_on: entry.created_on || (existingIdx >= 0 ? store.branch_admins[existingIdx].created_on : new Date().toISOString()),
  };
  if (existingIdx >= 0) {
    store.branch_admins[existingIdx] = record;
  } else {
    store.branch_admins.push(record);
  }
  store.deactivated_branch_admin_ids = store.deactivated_branch_admin_ids.filter(
    (id) => Number(id) !== Number(nextId),
  );
  writeGlobalSidecarStore(store);
  return record;
}

export function updateBranchAdminRecord(
  branchAdminId: number,
  patch: Partial<BranchAdminRecord>,
  fallbackEmail?: string | null,
): BranchAdminRecord | null {
  const store = readGlobalSidecarStore();
  const cleanEmail = (fallbackEmail || patch.portal_email || '').trim().toLowerCase();
  const idx = store.branch_admins.findIndex(
    (a) =>
      Number(a.branch_admin_id) === Number(branchAdminId) ||
      (cleanEmail !== '' && a.portal_email.trim().toLowerCase() === cleanEmail),
  );
  if (idx < 0) return null;
  const existing = store.branch_admins[idx];
  const updated: BranchAdminRecord = {
    ...existing,
    ...patch,
    branch_admin_id: Number(branchAdminId),
  };
  store.branch_admins[idx] = updated;
  const trackedIds = Array.from(new Set([Number(branchAdminId), Number(existing.branch_admin_id)]));
  if (updated.portal_status === 'INACTIVE') {
    for (const tid of trackedIds) {
      if (!store.deactivated_branch_admin_ids.includes(tid)) {
        store.deactivated_branch_admin_ids.push(tid);
      }
    }
  } else {
    store.deactivated_branch_admin_ids = store.deactivated_branch_admin_ids.filter(
      (id) => !trackedIds.includes(Number(id)),
    );
  }
  writeGlobalSidecarStore(store);
  return updated;
}

export function deactivateBranchAdminById(
  branchAdminId: number,
  fallbackEmail?: string | null,
): BranchAdminRecord | null {
  return updateBranchAdminRecord(branchAdminId, { portal_status: 'INACTIVE' }, fallbackEmail);
}

export function applyConsultationTypeOverlays(
  baseTypes: GlobalConsultationType[],
  branches: import('../src/types/opd.ts').GlobalBranch[] = [],
): GlobalConsultationType[] {
  const store = readGlobalSidecarStore();
  return applyConsultationTypeOverlaysPure(
    baseTypes,
    store.consultation_types,
    store.consultation_type_updates,
    store.deactivated_ctype_ids,
    branches,
  );
}

export function applyDepartmentOverlays(baseDepts: GlobalBranchDepartment[]): GlobalBranchDepartment[] {
  const store = readGlobalSidecarStore();
  const deactivated = new Set(store.deactivated_dept_ids.map(Number));
  const combined = [...baseDepts];
  const seenIds = new Set(combined.map((d) => Number(d.global_dept_id)));
  for (const created of store.created_departments) {
    if (!seenIds.has(Number(created.global_dept_id))) {
      combined.push(created);
      seenIds.add(Number(created.global_dept_id));
    }
  }
  return combined
    .filter((d) => !deactivated.has(Number(d.global_dept_id)) && d.is_active !== 'N')
    .map((d) => {
      const patch = store.department_updates[Number(d.global_dept_id)];
      return patch ? { ...d, ...patch } : d;
    });
}

export function applyDoctorOverlays(baseDoctors: GlobalBranchDoctor[]): GlobalBranchDoctor[] {
  const store = readGlobalSidecarStore();
  const deactivated = new Set(store.deactivated_doctor_ids.map(Number));
  const combined = [...baseDoctors];
  const seenIds = new Set(combined.map((d) => Number(d.global_doctor_id)));
  for (const created of store.created_doctors) {
    if (!seenIds.has(Number(created.global_doctor_id))) {
      combined.push(created);
      seenIds.add(Number(created.global_doctor_id));
    }
  }
  return combined
    .filter((d) => !deactivated.has(Number(d.global_doctor_id)) && d.is_active !== 'N')
    .map((d) => {
      const patch = store.doctor_updates[Number(d.global_doctor_id)];
      return patch ? { ...d, ...patch } : d;
    });
}
