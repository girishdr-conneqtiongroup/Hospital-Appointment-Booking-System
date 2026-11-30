import type {
  Appointment,
  BranchAdminRecord,
  BranchTier,
  GlobalAppointment,
  GlobalBranch,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
  GlobalCity,
  GlobalConsultationType,
  GlobalCountry,
  GlobalSlot,
  GlobalState,
} from '../types/opd.ts';
import { DEFAULT_HOSPITAL_TIMEZONE, isSlotEndExpired } from './calendar.ts';
import { isAppointmentHoldExpired } from './rules.ts';

export const BRANCH_TIER_LABELS: Record<BranchTier, string> = {
  FLAGSHIP_HQ: 'Flagship HQ',
  REGIONAL_HUB: 'Regional Hub',
  CITY_CLINIC: 'City Clinic',
};

export function formatGlobalCurrency(
  amount: number | null | undefined,
  currencyCode = 'INR',
  currencySymbol?: string,
): string {
  const numeric = Number(amount ?? 0);
  if (!Number.isFinite(numeric)) return `${currencySymbol || currencyCode} 0`;
  const code = String(currencyCode || 'INR').trim().toUpperCase();
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: code === 'INR' ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(numeric);

  if (code === 'INR') return `Rs. ${formatted}`;
  if (currencySymbol && currencySymbol !== code) return `${currencySymbol} ${formatted}`;
  return `${code} ${formatted}`;
}

export function convertLocalToInr(localAmount: number, fxRateToInr = 1): number {
  const amt = Number(localAmount);
  const fx = Number(fxRateToInr);
  if (!Number.isFinite(amt) || amt <= 0) return 0;
  if (!Number.isFinite(fx) || fx <= 0) return Math.round(amt * 100) / 100;
  return Math.round(amt * fx * 100) / 100;
}

export function convertInrToLocal(inrAmount: number, fxRateToInr = 1): number {
  const amt = Number(inrAmount);
  const fx = Number(fxRateToInr);
  if (!Number.isFinite(amt) || amt <= 0) return 0;
  if (!Number.isFinite(fx) || fx <= 0) return Math.round(amt * 100) / 100;
  return Math.round((amt / fx) * 100) / 100;
}

export function filterStatesByCountry(
  states: GlobalState[],
  countryId: number | string | null | undefined,
): GlobalState[] {
  if (!countryId || countryId === 'ALL') return states;
  const cid = Number(countryId);
  return states.filter((s) => Number(s.country_id) === cid);
}

export function filterCitiesByStateOrCountry(
  cities: GlobalCity[],
  opts: { countryId?: number | string | null; stateId?: number | string | null },
): GlobalCity[] {
  return cities.filter((city) => {
    if (opts.countryId && opts.countryId !== 'ALL' && Number(city.country_id) !== Number(opts.countryId)) {
      return false;
    }
    if (opts.stateId && opts.stateId !== 'ALL' && Number(city.state_id) !== Number(opts.stateId)) {
      return false;
    }
    return true;
  });
}

