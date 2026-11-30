import { getSelectedBackendMode, getStoredSessionToken } from './apiClient';
import { normalizeOrdsError } from '../utils/rules';
import type {
  BranchAdminRecord,
  GlobalAppointment,
  GlobalBranch,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
  GlobalBranchReferral,
  GlobalBranchUtilisation,
  GlobalCity,
  GlobalConsultationType,
  GlobalCountry,
  GlobalNetworkPayload,
  GlobalPatientProfile,
  GlobalPayment,
  GlobalSlot,
  GlobalState,
} from '../types/opd';

async function callGlobal<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredSessionToken();
  const res = await fetch(`/api/global/${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'X-Backend-Mode': getSelectedBackendMode(),
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }
  const status = String((parsed as { status?: string })?.status || '').toLowerCase();
  if (!res.ok || status === 'error') {
    throw new Error(normalizeOrdsError(parsed, `Global request failed (${res.status})`));
  }
  return parsed as T;
}

export const globalApi = {
  getPublicOverview() {
    return callGlobal<{
      status: string;
      countries: GlobalCountry[];
      states: GlobalState[];
      cities: GlobalCity[];
      branches: GlobalBranch[];
      global_departments: GlobalBranchDepartment[];
      global_doctors: GlobalBranchDoctor[];
    }>('public-overview');
  },

  getNetwork(): Promise<GlobalNetworkPayload> {
    return callGlobal<GlobalNetworkPayload>('network');
  },

  createCountry(input: {
    country_code: string;
    country_name: string;
    currency_code: string;
    currency_symbol: string;
    phone_dial_code: string;
    default_timezone: string;
    fx_rate_to_inr: number;
  }) {
    return callGlobal<{ status: string; country_id?: number }>('countries', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createState(input: { country_id: number; state_code: string; state_name: string }) {
    return callGlobal<{ status: string; state_id?: number }>('states', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createCity(input: {
    country_id: number;
    state_id: number;
    city_code: string;
    city_name: string;
    timezone_iana: string;
  }) {
    return callGlobal<{ status: string; city_id?: number }>('cities', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createBranch(input: {
    country_id: number;
    state_id: number;
    city_id: number;
    branch_code: string;
    branch_name: string;
    city: string;
    address_line?: string;
    postal_code?: string;
    phone?: string;
    email?: string;
    timezone_iana: string;
    currency_code: string;
    branch_tier: 'FLAGSHIP_HQ' | 'REGIONAL_HUB' | 'CITY_CLINIC';
    bed_capacity: number;
    emergency_24x7: 'Y' | 'N';
    telehealth_enabled: 'Y' | 'N';
  }) {
    return callGlobal<{ status: string; branch_id?: number }>('branches', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createGlobalDepartment(input: {
    branch_id: number;
    department_code: string;
    department_name: string;
    description?: string;
    is_specialized?: 'Y' | 'N';
    local_consultation_fee?: number | null;
  }) {
    return callGlobal<{ status: string; global_dept_id?: number }>('global-departments', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateGlobalDepartment(
    globalDeptId: number,
    input: {
      branch_id: number;
      department_code?: string;
      department_name: string;
      description?: string;
      is_specialized?: 'Y' | 'N';
      local_consultation_fee?: number | null;
    },
  ) {
    return callGlobal<{ status: string }>(`global-departments/${globalDeptId}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  deactivateGlobalDepartment(globalDeptId: number, branchId: number) {
    return callGlobal<{ status: string }>(`global-departments/${globalDeptId}?branch_id=${branchId}`, {
      method: 'DELETE',
    });
  },

  createGlobalDoctor(input: {
    branch_id: number;
    global_dept_id: number;
    first_name: string;
    last_name: string;
    specialization?: string;
    local_consultation_fee: number;
    currency_code?: string;
    tele_consult_flag?: 'Y' | 'N';
    employment_type?: string;
    login_email?: string;
    initial_password?: string;
  }) {
    return callGlobal<{
      status: string;
      global_doctor_id?: number;
      login_email?: string;
      portal_login_ready?: boolean;
    }>('global-doctors', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateGlobalDoctor(
    globalDoctorId: number,
    input: {
      branch_id: number;
      global_dept_id: number;
      first_name: string;
      last_name: string;
      specialization?: string;
      local_consultation_fee: number;
      currency_code?: string;
      tele_consult_flag?: 'Y' | 'N';
      employment_type?: string;
    },
  ) {
    return callGlobal<{ status: string }>(`global-doctors/${globalDoctorId}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  deactivateGlobalDoctor(globalDoctorId: number, branchId: number) {
    return callGlobal<{ status: string }>(`global-doctors/${globalDoctorId}?branch_id=${branchId}`, {
      method: 'DELETE',
    });
  },

  async getBranchAdmins(): Promise<BranchAdminRecord[]> {
    return (await callGlobal<{ items?: BranchAdminRecord[] }>('branch-admins')).items ?? [];
  },

  assignBranchAdmin(input: {
    branch_id: number;
    full_name: string;
    portal_email: string;
    phone_number?: string;
    password?: string;
  }) {
    return callGlobal<{ status: string; branch_admin?: BranchAdminRecord }>('branch-admins', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateBranchAdmin(
    branchAdminId: number,
    input: {
      branch_id?: number;
      full_name?: string;
      phone_number?: string | null;
      portal_status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
    },
  ) {
    return callGlobal<{ status: string; branch_admin?: BranchAdminRecord }>(
      `branch-admins/${branchAdminId}`,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      },
    );
  },

  deactivateBranchAdmin(branchAdminId: number) {
    return callGlobal<{ status: string; message?: string }>(`branch-admins/${branchAdminId}`, {
      method: 'DELETE',
    });
  },

  async getGlobalConsultationTypes(branchId?: number): Promise<GlobalConsultationType[]> {
    const qs = branchId ? `?branch_id=${branchId}` : '';
    return (
      (await callGlobal<{ items?: GlobalConsultationType[] }>(`global-consultation-types${qs}`))
        .items ?? []
    );
  },

  createGlobalConsultationType(input: {
    branch_id: number;
    global_dept_id: number;
    consultation_type_name: string;
    description?: string;
    duration_mins: number;
    local_consultation_fee?: number | null;
    currency_code?: string;
  }) {
    return callGlobal<{ status: string; global_ctype_id?: number }>(
      'global-consultation-types',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  },

  updateGlobalConsultationType(
    globalCtypeId: number,
    input: {
      branch_id: number;
      global_dept_id: number;
      consultation_type_name: string;
      description?: string;
      duration_mins: number;
      local_consultation_fee?: number | null;
    },
  ) {
    return callGlobal<{ status: string }>(`global-consultation-types/${globalCtypeId}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  deactivateGlobalConsultationType(globalCtypeId: number, branchId: number) {
    return callGlobal<{ status: string }>(
      `global-consultation-types/${globalCtypeId}?branch_id=${branchId}`,
      { method: 'DELETE' },
    );
  },

  assignHqDepartmentToBranch(input: {
    branch_id: number;
    department_id: number;
    is_specialized?: 'Y' | 'N';
    local_consultation_fee?: number | null;
    is_active?: 'Y' | 'N';
  }) {
    return callGlobal<{ status: string }>('branch-departments', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  assignHqDoctorToBranch(input: {
    doctor_id: number;
    branch_id: number;
    is_primary_branch?: 'Y' | 'N';
    local_consultation_fee?: number | null;
    is_active?: 'Y' | 'N';
  }) {
    return callGlobal<{ status: string }>('doctor-branches', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async getSlots(branchId?: number): Promise<GlobalSlot[]> {
    const qs = branchId ? `?branch_id=${branchId}` : '';
    return (await callGlobal<{ items?: GlobalSlot[] }>(`slots${qs}`)).items ?? [];
  },

  createSlot(input: {
    doctor_id: number;
    branch_id: number;
    slot_date: string;
    start_time: string;
    end_time: string;
    max_patients_per_slot?: number;
  }) {
    return callGlobal<{ status: string; slot_id?: number }>('slots', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async getAppointments(branchId?: number): Promise<GlobalAppointment[]> {
    const qs = branchId ? `?branch_id=${branchId}` : '';
    return (await callGlobal<{ items?: GlobalAppointment[] }>(`appointments${qs}`)).items ?? [];
  },

  bookAppointment(input: {
    patient_id?: number;
    slot_id: number;
    branch_id: number;
    booking_source?: 'ONLINE' | 'WALK_IN';
    consultation_mode?: 'ONLINE' | 'FACE_TO_FACE';
  }) {
    return callGlobal<{ status: string; appointment_id?: number; appointment_ref?: string }>(
      'appointments',
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  async getPayments(branchId?: number): Promise<GlobalPayment[]> {
    const qs = branchId ? `?branch_id=${branchId}` : '';
    return (await callGlobal<{ items?: GlobalPayment[] }>(`payments${qs}`)).items ?? [];
  },

  recordPayment(input: {
    appointment_id: number;
    branch_id: number;
    payment_method: string;
    local_currency: string;
    local_amount: number;
    base_inr_amount: number;
    fx_rate_to_inr: number;
  }) {
    return callGlobal<{ status: string; payment_id?: number; payment_ref?: string }>('payments', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async getPatientProfiles(): Promise<GlobalPatientProfile[]> {
    return (await callGlobal<{ items?: GlobalPatientProfile[] }>('patient-profiles')).items ?? [];
  },

  upsertPatientProfile(input: {
    patient_id?: number;
    country_id?: number | null;
    home_branch_id?: number | null;
    city?: string | null;
    address_line?: string | null;
    postal_code?: string | null;
    preferred_currency?: string | null;
  }) {
    return callGlobal<{ status: string }>('patient-profiles', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async getReferrals(): Promise<GlobalBranchReferral[]> {
    return (await callGlobal<{ items?: GlobalBranchReferral[] }>('referrals')).items ?? [];
  },

  createReferral(input: {
    patient_id: number;
    patient_name: string;
    source_branch_id: number;
    target_branch_id: number;
    department_id: number;
    doctor_id?: number | null;
    priority: 'ROUTINE' | 'URGENT' | 'EMERGENCY';
    clinical_reason: string;
    notes?: string;
  }) {
    return callGlobal<{ status: string; referral_id?: number; referral_ref?: string }>('referrals', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async getBranchUtilisation(): Promise<GlobalBranchUtilisation[]> {
    return (
      (await callGlobal<{ items?: GlobalBranchUtilisation[] }>('reports/branch-utilisation'))
        .items ?? []
    );
  },
};
