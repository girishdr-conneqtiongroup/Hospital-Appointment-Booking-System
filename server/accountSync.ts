import type { Doctor, GlobalBranchDoctor } from '../src/types/opd.ts';

export function derivePortalEmailSlug(firstName: string, lastName: string): string {
  const cleanFirst = String(firstName || '')
    .replace(/^dr\.?\s*/i, '')
    .trim();
  const cleanLast = String(lastName || '').trim();
  const combined = [cleanFirst, cleanLast].filter(Boolean).join('.');
  const slug = combined
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return slug || 'doctor';
}

export function resolveDoctorPortalEmail(input: {
  doctorId: number;
  firstName: string;
  lastName: string;
  explicitEmail?: string | null;
  takenEmails?: Set<string>;
  isGlobalBranch?: boolean;
}): string {
  const explicit = String(input.explicitEmail || '').trim().toLowerCase();
  if (explicit) return explicit;

  const slug = derivePortalEmailSlug(input.firstName, input.lastName);
  const taken = input.takenEmails;

  if (!input.isGlobalBranch && input.doctorId === 2) {
    if (!taken || !taken.has('priya@hospital.com')) {
      return 'priya@hospital.com';
    }
  }

  const primary = `${slug}@hospital.com`;
  if (!taken || !taken.has(primary)) {
    return primary;
  }
  return `${slug}.${input.doctorId}@hospital.com`;
}

export function doesDoctorEmailMatch(input: {
  emailInput: string;
  doctorId: number;
  firstName: string;
  lastName: string;
  isGlobalBranch?: boolean;
  explicitEmail?: string | null;
}): boolean {
  const target = String(input.emailInput || '').trim().toLowerCase();
  if (!target) return false;

  const explicit = String(input.explicitEmail || '').trim().toLowerCase();
  if (explicit && target === explicit) return true;

  const slug = derivePortalEmailSlug(input.firstName, input.lastName);
  if (target === `${slug}@hospital.com`) return true;
  if (target === `${slug}.${input.doctorId}@hospital.com`) return true;
  if (!input.isGlobalBranch && input.doctorId === 2 && target === 'priya@hospital.com') {
    return true;
  }
  return false;
}

export function normalizeComparableDoctorName(name: string): string {
  return String(name || '')
    .replace(/^dr\.?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function resolveGlobalBranchDoctorByCredentials(input: {
  emailInput: string;
  fullNameInput: string;
  globalDoctors: GlobalBranchDoctor[];
}): GlobalBranchDoctor | undefined {
  const cleanEmail = String(input.emailInput || '').trim().toLowerCase();
  const cleanName = normalizeComparableDoctorName(input.fullNameInput);
  if (!cleanEmail || !cleanName) return undefined;

  return input.globalDoctors.find((gd) => {
    if (gd.is_active === 'N') return false;
    const gdName = normalizeComparableDoctorName(`${gd.first_name} ${gd.last_name}`);
    if (gdName !== cleanName) return false;
    return doesDoctorEmailMatch({
      emailInput: cleanEmail,
      doctorId: gd.global_doctor_id,
      firstName: gd.first_name,
      lastName: gd.last_name,
      isGlobalBranch: true,
    });
  });
}

export function resolveHqDoctorByCredentials(input: {
  emailInput: string;
  fullNameInput: string;
  doctors: Doctor[];
}): Doctor | undefined {
  const cleanEmail = String(input.emailInput || '').trim().toLowerCase();
  const cleanName = normalizeComparableDoctorName(input.fullNameInput);
  if (!cleanEmail || !cleanName) return undefined;

  return input.doctors.find((d) => {
    if (d.is_active === 'N') return false;
    const dName = normalizeComparableDoctorName(`${d.first_name} ${d.last_name}`);
    if (dName !== cleanName) return false;
    return doesDoctorEmailMatch({
      emailInput: cleanEmail,
      doctorId: d.doctor_id,
      firstName: d.first_name,
      lastName: d.last_name,
      isGlobalBranch: false,
    });
  });
}

export function buildGlobalDoctorProfileAdapter(gd: GlobalBranchDoctor): Doctor {
  return {
    doctor_id: gd.global_doctor_id,
    department_id: gd.global_dept_id,
    department_name: gd.department_name || `Department #${gd.global_dept_id}`,
    first_name: gd.first_name,
    last_name: gd.last_name,
    specialization: gd.specialization ?? null,
    consultation_fee: Number(gd.local_consultation_fee || 0),
    tele_consult_flag: gd.tele_consult_flag === 'N' ? 'N' : 'Y',
    employment_type: gd.employment_type === 'PART_TIME' ? 'PART_TIME' : 'FULL_TIME',
    is_active: gd.is_active === 'N' ? 'N' : 'Y',
  };
}