export function filterBranchesByHierarchy(
  branches: GlobalBranch[],
  opts: {
    countryId?: number | string | null;
    stateId?: number | string | null;
    cityId?: number | string | null;
    search?: string;
    tier?: string;
    telehealthOnly?: boolean;
    emergencyOnly?: boolean;
  },
): GlobalBranch[] {
  const q = (opts.search || '').trim().toLowerCase();
  return branches.filter((b) => {
    if (opts.countryId && opts.countryId !== 'ALL' && Number(b.country_id) !== Number(opts.countryId)) {
      return false;
    }
    if (opts.stateId && opts.stateId !== 'ALL' && Number(b.state_id) !== Number(opts.stateId)) {
      return false;
    }
    if (opts.cityId && opts.cityId !== 'ALL' && Number(b.city_id) !== Number(opts.cityId)) {
      return false;
    }
    if (opts.tier && opts.tier !== 'ALL' && (b.branch_tier || 'CITY_CLINIC') !== opts.tier) {
      return false;
    }
    if (opts.telehealthOnly && b.telehealth_enabled !== 'Y') {
      return false;
    }
    if (opts.emergencyOnly && b.emergency_24x7 !== 'Y') {
      return false;
    }
    if (q) {
      const hay = `${b.branch_name} ${b.branch_code} ${b.city} ${b.state_name || ''} ${b.country_name} ${b.address_line || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function getBranchDepartments(
  departments: GlobalBranchDepartment[],
  branchId: number | null | undefined,
): GlobalBranchDepartment[] {
  if (!branchId) return [];
  return departments.filter((d) => Number(d.branch_id) === Number(branchId) && d.is_active !== 'N');
}

export function getBranchDoctors(
  doctors: GlobalBranchDoctor[],
  branchId: number | null | undefined,
  globalDeptId?: number | string | null,
): GlobalBranchDoctor[] {
  if (!branchId) return [];
  return doctors.filter((doc) => {
    if (Number(doc.branch_id) !== Number(branchId) || doc.is_active === 'N') return false;
    if (globalDeptId && globalDeptId !== 'ALL' && Number(doc.global_dept_id) !== Number(globalDeptId)) {
      return false;
    }
    return true;
  });
}

export function filterConfirmedActiveGlobalSlots(
  slots: GlobalSlot[],
  options: {
    selectedDeptId?: string;
    branchTimezone?: string | null;
    branchDoctors?: GlobalBranchDoctor[];
    now?: Date;
  } = {},
): GlobalSlot[] {
  const tz = options.branchTimezone || DEFAULT_HOSPITAL_TIMEZONE;
  const now = options.now ?? new Date();
  const deptId = options.selectedDeptId;
  const deptDoctorIds =
    deptId && deptId !== 'ALL' && options.branchDoctors
      ? new Set(
          options.branchDoctors
            .filter((d) => String(d.global_dept_id) === String(deptId))
            .map((d) => Number(d.global_doctor_id)),
        )
      : null;

  return slots
    .filter((s) => {
      if (s.status !== 'AVAILABLE') return false;
      if (Number(s.booked_patients || 0) >= Number(s.max_patients_per_slot || 1)) {
        return false;
      }
      if (s.confirmed_by_doctor !== 'Y') return false;
      if (
        isSlotEndExpired(
          s.slot_date,
          s.start_time,
          s.end_time,
          now,
          s.branch_timezone || tz,
        )
      ) {
        return false;
      }
      if (deptId && deptId !== 'ALL') {
        const matchesSlotDept = String(s.department_id) === String(deptId);
        const matchesDeptDoctor =
          deptDoctorIds !== null && deptDoctorIds.has(Number(s.doctor_id));
        if (!matchesSlotDept && !matchesDeptDoctor) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const da = String(a.slot_date || '').slice(0, 10);
      const db = String(b.slot_date || '').slice(0, 10);
      if (da !== db) return da.localeCompare(db);
      return String(a.start_time || '').localeCompare(String(b.start_time || ''));
    });
}

export function resolveHeadquartersBranch(branches: GlobalBranch[]): GlobalBranch | null {
  return (
    branches.find((b) => b.is_headquarters === 'Y') ||
    branches.find((b) => b.branch_code === 'IN-BLR-HQ') ||
    branches[0] ||
    null
  );
}

export function resolveBranchOrHqFallback(
  branches: GlobalBranch[],
  branchId: number | null | undefined,
): { branch: GlobalBranch | null; resolution: 'LINKED' | 'HQ_DEFAULT' } {
  if (branchId) {
    const matched = branches.find((b) => Number(b.branch_id) === Number(branchId));
    if (matched) return { branch: matched, resolution: 'LINKED' };
  }
  return { branch: resolveHeadquartersBranch(branches), resolution: 'HQ_DEFAULT' };
}

export function getLocalTimeInTimezone(timezoneIana: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezoneIana || 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(now);
  } catch {
    return now.toISOString().slice(11, 16);
  }
}

export function validateCreateCountryPayload(input: {
  country_code?: string;
  country_name?: string;
  currency_code?: string;
  fx_rate_to_inr?: number | string;
}): string | null {
  if (!input.country_code?.trim() || input.country_code.trim().length < 2) {
    return 'Country code (2-10 chars, e.g. JP, DE, AU) is required.';
  }
  if (!input.country_name?.trim()) return 'Country name is required.';
  if (!input.currency_code?.trim()) return 'Currency code (e.g. JPY, EUR, AUD) is required.';
  const fx = Number(input.fx_rate_to_inr);
  if (!Number.isFinite(fx) || fx <= 0) return 'FX rate to INR must be greater than 0.';
  return null;
}

export function validateCreateStatePayload(input: {
  country_id?: number | string;
  state_code?: string;
  state_name?: string;
}): string | null {
  if (!Number(input.country_id)) return 'Select a parent country.';
  if (!input.state_code?.trim()) return 'State / region code is required.';
  if (!input.state_name?.trim()) return 'State / region name is required.';
  return null;
}

export function validateCreateCityPayload(input: {
  country_id?: number | string;
  state_id?: number | string;
  city_code?: string;
  city_name?: string;
}): string | null {
  if (!Number(input.country_id)) return 'Select a parent country.';
  if (!Number(input.state_id)) return 'Select a parent state.';
  if (!input.city_code?.trim()) return 'City code is required.';
  if (!input.city_name?.trim()) return 'City name is required.';
  return null;
}

export function validateCreateBranchPayload(input: {
  country_id?: number | string;
  state_id?: number | string;
  city_id?: number | string;
  branch_code?: string;
  branch_name?: string;
  city?: string;
}): string | null {
  if (!Number(input.country_id)) return 'Select a country for the branch.';
  if (!Number(input.state_id)) return 'Select a state for the branch.';
  if (!Number(input.city_id)) return 'Select a city for the branch.';
  if (!input.branch_code?.trim()) return 'Branch code (e.g. IN-HYD-01) is required.';
  if (!input.branch_name?.trim()) return 'Branch name is required.';
  if (!input.city?.trim()) return 'City name is required.';
  return null;
}

export function validateCreateGlobalDepartmentPayload(input: {
  branch_id?: number | string;
  department_code?: string;
  department_name?: string;
  local_consultation_fee?: number | string;
}): string | null {
  if (!Number(input.branch_id)) return 'Select a hospital branch.';
  if (!input.department_code?.trim()) return 'Department code (e.g. CARD) is required.';
  if (!input.department_name?.trim()) return 'Department name is required.';
  if (input.local_consultation_fee !== undefined && input.local_consultation_fee !== '') {
    const fee = Number(input.local_consultation_fee);
    if (!Number.isFinite(fee) || fee < 0) return 'Consultation fee must be 0 or higher.';
  }
  return null;
}

export function validateCreateGlobalDoctorPayload(input: {
  branch_id?: number | string;
  global_dept_id?: number | string;
  first_name?: string;
  last_name?: string;
  local_consultation_fee?: number | string;
}): string | null {
  if (!Number(input.branch_id)) return 'Select a hospital branch.';
  if (!Number(input.global_dept_id)) return 'Select a branch department.';
  if (!input.first_name?.trim()) return 'Doctor first name is required.';
  if (!input.last_name?.trim()) return 'Doctor last name is required.';
  const fee = Number(input.local_consultation_fee);
  if (!Number.isFinite(fee) || fee <= 0) return 'Local consultation fee must be greater than 0.';
  return null;
}

export function summarizeNetworkCoverage(params: {
  countries: GlobalCountry[];
  states: GlobalState[];
  cities: GlobalCity[];
  branches: GlobalBranch[];
  globalDepartments: GlobalBranchDepartment[];
  globalDoctors: GlobalBranchDoctor[];
}) {
  return {
    activeCountries: params.countries.filter((c) => c.is_active !== 'N').length,
    activeStates: params.states.filter((s) => s.is_active !== 'N').length,
    activeCities: params.cities.filter((c) => c.is_active !== 'N').length,
    activeBranches: params.branches.filter((b) => b.is_active !== 'N').length,
    totalBeds: params.branches.reduce((acc, b) => acc + Number(b.bed_capacity ?? 0), 0),
    emergencyBranches: params.branches.filter((b) => b.emergency_24x7 === 'Y').length,
    telehealthBranches: params.branches.filter((b) => b.telehealth_enabled !== 'N').length,
    totalSpecialties: params.globalDepartments.length,
    totalGlobalDoctors: params.globalDoctors.length,
  };
}

export function mergeGlobalSlotsWithSidecar(
  remoteSlots: GlobalSlot[],
  remoteGlobalSlots: GlobalSlot[],
  sidecarSlots: GlobalSlot[],
  branchId?: number | null,
): GlobalSlot[] {
  const slotMap = new Map<number, GlobalSlot>();
  for (const s of remoteSlots) {
    slotMap.set(Number(s.slot_id), s);
  }
  for (const s of remoteGlobalSlots) {
    const id = Number(s.slot_id);
    // girish_global_api/v1/global-slots SQL already restricts WHERE gs.confirmed_by_doctor = 'Y'
    slotMap.set(id, {
      ...(slotMap.get(id) || {}),
      ...s,
      confirmed_by_doctor: s.confirmed_by_doctor ?? 'Y',
    });
  }
  for (const s of sidecarSlots) {
    if (branchId && Number(s.branch_id) !== Number(branchId)) continue;
    const id = Number(s.slot_id);
    slotMap.set(id, {
      ...(slotMap.get(id) || {}),
      ...s,
    });
  }
  return Array.from(slotMap.values());
}

export interface GlobalSidecarHoldSlice {
  global_slots: Array<GlobalSlot & { confirmed_by_doctor?: 'Y' | 'N' }>;
  global_appointments: GlobalAppointment[];
}

export function releaseGlobalSlotCapacityInMemory(
  slots: Array<GlobalSlot & { confirmed_by_doctor?: 'Y' | 'N' }>,
  slotId: number,
  fallbackSlot?: Partial<GlobalSlot>,
): Array<GlobalSlot & { confirmed_by_doctor?: 'Y' | 'N' }> {
  const idx = slots.findIndex((s) => Number(s.slot_id) === Number(slotId));
  if (idx >= 0) {
    const current = slots[idx];
    const nextBooked = Math.max(0, Number(current.booked_patients || 0) - 1);
    const maxCap = Math.max(1, Number(current.max_patients_per_slot || 1));
    const nextStatus =
      current.status === 'CANCELLED'
        ? 'CANCELLED'
        : nextBooked < maxCap
          ? 'AVAILABLE'
          : 'SOLD_OUT';
    const next = [...slots];
    next[idx] = {
      ...current,
      booked_patients: nextBooked,
      status: nextStatus,
      confirmed_by_doctor: current.confirmed_by_doctor ?? 'Y',
    };
    return next;
  }
  if (!fallbackSlot) return slots;
  return [
    ...slots,
    {
      slot_id: Number(slotId),
      doctor_id: Number(fallbackSlot.doctor_id || 0),
      doctor_name: fallbackSlot.doctor_name || `Doctor #${fallbackSlot.doctor_id || 0}`,
      department_id: Number(fallbackSlot.department_id || 0),
      department_name: fallbackSlot.department_name || 'OPD',
      slot_date: String(fallbackSlot.slot_date || ''),
      start_time: String(fallbackSlot.start_time || ''),
      end_time: String(fallbackSlot.end_time || ''),
      max_patients_per_slot: Math.max(1, Number(fallbackSlot.max_patients_per_slot || 1)),
      booked_patients: 0,
      status: 'AVAILABLE',
      confirmed_by_doctor: fallbackSlot.confirmed_by_doctor ?? 'Y',
      branch_id: Number(fallbackSlot.branch_id || 0),
      branch_code: String(fallbackSlot.branch_code || `BR-${fallbackSlot.branch_id || 0}`),
      branch_name: String(fallbackSlot.branch_name || 'CarePulse Global Branch'),
      branch_timezone: String(fallbackSlot.branch_timezone || DEFAULT_HOSPITAL_TIMEZONE),
      currency_code: String(fallbackSlot.currency_code || 'INR'),
      country_code: String(fallbackSlot.country_code || 'IN'),
      country_name: String(fallbackSlot.country_name || 'India'),
      branch_resolution: fallbackSlot.branch_resolution || 'LINKED',
    },
  ];
}

export function expireOverdueGlobalHoldsInMemory<T extends GlobalSidecarHoldSlice>(
  store: T,
  nowMs = Date.now(),
): {
  updated: boolean;
  expiredAppointments: GlobalAppointment[];
  nextStore: T;
} {
  const overdue = store.global_appointments.filter((a) => isAppointmentHoldExpired(a, nowMs));
  if (overdue.length === 0) {
    return { updated: false, expiredAppointments: [], nextStore: store };
  }
  const overdueIds = new Set(overdue.map((a) => Number(a.appointment_id)));
  let nextSlots = [...store.global_slots];
  for (const exp of overdue) {
    nextSlots = releaseGlobalSlotCapacityInMemory(nextSlots, exp.slot_id, {
      slot_id: exp.slot_id,
      doctor_id: exp.doctor_id,
      doctor_name: exp.doctor_name,
      department_id: exp.department_id,
      department_name: exp.department_name,
      slot_date: exp.slot_date,
      start_time: exp.start_time,
      end_time: exp.end_time,
      branch_id: exp.branch_id,
      branch_code: exp.branch_code,
      branch_name: exp.branch_name,
      branch_timezone: exp.branch_timezone,
      currency_code: exp.currency_code,
      country_code: exp.country_code,
      country_name: exp.country_name,
      branch_resolution: exp.branch_resolution,
      confirmed_by_doctor: 'Y',
    });
  }
  const nextAppts = store.global_appointments.map((a) =>
    overdueIds.has(Number(a.appointment_id))
      ? { ...a, status: 'CANCELLED' as const, hold_expires_at: null }
      : a,
  );
  return {
    updated: true,
    expiredAppointments: overdue,
    nextStore: {
      ...store,
      global_slots: nextSlots,
      global_appointments: nextAppts,
    },
  };
}

export function mergeCoreAndGlobalAppointments(
  coreAppointments: Appointment[],
  globalAppointments: GlobalAppointment[],
  globalDoctors: GlobalBranchDoctor[] = [],
  branches: GlobalBranch[] = [],
): Appointment[] {
  const globalById = new Map<number, GlobalAppointment>();
  const globalByRef = new Map<string, GlobalAppointment>();
  for (const ga of globalAppointments) {
    globalById.set(Number(ga.appointment_id), ga);
    if (ga.appointment_ref) globalByRef.set(ga.appointment_ref, ga);
  }
  const globalDocById = new Map<number, GlobalBranchDoctor>();
  for (const gd of globalDoctors) {
    globalDocById.set(Number(gd.global_doctor_id), gd);
  }
  const branchById = new Map<number, GlobalBranch>();
  for (const b of branches) {
    branchById.set(Number(b.branch_id), b);
  }

  const seenIds = new Set<number>();
  const seenRefs = new Set<string>();
  const merged: Appointment[] = [];

  for (const core of coreAppointments) {
    const id = Number(core.appointment_id);
    seenIds.add(id);
    if (core.appointment_ref) seenRefs.add(core.appointment_ref);
    const matchingGlobal =
      globalById.get(id) || (core.appointment_ref ? globalByRef.get(core.appointment_ref) : undefined);
    const branch = matchingGlobal ? branchById.get(Number(matchingGlobal.branch_id)) : undefined;
    merged.push({
      ...core,
      ...(matchingGlobal
        ? {
            branch_id: matchingGlobal.branch_id,
            branch_code: matchingGlobal.branch_code || branch?.branch_code || null,
            branch_name: matchingGlobal.branch_name || branch?.branch_name || null,
            branch_timezone: matchingGlobal.branch_timezone || branch?.timezone_iana || null,
            currency_code: matchingGlobal.currency_code || branch?.currency_code || null,
          }
        : {}),
    });
  }

  for (const ga of globalAppointments) {
    const id = Number(ga.appointment_id);
    if (seenIds.has(id)) continue;
    if (ga.appointment_ref && seenRefs.has(ga.appointment_ref)) continue;
    seenIds.add(id);
    if (ga.appointment_ref) seenRefs.add(ga.appointment_ref);
    const gd = globalDocById.get(Number(ga.doctor_id));
    const branch = branchById.get(Number(ga.branch_id));
    merged.push({
      appointment_id: id,
      appointment_ref: ga.appointment_ref,
      patient_id: ga.patient_id,
      patient_name: ga.patient_name,
      slot_id: ga.slot_id,
      status: ga.status,
      hold_expires_at: ga.hold_expires_at ?? null,
      created_on: ga.created_on,
      booking_source: ga.booking_source === 'WALK_IN' ? 'WALK_IN' : 'ONLINE',
      consultation_mode: ga.consultation_mode === 'ONLINE' ? 'ONLINE' : 'FACE_TO_FACE',
      slot_date: ga.slot_date ?? null,
      start_time: ga.start_time ?? null,
      end_time: ga.end_time ?? null,
      doctor_id: ga.doctor_id ?? null,
      doctor_name:
        ga.doctor_name ||
        (gd ? `Dr. ${gd.first_name} ${gd.last_name}` : null),
      department_id: ga.department_id ?? gd?.global_dept_id ?? null,
      department_name: ga.department_name || gd?.department_name || null,
      consultation_fee: gd?.local_consultation_fee ?? null,
      branch_id: ga.branch_id,
      branch_code: ga.branch_code || branch?.branch_code || null,
      branch_name: ga.branch_name || branch?.branch_name || null,
      branch_timezone: ga.branch_timezone || branch?.timezone_iana || null,
      currency_code: ga.currency_code || branch?.currency_code || gd?.currency_code || null,
    });
  }

  return merged.sort((a, b) => {
    const ta = a.created_on ? new Date(a.created_on).getTime() : 0;
    const tb = b.created_on ? new Date(b.created_on).getTime() : 0;
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
      return tb - ta;
    }
    return Number(b.appointment_id) - Number(a.appointment_id);
  });
}

