import type { Express, NextFunction, Request, Response } from 'express';
import type {
  AuthUser,
  GlobalAppointment,
  GlobalBranch,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
  GlobalBranchReferral,
  GlobalBranchUtilisation,
  GlobalCity,
  GlobalCountry,
  GlobalPatientProfile,
  GlobalPayment,
  GlobalSlot,
  GlobalState,
  LegacyBranchDepartment,
  LegacyDoctorBranch,
} from '../src/types/opd.ts';
import {
  validateCreateBranchPayload,
  validateCreateCityPayload,
  validateCreateCountryPayload,
  validateCreateGlobalDepartmentPayload,
  validateCreateGlobalDoctorPayload,
  validateCreateStatePayload,
} from '../src/utils/globalBranch.ts';
import {
  hashPasswordScrypt,
  readRbacStore,
  recordRbacAuditLog,
  writeRbacStore,
} from './rbacStore.ts';
import { resolveDoctorPortalEmail } from './accountSync.ts';

export interface GlobalRouteDeps {
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  ordsBaseUrl: string;
}

type AuthedRequest = Request & { authUser: AuthUser };

export function deriveGlobalOrdsBaseUrl(ordsBaseUrl: string): string {
  const custom = (process.env.GLOBAL_ORDS_BASE_URL || '').trim().replace(/\/+$/, '');
  if (custom) return custom;
  if (/\/girish_opd_api\/v1$/i.test(ordsBaseUrl)) {
    return ordsBaseUrl.replace(/\/girish_opd_api\/v1$/i, '/girish_global_api/v1');
  }
  return `${ordsBaseUrl.replace(/\/+$/, '')}/../../girish_global_api/v1`;
}

export async function fetchGlobalBranchDoctors(ordsBaseUrl: string): Promise<GlobalBranchDoctor[]> {
  const globalBaseUrl = deriveGlobalOrdsBaseUrl(ordsBaseUrl);
  return fetchGlobalItems<GlobalBranchDoctor>(globalBaseUrl, 'global-doctors').catch(
    () => [] as GlobalBranchDoctor[],
  );
}

export async function fetchGlobalBranchSlotsAndAppointments(
  ordsBaseUrl: string,
  branchId?: number | null,
): Promise<{ slots: GlobalSlot[]; appointments: GlobalAppointment[] }> {
  const globalBaseUrl = deriveGlobalOrdsBaseUrl(ordsBaseUrl);
  const qs = branchId ? `?branch_id=${branchId}` : '';
  const [slots, appointments] = await Promise.all([
    fetchGlobalItems<GlobalSlot>(globalBaseUrl, `slots${qs}`).catch(() => [] as GlobalSlot[]),
    fetchGlobalItems<GlobalAppointment>(globalBaseUrl, `appointments${qs}`).catch(
      () => [] as GlobalAppointment[],
    ),
  ]);
  return { slots, appointments };
}

