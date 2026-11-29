import type {
  BranchTier,
  GlobalBranch,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
  GlobalCity,
  GlobalCountry,
  GlobalState,
} from '../types/opd.ts';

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