export function reconcileBranchAdminsWithBranches(
  admins: BranchAdminRecord[],
  branches: GlobalBranch[],
): BranchAdminRecord[] {
  if (!branches.length) return admins;
  const byCode = new Map<string, GlobalBranch>();
  const byId = new Map<number, GlobalBranch>();
  for (const b of branches) {
    if (b.branch_code) byCode.set(b.branch_code.trim().toUpperCase(), b);
    byId.set(Number(b.branch_id), b);
  }
  return admins.map((adm) => {
    const codeKey = (adm.branch_code || '').trim().toUpperCase();
    const matched = (codeKey ? byCode.get(codeKey) : undefined) || byId.get(Number(adm.branch_id));
    if (!matched) return adm;
    return {
      ...adm,
      branch_id: Number(matched.branch_id),
      branch_code: matched.branch_code,
      branch_name: matched.branch_name,
      city: matched.city,
      currency_code: matched.currency_code,
      country_code: matched.country_code,
      country_name: matched.country_name,
    };
  });
}

export function reconcileConsultationTypesWithBranches(
  types: GlobalConsultationType[],
  branches: GlobalBranch[],
): GlobalConsultationType[] {
  if (!branches.length) return types;
  const byCode = new Map<string, GlobalBranch>();
  const byId = new Map<number, GlobalBranch>();
  for (const b of branches) {
    if (b.branch_code) byCode.set(b.branch_code.trim().toUpperCase(), b);
    byId.set(Number(b.branch_id), b);
  }
  return types.map((ct) => {
    const codeKey = (ct.branch_code || '').trim().toUpperCase();
    const matched = (codeKey ? byCode.get(codeKey) : undefined) || byId.get(Number(ct.branch_id));
    if (!matched) return ct;
    return {
      ...ct,
      branch_id: Number(matched.branch_id),
      branch_code: matched.branch_code,
      branch_name: matched.branch_name,
      city: matched.city,
      currency_code: matched.currency_code,
      country_code: matched.country_code,
      country_name: matched.country_name,
    };
  });
}