async function fetchGlobalOrdsJson<T>(
  globalBaseUrl: string,
  endpoint: string,
  init?: RequestInit,
): Promise<T> {
  const cleanEndpoint = endpoint.replace(/^\/+/, '');
  const url = `${globalBaseUrl}/${cleanEndpoint}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    if (text.trim()) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { message: text };
      }
    }
    if (!response.ok) {
      const msg = String(parsed.message || `Global ORDS returned HTTP ${response.status}`);
      const err = new Error(msg) as Error & { statusCode?: number };
      err.statusCode = response.status;
      throw err;
    }
    if (String(parsed.status || '').toLowerCase() === 'error') {
      const err = new Error(String(parsed.message || 'Global ORDS error')) as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }
    return parsed as T;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchGlobalItems<T>(globalBaseUrl: string, endpoint: string): Promise<T[]> {
  const sep = endpoint.includes('?') ? '&' : '?';
  const data = await fetchGlobalOrdsJson<{ items?: T[] }>(
    globalBaseUrl,
    `${endpoint}${sep}limit=500`,
  );
  return Array.isArray(data.items) ? data.items : [];
}

function sendErr(res: Response, err: unknown): void {
  const e = err as Error & { statusCode?: number };
  const code = e.statusCode && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500;
  res.status(code).json({ status: 'error', message: e.message || 'Global CarePulse request failed' });
}

export function registerGlobalRoutes(app: Express, deps: GlobalRouteDeps): void {
  const { requireAuth, ordsBaseUrl } = deps;
  const globalBaseUrl = deriveGlobalOrdsBaseUrl(ordsBaseUrl);
  const userOf = (req: Request) => (req as AuthedRequest).authUser;

  // Public non-PII catalog for RoleSelector landing showcase
  app.get('/api/global/public-overview', async (_req, res) => {
    try {
      const [countries, states, cities, branches, globalDepts, globalDocs] = await Promise.all([
        fetchGlobalItems<GlobalCountry>(globalBaseUrl, 'countries'),
        fetchGlobalItems<GlobalState>(globalBaseUrl, 'states'),
        fetchGlobalItems<GlobalCity>(globalBaseUrl, 'cities'),
        fetchGlobalItems<GlobalBranch>(globalBaseUrl, 'branches'),
        fetchGlobalItems<GlobalBranchDepartment>(globalBaseUrl, 'global-departments'),
        fetchGlobalItems<GlobalBranchDoctor>(globalBaseUrl, 'global-doctors'),
      ]);
      res.json({
        status: 'success',
        countries,
        states,
        cities,
        branches,
        global_departments: globalDepts,
        global_doctors: globalDocs,
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Combined authenticated global network bootstrap
  app.get('/api/global/network', requireAuth, async (_req, res) => {
    try {
      const [
        countries,
        states,
        cities,
        branches,
        globalDepartments,
        globalDoctors,
        branchDepartments,
        doctorBranches,
        utilisation,
      ] = await Promise.all([
        fetchGlobalItems<GlobalCountry>(globalBaseUrl, 'countries'),
        fetchGlobalItems<GlobalState>(globalBaseUrl, 'states'),
        fetchGlobalItems<GlobalCity>(globalBaseUrl, 'cities'),
        fetchGlobalItems<GlobalBranch>(globalBaseUrl, 'branches'),
        fetchGlobalItems<GlobalBranchDepartment>(globalBaseUrl, 'global-departments'),
        fetchGlobalItems<GlobalBranchDoctor>(globalBaseUrl, 'global-doctors'),
        fetchGlobalItems<LegacyBranchDepartment>(globalBaseUrl, 'branch-departments').catch(() => []),
        fetchGlobalItems<LegacyDoctorBranch>(globalBaseUrl, 'doctor-branches').catch(() => []),
        fetchGlobalItems<GlobalBranchUtilisation>(globalBaseUrl, 'reports/branch-utilisation').catch(() => []),
      ]);
      res.json({
        status: 'success',
        countries,
        states,
        cities,
        branches,
        global_departments: globalDepartments,
        global_doctors: globalDoctors,
        branch_departments: branchDepartments,
        doctor_branches: doctorBranches,
        utilisation,
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Countries
  app.get('/api/global/countries', requireAuth, async (_req, res) => {
    try {
      res.json({ status: 'success', items: await fetchGlobalItems<GlobalCountry>(globalBaseUrl, 'countries') });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/countries', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can add new countries.' });
      return;
    }
    const validationErr = validateCreateCountryPayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }
    try {
      const payload = {
        country_code: String(req.body.country_code).trim().toUpperCase(),
        country_name: String(req.body.country_name).trim(),
        currency_code: String(req.body.currency_code).trim().toUpperCase(),
        currency_symbol: String(req.body.currency_symbol || req.body.currency_code).trim(),
        phone_dial_code: String(req.body.phone_dial_code || '+1').trim(),
        default_timezone: String(req.body.default_timezone || 'UTC').trim(),
        fx_rate_to_inr: Number(req.body.fx_rate_to_inr || 1),
      };
      const result = await fetchGlobalOrdsJson<{ status: string; country_id?: number }>(
        globalBaseUrl,
        'countries',
        { method: 'POST', body: JSON.stringify(payload) },
      );
      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${payload.country_name} (${payload.country_code})`,
        action: 'GLOBAL_COUNTRY_CREATED',
        category: 'OPERATIONS',
        new_value: `${payload.currency_code} · FX ${payload.fx_rate_to_inr}`,
        details: `${user.full_name} added country ${payload.country_name} (${payload.country_code}) to Global CarePulse.`,
        severity: 'info',
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // States
  app.get('/api/global/states', requireAuth, async (_req, res) => {
    try {
      res.json({ status: 'success', items: await fetchGlobalItems<GlobalState>(globalBaseUrl, 'states') });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/states', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can add new states or regions.' });
      return;
    }
    const validationErr = validateCreateStatePayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }
    try {
      const payload = {
        country_id: Number(req.body.country_id),
        state_code: String(req.body.state_code).trim().toUpperCase(),
        state_name: String(req.body.state_name).trim(),
      };
      const result = await fetchGlobalOrdsJson<{ status: string; state_id?: number }>(
        globalBaseUrl,
        'states',
        { method: 'POST', body: JSON.stringify(payload) },
      );
      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${payload.state_name} (${payload.state_code})`,
        action: 'GLOBAL_STATE_CREATED',
        category: 'OPERATIONS',
        details: `${user.full_name} added state/region ${payload.state_name} (${payload.state_code}).`,
        severity: 'info',
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Cities
  app.get('/api/global/cities', requireAuth, async (_req, res) => {
    try {
      res.json({ status: 'success', items: await fetchGlobalItems<GlobalCity>(globalBaseUrl, 'cities') });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/cities', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can add new cities.' });
      return;
    }
    const validationErr = validateCreateCityPayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }
    try {
      const payload = {
        country_id: Number(req.body.country_id),
        state_id: Number(req.body.state_id),
        city_code: String(req.body.city_code).trim().toUpperCase(),
        city_name: String(req.body.city_name).trim(),
        timezone_iana: String(req.body.timezone_iana || 'UTC').trim(),
      };
      const result = await fetchGlobalOrdsJson<{ status: string; city_id?: number }>(
        globalBaseUrl,
        'cities',
        { method: 'POST', body: JSON.stringify(payload) },
      );
      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${payload.city_name} (${payload.city_code})`,
        action: 'GLOBAL_CITY_CREATED',
        category: 'OPERATIONS',
        details: `${user.full_name} added city ${payload.city_name} (${payload.timezone_iana}).`,
        severity: 'info',
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Branches
  app.get('/api/global/branches', requireAuth, async (_req, res) => {
    try {
      res.json({ status: 'success', items: await fetchGlobalItems<GlobalBranch>(globalBaseUrl, 'branches') });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/branches', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can create hospital branches.' });
      return;
    }
    const validationErr = validateCreateBranchPayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }
    try {
      const payload = {
        country_id: Number(req.body.country_id),
        state_id: Number(req.body.state_id),
        city_id: Number(req.body.city_id),
        branch_code: String(req.body.branch_code).trim().toUpperCase(),
        branch_name: String(req.body.branch_name).trim(),
        city: String(req.body.city).trim(),
        address_line: String(req.body.address_line || '').trim(),
        postal_code: String(req.body.postal_code || '').trim(),
        phone: String(req.body.phone || '').trim(),
        email: String(req.body.email || '').trim(),
        timezone_iana: String(req.body.timezone_iana || 'UTC').trim(),
        currency_code: String(req.body.currency_code || 'USD').trim().toUpperCase(),
        branch_tier: String(req.body.branch_tier || 'CITY_CLINIC').trim().toUpperCase(),
        bed_capacity: Number(req.body.bed_capacity || 40),
        emergency_24x7: req.body.emergency_24x7 === 'Y' ? 'Y' : 'N',
        telehealth_enabled: req.body.telehealth_enabled === 'N' ? 'N' : 'Y',
      };
      const result = await fetchGlobalOrdsJson<{ status: string; branch_id?: number }>(
        globalBaseUrl,
        'branches',
        { method: 'POST', body: JSON.stringify(payload) },
      );
      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${payload.branch_name} (${payload.branch_code})`,
        action: 'GLOBAL_BRANCH_CREATED',
        category: 'OPERATIONS',
        new_value: `${payload.city} · ${payload.branch_tier}`,
        details: `${user.full_name} commissioned new hospital branch ${payload.branch_name} (${payload.branch_code}) in ${payload.city}.`,
        severity: 'info',
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Branch-Distinct Departments
  app.get('/api/global/global-departments', requireAuth, async (_req, res) => {
    try {
      res.json({
        status: 'success',
        items: await fetchGlobalItems<GlobalBranchDepartment>(globalBaseUrl, 'global-departments'),
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-departments', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({
        status: 'error',
        message: 'Only Super Admin or Administrator can add branch departments.',
      });
      return;
    }
    const validationErr = validateCreateGlobalDepartmentPayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }
    try {
      const payload = {
        branch_id: Number(req.body.branch_id),
        department_code: String(req.body.department_code).trim().toUpperCase(),
        department_name: String(req.body.department_name).trim(),
        description: String(req.body.description || '').trim(),
        is_specialized: req.body.is_specialized === 'N' ? 'N' : 'Y',
        local_consultation_fee:
          req.body.local_consultation_fee !== undefined && req.body.local_consultation_fee !== ''
            ? Number(req.body.local_consultation_fee)
            : null,
      };
      const result = await fetchGlobalOrdsJson<{ status: string; global_dept_id?: number }>(
        globalBaseUrl,
        'global-departments',
        { method: 'POST', body: JSON.stringify(payload) },
      );
      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${payload.department_name} (${payload.department_code})`,
        action: 'GLOBAL_DEPARTMENT_CREATED',
        category: 'OPERATIONS',
        details: `${user.full_name} added branch department ${payload.department_name} (${payload.department_code}) to branch #${payload.branch_id}.`,
        severity: 'info',
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Branch-Distinct Doctors
  app.get('/api/global/global-doctors', requireAuth, async (_req, res) => {
    try {
      res.json({
        status: 'success',
        items: await fetchGlobalItems<GlobalBranchDoctor>(globalBaseUrl, 'global-doctors'),
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-doctors', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({
        status: 'error',
        message: 'Only Super Admin or Administrator can add branch doctors.',
      });
      return;
    }
    const validationErr = validateCreateGlobalDoctorPayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }
    const store = readRbacStore();
    const minLen = Math.max(6, Number(store.security_settings.min_password_length || 6));
    const explicitEmail = String(req.body?.login_email || '').trim().toLowerCase();
    const initialPassword = String(
      req.body?.initial_password || process.env.DEMO_DOCTOR_PASSWORD || 'Doctor@123',
    );
    if (req.body?.initial_password && initialPassword.length < minLen) {
      res.status(400).json({
        status: 'error',
        message: `Initial login password must be at least ${minLen} characters.`,
      });
      return;
    }

    try {
      const payload = {
        branch_id: Number(req.body.branch_id),
        global_dept_id: Number(req.body.global_dept_id),
        first_name: String(req.body.first_name).trim(),
        last_name: String(req.body.last_name).trim(),
        specialization: String(req.body.specialization || '').trim(),
        local_consultation_fee: Number(req.body.local_consultation_fee),
        currency_code: req.body.currency_code
          ? String(req.body.currency_code).trim().toUpperCase()
          : undefined,
        tele_consult_flag: req.body.tele_consult_flag === 'N' ? 'N' : 'Y',
        employment_type: String(req.body.employment_type || 'FULL_TIME').trim().toUpperCase(),
      };
      const result = await fetchGlobalOrdsJson<{ status: string; global_doctor_id?: number }>(
        globalBaseUrl,
        'global-doctors',
        { method: 'POST', body: JSON.stringify(payload) },
      );

      const globalDoctorId = Number(result.global_doctor_id || 0);
      const [allBranches, allGlobalDocs] = await Promise.all([
        fetchGlobalItems<GlobalBranch>(globalBaseUrl, 'branches').catch(() => [] as GlobalBranch[]),
        fetchGlobalItems<GlobalBranchDoctor>(globalBaseUrl, 'global-doctors').catch(
          () => [] as GlobalBranchDoctor[],
        ),
      ]);
      const branch = allBranches.find((b) => b.branch_id === payload.branch_id);
      const takenEmails = new Set<string>(
        store.managed_users.map((m) => m.email.trim().toLowerCase()).filter(Boolean),
      );
      for (const gd of allGlobalDocs) {
        if (gd.global_doctor_id === globalDoctorId) continue;
        takenEmails.add(
          resolveDoctorPortalEmail({
            doctorId: gd.global_doctor_id,
            firstName: gd.first_name,
            lastName: gd.last_name,
            isGlobalBranch: true,
          }),
        );
      }

      const candidateEmail = resolveDoctorPortalEmail({
        doctorId: globalDoctorId || Date.now(),
        firstName: payload.first_name,
        lastName: payload.last_name,
        explicitEmail,
        takenEmails,
        isGlobalBranch: true,
      });
      const pwHash = hashPasswordScrypt(initialPassword);
      const fullName = `Dr. ${payload.first_name} ${payload.last_name}`;
      const usernameSlug = `${candidateEmail.split('@')[0]}.${globalDoctorId || Date.now()}`;

      const freshStore = readRbacStore();
      const existingManagedIdx = freshStore.managed_users.findIndex(
        (m) => m.email.toLowerCase() === candidateEmail,
      );
      const managedEntry = {
        user_id: globalDoctorId > 0 ? 100000 + globalDoctorId : 100000 + Date.now(),
        username: usernameSlug,
        email: candidateEmail,
        full_name: fullName,
        phone_number: null,
        role: 'DOCTOR' as const,
        password_hash: pwHash,
        doctor_id: globalDoctorId > 0 ? globalDoctorId : null,
        global_doctor_id: globalDoctorId > 0 ? globalDoctorId : null,
        patient_id: null,
        branch_id: payload.branch_id,
        branch_name: branch?.branch_name ?? null,
        currency_code: payload.currency_code ?? branch?.currency_code ?? null,
        portal_scope: 'GLOBAL_BRANCH' as const,
        created_on: new Date().toISOString(),
      };
      if (existingManagedIdx >= 0) {
        freshStore.managed_users[existingManagedIdx] = managedEntry;
      } else {
        freshStore.managed_users.push(managedEntry);
      }
      freshStore.password_overrides[candidateEmail] = pwHash;
      freshStore.user_statuses[candidateEmail] = 'ACTIVE';
      writeRbacStore(freshStore);

      // Best-effort sync to Oracle GIRISH_USERS via ORDS (omit doctor_id FK since global_doctor_id belongs to GBR_GLOBAL_DOCTORS)
      await fetch(`${ordsBaseUrl.replace(/\/+$/, '')}/users`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: usernameSlug,
          email: candidateEmail,
          full_name: fullName,
          password: initialPassword,
          role_name: 'DOCTOR',
        }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);

      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${fullName} (${candidateEmail})`,
        action: 'GLOBAL_DOCTOR_CREATED',
        category: 'OPERATIONS',
        details: `${user.full_name} onboarded ${fullName} (${payload.specialization || 'Specialist'}) to branch #${payload.branch_id} with portal login ${candidateEmail}.`,
        severity: 'info',
      });
      res.status(201).json({
        ...result,
        login_email: candidateEmail,
        portal_login_ready: true,
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Assign HQ GIRISH_DEPARTMENTS / GIRISH_DOCTORS to branches via sidecar link tables
  app.post('/api/global/branch-departments', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Insufficient privileges.' });
      return;
    }
    try {
      const result = await fetchGlobalOrdsJson(globalBaseUrl, 'branch-departments', {
        method: 'POST',
        body: JSON.stringify(req.body),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/doctor-branches', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Insufficient privileges.' });
      return;
    }
    try {
      const result = await fetchGlobalOrdsJson(globalBaseUrl, 'doctor-branches', {
        method: 'POST',
        body: JSON.stringify(req.body),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Slots
  app.get('/api/global/slots', requireAuth, async (req, res) => {
    try {
      const branchId = req.query.branch_id ? `?branch_id=${encodeURIComponent(String(req.query.branch_id))}` : '';
      res.json({
        status: 'success',
        items: await fetchGlobalItems<GlobalSlot>(globalBaseUrl, `slots${branchId}`),
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/slots', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN' && user.role !== 'DOCTOR') {
      res.status(403).json({ status: 'error', message: 'Only Doctors, Admins, or Super Admin can open branch slots.' });
      return;
    }
    try {
      const result = await fetchGlobalOrdsJson(globalBaseUrl, 'slots', {
        method: 'POST',
        body: JSON.stringify(req.body),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Appointments
  app.get('/api/global/appointments', requireAuth, async (req, res) => {
    const user = userOf(req);
    try {
      const branchId = req.query.branch_id ? `?branch_id=${encodeURIComponent(String(req.query.branch_id))}` : '';
      let items = await fetchGlobalItems<GlobalAppointment>(globalBaseUrl, `appointments${branchId}`);
      if (user.role === 'PATIENT' && user.patient_id) {
        items = items.filter((a) => Number(a.patient_id) === Number(user.patient_id));
      } else if (user.role === 'DOCTOR' && user.doctor_id) {
        items = items.filter((a) => Number(a.doctor_id) === Number(user.doctor_id));
      }
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/appointments', requireAuth, async (req, res) => {
    const user = userOf(req);
    const patientId =
      user.role === 'PATIENT' ? user.patient_id : Number(req.body?.patient_id);
    if (!patientId) {
      res.status(400).json({ status: 'error', message: 'Valid patient_id is required.' });
      return;
    }
    try {
      const payload = {
        patient_id: patientId,
        slot_id: Number(req.body.slot_id),
        branch_id: Number(req.body.branch_id),
        booking_source: req.body.booking_source || (user.role === 'PATIENT' ? 'ONLINE' : 'WALK_IN'),
        consultation_mode: req.body.consultation_mode || 'FACE_TO_FACE',
      };
      const result = await fetchGlobalOrdsJson(globalBaseUrl, 'appointments', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Payments
  app.get('/api/global/payments', requireAuth, async (req, res) => {
    try {
      const branchId = req.query.branch_id ? `?branch_id=${encodeURIComponent(String(req.query.branch_id))}` : '';
      res.json({
        status: 'success',
        items: await fetchGlobalItems<GlobalPayment>(globalBaseUrl, `payments${branchId}`),
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/payments', requireAuth, async (req, res) => {
    try {
      const result = await fetchGlobalOrdsJson(globalBaseUrl, 'payments', {
        method: 'POST',
        body: JSON.stringify(req.body),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Patient Global Profile (Home Branch & Preferred Currency)
  app.get('/api/global/patient-profiles', requireAuth, async (req, res) => {
    const user = userOf(req);
    try {
      let items = await fetchGlobalItems<GlobalPatientProfile>(globalBaseUrl, 'patient-profiles');
      if (user.role === 'PATIENT' && user.patient_id) {
        items = items.filter((p) => Number(p.patient_id) === Number(user.patient_id));
      }
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/patient-profiles', requireAuth, async (req, res) => {
    const user = userOf(req);
    const patientId =
      user.role === 'PATIENT' ? user.patient_id : Number(req.body?.patient_id);
    if (!patientId) {
      res.status(400).json({ status: 'error', message: 'Valid patient_id is required.' });
      return;
    }
    try {
      const payload = {
        patient_id: patientId,
        country_id: req.body.country_id ? Number(req.body.country_id) : null,
        home_branch_id: req.body.home_branch_id ? Number(req.body.home_branch_id) : null,
        city: req.body.city || null,
        address_line: req.body.address_line || null,
        postal_code: req.body.postal_code || null,
        preferred_currency: req.body.preferred_currency || null,
      };
      const result = await fetchGlobalOrdsJson(globalBaseUrl, 'patient-profiles', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      res.status(200).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Cross-Branch Referrals
  app.get('/api/global/referrals', requireAuth, async (_req, res) => {
    try {
      res.json({
        status: 'success',
        items: await fetchGlobalItems<GlobalBranchReferral>(globalBaseUrl, 'referrals'),
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/referrals', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role === 'PATIENT') {
      res.status(403).json({ status: 'error', message: 'Only hospital staff can issue cross-branch referrals.' });
      return;
    }
    try {
      const payload = {
        ...req.body,
        requested_by: req.body?.requested_by || user.full_name,
      };
      const result = await fetchGlobalOrdsJson(globalBaseUrl, 'referrals', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Branch Utilisation
  app.get('/api/global/reports/branch-utilisation', requireAuth, async (_req, res) => {
    try {
      res.json({
        status: 'success',
        items: await fetchGlobalItems<GlobalBranchUtilisation>(
          globalBaseUrl,
          'reports/branch-utilisation',
        ),
      });
    } catch (err) {
      sendErr(res, err);
    }
  });
}