export function filterGlobalConsultationTypes(
  items: GlobalConsultationType[],
  opts: { branchId?: number | string | null; search?: string } = {},
): GlobalConsultationType[] {
  const q = (opts.search || '').trim().toLowerCase();
  return items.filter((ct) => {
    if (ct.is_active === 'N') return false;
    if (opts.branchId && opts.branchId !== 'ALL' && Number(ct.branch_id) !== Number(opts.branchId)) {
      return false;
    }
    if (q) {
      const hay = `${ct.consultation_type_name} ${ct.department_name || ''} ${ct.branch_name || ''} ${ct.branch_code || ''} ${ct.description || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function applyConsultationTypeOverlaysPure(
  baseTypes: GlobalConsultationType[],
  sidecarTypes: GlobalConsultationType[],
  updates: Record<number, Partial<GlobalConsultationType>> = {},
  deactivatedIds: number[] = [],
  branches: GlobalBranch[] = [],
): GlobalConsultationType[] {
  const deactivated = new Set(deactivatedIds.map(Number));
  const merged = new Map<number, GlobalConsultationType>();
  for (const ct of sidecarTypes) {
    merged.set(Number(ct.global_ctype_id), ct);
  }
  for (const ct of baseTypes) {
    const id = Number(ct.global_ctype_id);
    merged.set(id, { ...(merged.get(id) || {}), ...ct });
  }
  const overlaid = Array.from(merged.values())
    .map((ct) => {
      const patch = updates[Number(ct.global_ctype_id)];
      return patch ? { ...ct, ...patch } : ct;
    })
    .filter((ct) => !deactivated.has(Number(ct.global_ctype_id)) && ct.is_active !== 'N');

  return branches.length > 0 ? reconcileConsultationTypesWithBranches(overlaid, branches) : overlaid;
}

export function validateGlobalConsultationTypePayload(input: {
  branch_id?: number | string;
  consultation_type_name?: string;
  duration_mins?: number | string;
  local_consultation_fee?: number | string | null;
}): string | null {
  if (!Number(input.branch_id)) return 'Select a hospital branch.';
  if (!input.consultation_type_name?.trim()) return 'Consultation type name is required.';
  const dur = Number(input.duration_mins);
  if (!Number.isFinite(dur) || dur < 5 || dur > 240) {
    return 'Duration must be between 5 and 240 minutes.';
  }
  if (
    input.local_consultation_fee !== undefined &&
    input.local_consultation_fee !== null &&
    input.local_consultation_fee !== ''
  ) {
    const fee = Number(input.local_consultation_fee);
    if (!Number.isFinite(fee) || fee < 0) {
      return 'Consultation fee must be 0 or higher.';
    }
  }
  return null;
}

export function validateBranchAdminPayload(input: {
  branch_id?: number | string;
  full_name?: string;
  portal_email?: string;
}): string | null {
  if (!Number(input.branch_id)) return 'Select a target hospital branch.';
  if (!input.full_name?.trim()) return 'Branch Administrator full name is required.';
  const email = String(input.portal_email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) return 'Valid Branch Administrator email ID is required.';
  return null;
}


