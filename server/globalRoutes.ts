import type { Express, NextFunction, Request, Response } from 'express';
import type {
  AuthUser,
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
  GlobalPatientProfile,
  GlobalPayment,
  GlobalSlot,
  GlobalState,
  LegacyBranchDepartment,
  LegacyDoctorBranch,
  Slot,
  SlotTemplate,
} from '../src/types/opd.ts';
import {
  expireOverdueGlobalHoldsInMemory,
  filterConfirmedActiveGlobalSlots,
  mergeGlobalSlotsWithSidecar,
  reconcileBranchAdminsWithBranches,
  releaseGlobalSlotCapacityInMemory,
  validateBranchAdminPayload,
  validateCreateBranchPayload,
  validateCreateCityPayload,
  validateCreateCountryPayload,
  validateCreateGlobalDepartmentPayload,
  validateCreateGlobalDoctorPayload,
  validateCreateStatePayload,
  validateGlobalConsultationTypePayload,
} from '../src/utils/globalBranch.ts';
import { DEFAULT_HOSPITAL_TIMEZONE, isSlotEndExpired } from '../src/utils/calendar.ts';
import { canAdminMutateBranch, canBookOnGlobalNetwork } from '../src/utils/rbac.ts';
import { getIsoDatePart, isAppointmentHoldExpired } from '../src/utils/rules.ts';
import {
  hashPasswordScrypt,
  readRbacStore,
  recordRbacAuditLog,
  writeRbacStore,
} from './rbacStore.ts';
import { resolveDoctorPortalEmail } from './accountSync.ts';
import {
  applyConsultationTypeOverlays,
  applyDepartmentOverlays,
  applyDoctorOverlays,
  deactivateBranchAdminById,
  readGlobalSidecarStore,
  updateBranchAdminRecord,
  upsertBranchAdmin,
  writeGlobalSidecarStore,
} from './globalSidecarStore.ts';
import { sanitizeEnvValue } from '../src/utils/backendRouter.ts';

export interface GlobalRouteDeps {
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  ordsBaseUrl: string;
  filterConfirmedSlots: (rawSlots: Slot[], templates: SlotTemplate[]) => Slot[];
  recordOpenedSlotKey: (doctorId: number, slotDate: string, startTime: string) => void;
  fetchSlotTemplatesSafe: () => Promise<SlotTemplate[]>;
  fetchGlobalUpstreamJson?: <T>(endpoint: string, init?: RequestInit) => Promise<T>;
  onGlobalAppointmentBooked?: (info: {
    appointment: GlobalAppointment;
    consultation_mode: 'ONLINE' | 'FACE_TO_FACE';
  }) => void;
}

type AuthedRequest = Request & { authUser: AuthUser };

export function deriveGlobalOrdsBaseUrl(ordsBaseUrl: string): string {
  const custom = sanitizeEnvValue(process.env.GLOBAL_ORDS_BASE_URL).replace(/\/+$/, '');
  if (custom) return custom;
  if (/\/girish_opd_api\/v1$/i.test(ordsBaseUrl)) {
    return ordsBaseUrl.replace(/\/girish_opd_api\/v1$/i, '/girish_global_api/v1');
  }
  return `${ordsBaseUrl.replace(/\/+$/, '')}/../../girish_global_api/v1`;
}

export async function fetchGlobalBranchDoctors(ordsBaseUrl: string): Promise<GlobalBranchDoctor[]> {
  const globalBaseUrl = deriveGlobalOrdsBaseUrl(ordsBaseUrl);
  const remote = await fetchGlobalItems<GlobalBranchDoctor>(globalBaseUrl, 'global-doctors').catch(
    () => [] as GlobalBranchDoctor[],
  );
  return applyDoctorOverlays(remote);
}

export async function fetchGlobalNetworkCatalog(ordsBaseUrl: string): Promise<{
  countries: GlobalCountry[];
  states: GlobalState[];
  cities: GlobalCity[];
  branches: GlobalBranch[];
  globalDepartments: GlobalBranchDepartment[];
  globalDoctors: GlobalBranchDoctor[];
  branchAdmins: BranchAdminRecord[];
  consultationTypes: GlobalConsultationType[];
}> {
  const globalBaseUrl = deriveGlobalOrdsBaseUrl(ordsBaseUrl);
  const [
    countries,
    states,
    cities,
    branches,
    rawDepts,
    rawDocs,
    remoteAdmins,
    remoteConsultTypes,
  ] = await Promise.all([
    fetchGlobalItems<GlobalCountry>(globalBaseUrl, 'countries').catch(() => [] as GlobalCountry[]),
    fetchGlobalItems<GlobalState>(globalBaseUrl, 'states').catch(() => [] as GlobalState[]),
    fetchGlobalItems<GlobalCity>(globalBaseUrl, 'cities').catch(() => [] as GlobalCity[]),
    fetchGlobalItems<GlobalBranch>(globalBaseUrl, 'branches').catch(() => [] as GlobalBranch[]),
    fetchGlobalItems<GlobalBranchDepartment>(globalBaseUrl, 'global-departments').catch(
      () => [] as GlobalBranchDepartment[],
    ),
    fetchGlobalItems<GlobalBranchDoctor>(globalBaseUrl, 'global-doctors').catch(
      () => [] as GlobalBranchDoctor[],
    ),
    fetchGlobalItems<BranchAdminRecord>(globalBaseUrl, 'branch-admins').catch(
      () => [] as BranchAdminRecord[],
    ),
    fetchGlobalItems<GlobalConsultationType>(globalBaseUrl, 'global-consultation-types').catch(
      () => [] as GlobalConsultationType[],
    ),
  ]);

  const sidecar = readGlobalSidecarStore();
  const deactivatedAdminIds = new Set(sidecar.deactivated_branch_admin_ids.map(Number));
  const branchAdminMap = new Map<string, BranchAdminRecord>();
  for (const adm of sidecar.branch_admins) {
    if (!deactivatedAdminIds.has(Number(adm.branch_admin_id)) && adm.portal_status !== 'INACTIVE') {
      branchAdminMap.set(adm.portal_email.trim().toLowerCase(), adm);
    }
  }
  for (const adm of remoteAdmins) {
    if (
      adm.portal_email &&
      !deactivatedAdminIds.has(Number(adm.branch_admin_id)) &&
      adm.portal_status !== 'INACTIVE'
    ) {
      const key = adm.portal_email.trim().toLowerCase();
      const local = branchAdminMap.get(key);
      if (local && deactivatedAdminIds.has(Number(local.branch_admin_id))) {
        branchAdminMap.delete(key);
        continue;
      }
      branchAdminMap.set(
        key,
        local
          ? {
              ...adm,
              ...local,
              branch_admin_id: Number(adm.branch_admin_id),
              user_id: Number(adm.branch_admin_id),
            }
          : adm,
      );
    }
  }

  const mergedAdmins = Array.from(branchAdminMap.values());
  const usedAdminIds = new Set<number>();
  let nextUniqueFallbackId = mergedAdmins.reduce(
    (m, a) => Math.max(m, Number(a.branch_admin_id || 5100)),
    5100,
  ) + 1;
  const dedupedAdmins = mergedAdmins.map((a) => {
    const id = Number(a.branch_admin_id);
    if (!usedAdminIds.has(id)) {
      usedAdminIds.add(id);
      return a;
    }
    while (usedAdminIds.has(nextUniqueFallbackId)) {
      nextUniqueFallbackId += 1;
    }
    const uniqueId = nextUniqueFallbackId++;
    usedAdminIds.add(uniqueId);
    return { ...a, branch_admin_id: uniqueId, user_id: uniqueId };
  });

  return {
    countries,
    states,
    cities,
    branches,
    globalDepartments: applyDepartmentOverlays(rawDepts),
    globalDoctors: applyDoctorOverlays(rawDocs),
    branchAdmins: reconcileBranchAdminsWithBranches(dedupedAdmins, branches),
    consultationTypes: applyConsultationTypeOverlays(remoteConsultTypes, branches),
  };
}

export function expireOverdueGlobalHolds(
  triggerActor?: Pick<AuthUser, 'user_id' | 'full_name' | 'email' | 'role'> | null,
): number {
  const store = readGlobalSidecarStore();
  const { updated, expiredAppointments, nextStore } = expireOverdueGlobalHoldsInMemory(store);
  if (!updated) return 0;
  writeGlobalSidecarStore(nextStore);
  for (const exp of expiredAppointments) {
    recordRbacAuditLog({
      actor_user_id: triggerActor?.user_id ?? null,
      actor_name: triggerActor?.full_name || 'Hold Expiry Scheduler',
      actor_email: triggerActor?.email ?? null,
      actor_role: triggerActor?.role || 'SYSTEM',
      target_label: exp.appointment_ref,
      action: 'APPOINTMENT_HOLD_EXPIRED',
      category: 'APPOINTMENTS',
      previous_value: 'HELD',
      new_value: 'CANCELLED (HOLD_EXPIRED)',
      details: `10-minute unpaid hold expired for ${exp.appointment_ref} (${exp.patient_name || `Patient #${exp.patient_id}`}); slot #${exp.slot_id} released automatically.`,
      severity: 'info',
    });
  }
  return expiredAppointments.length;
}

export function releaseGlobalSlotForCancelledAppt(appt: GlobalAppointment): void {
  const store = readGlobalSidecarStore();
  const nextSlots = releaseGlobalSlotCapacityInMemory(store.global_slots, appt.slot_id, {
    slot_id: appt.slot_id,
    doctor_id: appt.doctor_id,
    doctor_name: appt.doctor_name,
    department_id: appt.department_id,
    department_name: appt.department_name,
    slot_date: appt.slot_date,
    start_time: appt.start_time,
    end_time: appt.end_time,
    branch_id: appt.branch_id,
    branch_code: appt.branch_code,
    branch_name: appt.branch_name,
    branch_timezone: appt.branch_timezone,
    currency_code: appt.currency_code,
    country_code: appt.country_code,
    country_name: appt.country_name,
    branch_resolution: appt.branch_resolution,
    confirmed_by_doctor: 'Y',
  });
  writeGlobalSidecarStore({
    ...store,
    global_slots: nextSlots,
  });
}

export async function fetchGlobalBranchSlotsAndAppointments(
  ordsBaseUrl: string,
  branchId?: number | null,
): Promise<{ slots: GlobalSlot[]; appointments: GlobalAppointment[] }> {
  expireOverdueGlobalHolds();
  const globalBaseUrl = deriveGlobalOrdsBaseUrl(ordsBaseUrl);
  const qs = branchId ? `?branch_id=${branchId}` : '';
  const [remoteSlots, remoteGlobalSlots, remoteAppointments] = await Promise.all([
    fetchGlobalItems<GlobalSlot>(globalBaseUrl, `slots${qs}`).catch(() => [] as GlobalSlot[]),
    fetchGlobalItems<GlobalSlot>(globalBaseUrl, `global-slots${qs}`).catch(() => [] as GlobalSlot[]),
    fetchGlobalItems<GlobalAppointment>(globalBaseUrl, `appointments${qs}`).catch(
      () => [] as GlobalAppointment[],
    ),
  ]);
  const sidecar = readGlobalSidecarStore();
  const mergedSlots = mergeGlobalSlotsWithSidecar(
    remoteSlots,
    remoteGlobalSlots,
    sidecar.global_slots,
    branchId,
  );

  const apptMap = new Map<number, GlobalAppointment>();
  for (const a of remoteAppointments) {
    apptMap.set(Number(a.appointment_id), a);
  }
  for (const a of sidecar.global_appointments) {
    if (branchId && Number(a.branch_id) !== Number(branchId)) continue;
    apptMap.set(Number(a.appointment_id), a);
  }

  return {
    slots: mergedSlots,
    appointments: Array.from(apptMap.values()),
  };
}

export async function fetchGlobalBranchPayments(
  ordsBaseUrl: string,
  branchId?: number | null,
): Promise<GlobalPayment[]> {
  const globalBaseUrl = deriveGlobalOrdsBaseUrl(ordsBaseUrl);
  const qs = branchId ? `?branch_id=${branchId}` : '';
  const remotePayments = await fetchGlobalItems<GlobalPayment>(globalBaseUrl, `payments${qs}`).catch(
    () => [] as GlobalPayment[],
  );
  const sidecar = readGlobalSidecarStore();
  const payMap = new Map<number, GlobalPayment>();
  for (const p of remotePayments) {
    payMap.set(Number(p.payment_id), p);
  }
  for (const p of sidecar.global_payments) {
    if (branchId && Number(p.branch_id) !== Number(branchId)) continue;
    payMap.set(Number(p.payment_id), p);
  }
  return Array.from(payMap.values());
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
  const all: T[] = [];
  let offset = 0;
  for (let page = 0; page < 10; page += 1) {
    const pageEndpoint =
      offset === 0
        ? `${endpoint}${sep}limit=500`
        : `${endpoint}${sep}limit=500&offset=${offset}`;
    const data = await fetchGlobalOrdsJson<{ items?: T[]; hasMore?: boolean }>(
      globalBaseUrl,
      pageEndpoint,
    );
    const items = Array.isArray(data.items) ? data.items : [];
    all.push(...items);
    if (!data.hasMore || items.length === 0) break;
    offset += items.length;
  }
  return all;
}

function sendErr(res: Response, err: unknown): void {
  const e = err as Error & { statusCode?: number };
  const code = e.statusCode && e.statusCode >= 400 && e.statusCode < 600 ? e.statusCode : 500;
  res.status(code).json({ status: 'error', message: e.message || 'Global CarePulse request failed' });
}

function assertBranchMutationAccess(
  res: Response,
  user: AuthUser,
  targetBranchId: number | null | undefined,
  resourceLabel: string,
): boolean {
  if (
    canAdminMutateBranch({
      actorRole: user.role,
      actorBranchId: user.branch_id,
      targetBranchId,
    })
  ) {
    return true;
  }
  recordRbacAuditLog({
    actor_user_id: user.user_id,
    actor_name: user.full_name,
    actor_email: user.email,
    actor_role: user.role,
    target_label: `${resourceLabel} (Branch #${targetBranchId ?? 'unknown'})`,
    action: 'BRANCH_ISOLATION_DENIED',
    category: 'SECURITY',
    details: `Blocked ${user.role} (${user.email}, assigned branch #${user.branch_id ?? 'none'}) from modifying ${resourceLabel} in branch #${targetBranchId ?? 'unknown'}.`,
    severity: 'warning',
  });
  res.status(403).json({
    status: 'error',
    message:
      user.role === 'ADMIN'
        ? `Branch Administrators can only manage resources inside their assigned branch (${user.branch_name || `Branch #${user.branch_id || '?'}`}).`
        : 'Only the assigned Branch Admin or Super Admin can modify branch resources.',
  });
  return false;
}

function actorGovernanceMeta(user: AuthUser) {
  return {
    actor_role: user.role,
    actor_branch_id: user.branch_id ?? null,
    actor_name: user.full_name,
  };
}

export function registerGlobalRoutes(app: Express, deps: GlobalRouteDeps): void {
  const { requireAuth, ordsBaseUrl, filterConfirmedSlots, recordOpenedSlotKey, fetchSlotTemplatesSafe } = deps;
  const globalBaseUrl = deriveGlobalOrdsBaseUrl(ordsBaseUrl);
  const userOf = (req: Request) => (req as AuthedRequest).authUser;
  const callGlobalUpstream = <T>(endpoint: string, init?: RequestInit): Promise<T> => {
    const method = String(init?.method || 'GET').trim().toUpperCase();
    if (deps.fetchGlobalUpstreamJson && method !== 'GET' && method !== 'HEAD') {
      return deps.fetchGlobalUpstreamJson<T>(endpoint, init);
    }
    return fetchGlobalOrdsJson<T>(globalBaseUrl, endpoint, init);
  };

  // Public non-PII catalog for RoleSelector landing showcase
  app.get('/api/global/public-overview', async (_req, res) => {
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      res.json({
        status: 'success',
        countries: catalog.countries,
        states: catalog.states,
        cities: catalog.cities,
        branches: catalog.branches,
        global_departments: catalog.globalDepartments,
        global_doctors: catalog.globalDoctors,
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Combined authenticated global network bootstrap
  app.get('/api/global/network', requireAuth, async (req, res) => {
    const user = userOf(req);
    try {
      const [catalog, branchDepartments, doctorBranches, utilisation] = await Promise.all([
        fetchGlobalNetworkCatalog(ordsBaseUrl),
        fetchGlobalItems<LegacyBranchDepartment>(globalBaseUrl, 'branch-departments').catch(() => []),
        fetchGlobalItems<LegacyDoctorBranch>(globalBaseUrl, 'doctor-branches').catch(() => []),
        fetchGlobalItems<GlobalBranchUtilisation>(globalBaseUrl, 'reports/branch-utilisation').catch(() => []),
      ]);
      const visibleAdmins =
        user.role === 'SUPER_ADMIN'
          ? catalog.branchAdmins
          : user.role === 'ADMIN' && user.branch_id
            ? catalog.branchAdmins.filter((a) => Number(a.branch_id) === Number(user.branch_id))
            : [];
      res.json({
        status: 'success',
        countries: catalog.countries,
        states: catalog.states,
        cities: catalog.cities,
        branches: catalog.branches,
        global_departments: catalog.globalDepartments,
        global_doctors: catalog.globalDoctors,
        branch_departments: branchDepartments,
        doctor_branches: doctorBranches,
        utilisation,
        branch_admins: visibleAdmins,
        global_consultation_types: catalog.consultationTypes,
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Countries (SUPER_ADMIN only)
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
      const result = await callGlobalUpstream<{ status: string; country_id?: number }>(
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

  app.put('/api/global/countries/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can update countries.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid country ID.' });
      return;
    }
    try {
      const payload = {
        ...(req.body?.country_name != null ? { country_name: String(req.body.country_name).trim() } : {}),
        ...(req.body?.currency_code != null
          ? { currency_code: String(req.body.currency_code).trim().toUpperCase() }
          : {}),
        ...(req.body?.currency_symbol != null
          ? { currency_symbol: String(req.body.currency_symbol).trim() }
          : {}),
        ...(req.body?.phone_dial_code != null
          ? { phone_dial_code: String(req.body.phone_dial_code).trim() }
          : {}),
        ...(req.body?.default_timezone != null
          ? { default_timezone: String(req.body.default_timezone).trim() }
          : {}),
        ...(req.body?.fx_rate_to_inr !== undefined && req.body?.fx_rate_to_inr !== ''
          ? { fx_rate_to_inr: Number(req.body.fx_rate_to_inr) }
          : {}),
        actor_role: user.role,
      };
      const result = await callGlobalUpstream<{ status: string; country_id?: number }>(
        `countries/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/countries/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can deactivate countries.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid country ID.' });
      return;
    }
    try {
      const result = await callGlobalUpstream<{ status: string; country_id?: number }>(
        `countries/${id}`,
        { method: 'DELETE', body: JSON.stringify({ actor_role: user.role }) },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // States (SUPER_ADMIN only)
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
      const result = await callGlobalUpstream<{ status: string; state_id?: number }>(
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

  app.put('/api/global/states/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can update states or regions.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid state ID.' });
      return;
    }
    try {
      const stateName = String(req.body?.state_name || '').trim();
      if (!stateName) {
        res.status(400).json({ status: 'error', message: 'State name is required.' });
        return;
      }
      const result = await callGlobalUpstream<{ status: string; state_id?: number }>(
        `states/${id}`,
        { method: 'PUT', body: JSON.stringify({ state_name: stateName, actor_role: user.role }) },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/states/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can deactivate states or regions.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid state ID.' });
      return;
    }
    try {
      const result = await callGlobalUpstream<{ status: string; state_id?: number }>(
        `states/${id}`,
        { method: 'DELETE', body: JSON.stringify({ actor_role: user.role }) },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Cities (SUPER_ADMIN only)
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
      const result = await callGlobalUpstream<{ status: string; city_id?: number }>(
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

  app.put('/api/global/cities/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can update cities.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid city ID.' });
      return;
    }
    try {
      const payload = {
        ...(req.body?.city_name != null ? { city_name: String(req.body.city_name).trim() } : {}),
        ...(req.body?.timezone_iana != null
          ? { timezone_iana: String(req.body.timezone_iana).trim() }
          : {}),
        actor_role: user.role,
      };
      const result = await callGlobalUpstream<{ status: string; city_id?: number }>(
        `cities/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/cities/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can deactivate cities.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid city ID.' });
      return;
    }
    try {
      const result = await callGlobalUpstream<{ status: string; city_id?: number }>(
        `cities/${id}`,
        { method: 'DELETE', body: JSON.stringify({ actor_role: user.role }) },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Branches (SUPER_ADMIN only for mutations)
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
      const result = await callGlobalUpstream<{ status: string; branch_id?: number }>(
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

  app.put('/api/global/branches/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can update hospital branches.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid branch ID.' });
      return;
    }
    try {
      const payload = {
        ...(req.body?.branch_name != null ? { branch_name: String(req.body.branch_name).trim() } : {}),
        ...(req.body?.state_id ? { state_id: Number(req.body.state_id) } : {}),
        ...(req.body?.city_id ? { city_id: Number(req.body.city_id) } : {}),
        ...(req.body?.city != null ? { city: String(req.body.city).trim() } : {}),
        ...(req.body?.address_line != null ? { address_line: String(req.body.address_line).trim() } : {}),
        ...(req.body?.postal_code != null ? { postal_code: String(req.body.postal_code).trim() } : {}),
        ...(req.body?.phone != null ? { phone: String(req.body.phone).trim() } : {}),
        ...(req.body?.email != null ? { email: String(req.body.email).trim() } : {}),
        ...(req.body?.timezone_iana != null ? { timezone_iana: String(req.body.timezone_iana).trim() } : {}),
        ...(req.body?.currency_code != null
          ? { currency_code: String(req.body.currency_code).trim().toUpperCase() }
          : {}),
        ...(req.body?.branch_tier != null
          ? { branch_tier: String(req.body.branch_tier).trim().toUpperCase() }
          : {}),
        ...(req.body?.bed_capacity !== undefined && req.body?.bed_capacity !== ''
          ? { bed_capacity: Number(req.body.bed_capacity) }
          : {}),
        ...(req.body?.emergency_24x7 != null
          ? { emergency_24x7: req.body.emergency_24x7 === 'Y' ? 'Y' : 'N' }
          : {}),
        ...(req.body?.telehealth_enabled != null
          ? { telehealth_enabled: req.body.telehealth_enabled === 'N' ? 'N' : 'Y' }
          : {}),
        actor_role: user.role,
      };
      const result = await callGlobalUpstream<{ status: string; branch_id?: number }>(
        `branches/${id}`,
        { method: 'PUT', body: JSON.stringify(payload) },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/branches/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can deactivate hospital branches.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid branch ID.' });
      return;
    }
    try {
      const result = await callGlobalUpstream<{ status: string; branch_id?: number }>(
        `branches/${id}?actor_role=${encodeURIComponent(user.role)}`,
        { method: 'DELETE', body: JSON.stringify({ actor_role: user.role }) },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Per-Branch Admins directory & assignment
  app.get('/api/global/branch-admins', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin or Branch Admin can view branch admin assignments.' });
      return;
    }
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const items =
        user.role === 'SUPER_ADMIN'
          ? catalog.branchAdmins
          : catalog.branchAdmins.filter((a) => Number(a.branch_id) === Number(user.branch_id || 0));
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/branch-admins', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin can assign Branch Administrators.' });
      return;
    }
    const branchId = Number(req.body?.branch_id || 0);
    const fullName = String(req.body?.full_name || '').trim();
    const portalEmail = String(req.body?.portal_email || req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || process.env.DEMO_ADMIN_PASSWORD || 'Admin@123');
    const phone = String(req.body?.phone_number || '').trim() || null;

    const validationErr = validateBranchAdminPayload({
      branch_id: branchId,
      full_name: fullName,
      portal_email: portalEmail,
    });
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }

    try {
      const branches = await fetchGlobalItems<GlobalBranch>(globalBaseUrl, 'branches').catch(
        () => [] as GlobalBranch[],
      );
      const branch = branches.find((b) => Number(b.branch_id) === branchId);
      const username = portalEmail.split('@')[0].replace(/[^a-z0-9._-]/g, '.');

      const remoteRes = await callGlobalUpstream<{ status?: string; branch_admin_id?: number }>(
        'branch-admins',
        {
          method: 'POST',
          body: JSON.stringify({
            branch_id: branchId,
            full_name: fullName,
            portal_email: portalEmail,
            username,
            phone_number: phone,
            created_by: user.full_name,
            ...actorGovernanceMeta(user),
          }),
        },
      ).catch(() => null);

      const saved = upsertBranchAdmin({
        ...(remoteRes?.branch_admin_id ? { branch_admin_id: Number(remoteRes.branch_admin_id) } : {}),
        branch_id: branchId,
        branch_code: branch?.branch_code || `BR-${branchId}`,
        branch_name: branch?.branch_name || `Branch #${branchId}`,
        city: branch?.city || '',
        currency_code: branch?.currency_code || 'INR',
        country_code: branch?.country_code,
        country_name: branch?.country_name,
        full_name: fullName,
        portal_email: portalEmail,
        username,
        phone_number: phone,
        portal_status: 'ACTIVE',
      });

      const rbacStore = readRbacStore();
      const pwHash = hashPasswordScrypt(password);
      rbacStore.password_overrides[portalEmail] = pwHash;
      rbacStore.user_statuses[portalEmail] = 'ACTIVE';
      const existingIdx = rbacStore.managed_users.findIndex(
        (m) => m.email.toLowerCase() === portalEmail,
      );
      const managedAdmin = {
        user_id: saved.user_id || saved.branch_admin_id,
        username,
        email: portalEmail,
        full_name: fullName,
        phone_number: phone,
        role: 'ADMIN' as const,
        password_hash: pwHash,
        doctor_id: null,
        patient_id: null,
        branch_id: branchId,
        branch_name: saved.branch_name,
        currency_code: saved.currency_code,
        portal_scope: (branch?.is_headquarters === 'Y' ? 'HQ' : 'GLOBAL_BRANCH') as 'HQ' | 'GLOBAL_BRANCH',
        created_on: new Date().toISOString(),
      };
      if (existingIdx >= 0) {
        rbacStore.managed_users[existingIdx] = managedAdmin;
      } else {
        rbacStore.managed_users.push(managedAdmin);
      }
      writeRbacStore(rbacStore);

      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${fullName} (${portalEmail}) -> ${saved.branch_name}`,
        action: 'BRANCH_ADMIN_ASSIGNED',
        category: 'USER',
        new_value: `${saved.branch_code} (#${branchId})`,
        details: `${user.full_name} assigned ${fullName} (${portalEmail}) as Branch Admin for ${saved.branch_name}.`,
        severity: 'info',
      });

      res.status(201).json({ status: 'success', branch_admin: saved });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/global/branch-admins/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({
        status: 'error',
        message: 'Only the Super Admin can edit or reassign Branch Administrators.',
      });
      return;
    }
    const adminId = Number(req.params.id);
    if (!adminId || Number.isNaN(adminId)) {
      res.status(400).json({ status: 'error', message: 'Invalid branch_admin_id.' });
      return;
    }
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const existing = catalog.branchAdmins.find((a) => Number(a.branch_admin_id) === adminId);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Branch Administrator not found.' });
        return;
      }
      const nextBranchId = req.body?.branch_id ? Number(req.body.branch_id) : Number(existing.branch_id);
      const nextBranch = catalog.branches.find((b) => Number(b.branch_id) === nextBranchId);
      const nextName = String(req.body?.full_name ?? existing.full_name).trim();
      const nextPhone = req.body?.phone_number !== undefined
        ? String(req.body.phone_number || '').trim() || null
        : existing.phone_number ?? null;
      const nextStatus = req.body?.portal_status
        ? (String(req.body.portal_status).trim().toUpperCase() as 'ACTIVE' | 'INACTIVE' | 'SUSPENDED')
        : existing.portal_status || 'ACTIVE';

      await callGlobalUpstream(`branch-admins/${adminId}`, {
        method: 'PUT',
        body: JSON.stringify({
          branch_id: nextBranchId,
          full_name: nextName,
          phone_number: nextPhone,
          portal_status: nextStatus,
          ...actorGovernanceMeta(user),
        }),
      }).catch(() => null);

      const updated = updateBranchAdminRecord(
        adminId,
        {
          branch_id: nextBranchId,
          branch_code: nextBranch?.branch_code || existing.branch_code,
          branch_name: nextBranch?.branch_name || existing.branch_name,
          city: nextBranch?.city || existing.city,
          currency_code: nextBranch?.currency_code || existing.currency_code,
          country_code: nextBranch?.country_code || existing.country_code,
          country_name: nextBranch?.country_name || existing.country_name,
          full_name: nextName,
          phone_number: nextPhone,
          portal_status: nextStatus,
        },
        existing.portal_email,
      ) || existing;

      const rbacStore = readRbacStore();
      const cleanEmail = existing.portal_email.trim().toLowerCase();
      rbacStore.user_statuses[cleanEmail] = nextStatus;
      const mIdx = rbacStore.managed_users.findIndex((m) => m.email.toLowerCase() === cleanEmail);
      if (mIdx >= 0) {
        rbacStore.managed_users[mIdx] = {
          ...rbacStore.managed_users[mIdx],
          full_name: nextName,
          phone_number: nextPhone,
          branch_id: nextBranchId,
          branch_name: updated.branch_name ?? null,
          currency_code: updated.currency_code ?? null,
          portal_scope: nextBranch?.is_headquarters === 'Y' ? 'HQ' : 'GLOBAL_BRANCH',
        };
      }
      writeRbacStore(rbacStore);

      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${nextName} (${cleanEmail})`,
        action: 'BRANCH_ADMIN_UPDATED',
        category: 'USER',
        previous_value: `${existing.branch_code || existing.branch_id} · ${existing.portal_status}`,
        new_value: `${updated.branch_code || nextBranchId} · ${nextStatus}`,
        details: `${user.full_name} updated Branch Admin ${nextName} (${cleanEmail}) -> ${updated.branch_name} (${nextStatus}).`,
        severity: 'info',
      });

      res.json({ status: 'success', branch_admin: updated });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/branch-admins/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN') {
      res.status(403).json({
        status: 'error',
        message: 'Only the Super Admin can deactivate Branch Administrators.',
      });
      return;
    }
    const adminId = Number(req.params.id);
    if (!adminId || Number.isNaN(adminId)) {
      res.status(400).json({ status: 'error', message: 'Invalid branch_admin_id.' });
      return;
    }
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const existing = catalog.branchAdmins.find((a) => Number(a.branch_admin_id) === adminId);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Branch Administrator not found.' });
        return;
      }
      await callGlobalUpstream(`branch-admins/${adminId}`, {
        method: 'DELETE',
        body: JSON.stringify(actorGovernanceMeta(user)),
      }).catch(() => null);

      deactivateBranchAdminById(adminId, existing.portal_email);
      const rbacStore = readRbacStore();
      rbacStore.user_statuses[existing.portal_email.trim().toLowerCase()] = 'INACTIVE';
      writeRbacStore(rbacStore);

      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${existing.full_name} (${existing.portal_email})`,
        action: 'BRANCH_ADMIN_DEACTIVATED',
        category: 'USER',
        previous_value: 'ACTIVE',
        new_value: 'INACTIVE',
        details: `${user.full_name} deactivated Branch Admin ${existing.full_name} for ${existing.branch_name}.`,
        severity: 'warning',
      });
      res.json({ status: 'success', message: `Deactivated Branch Admin ${existing.full_name}.` });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Branch-Distinct Departments (CRUD with Branch Isolation)
  app.get('/api/global/global-departments', requireAuth, async (req, res) => {
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
      const items = branchId
        ? catalog.globalDepartments.filter((d) => Number(d.branch_id) === branchId)
        : catalog.globalDepartments;
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-departments', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({
        status: 'error',
        message: 'Only Super Admin or Branch Administrator can add branch departments.',
      });
      return;
    }
    const validationErr = validateCreateGlobalDepartmentPayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }
    const targetBranchId = Number(req.body.branch_id);
    if (!assertBranchMutationAccess(res, user, targetBranchId, 'Branch Department')) return;

    try {
      const payload = {
        branch_id: targetBranchId,
        department_code: String(req.body.department_code).trim().toUpperCase(),
        department_name: String(req.body.department_name).trim(),
        description: String(req.body.description || '').trim(),
        is_specialized: req.body.is_specialized === 'N' ? ('N' as const) : ('Y' as const),
        local_consultation_fee:
          req.body.local_consultation_fee !== undefined && req.body.local_consultation_fee !== ''
            ? Number(req.body.local_consultation_fee)
            : null,
      };
      const result = await callGlobalUpstream<{ status: string; global_dept_id?: number }>(
        'global-departments',
        { method: 'POST', body: JSON.stringify({ ...payload, ...actorGovernanceMeta(user) }) },
      ).catch(async () => {
        const branches = await fetchGlobalItems<GlobalBranch>(globalBaseUrl, 'branches').catch(() => []);
        const b = branches.find((item) => Number(item.branch_id) === targetBranchId);
        const sidecar = readGlobalSidecarStore();
        const nextId =
          sidecar.created_departments.reduce((m, d) => Math.max(m, Number(d.global_dept_id || 1500)), 1500) + 1;
        sidecar.created_departments.push({
          global_dept_id: nextId,
          branch_id: targetBranchId,
          branch_code: b?.branch_code || `BR-${targetBranchId}`,
          branch_name: b?.branch_name || `Branch #${targetBranchId}`,
          city: b?.city || '',
          country_name: b?.country_name || '',
          currency_code: b?.currency_code || 'INR',
          department_code: payload.department_code,
          department_name: payload.department_name,
          description: payload.description,
          is_specialized: payload.is_specialized,
          local_consultation_fee: payload.local_consultation_fee,
          is_active: 'Y',
        });
        writeGlobalSidecarStore(sidecar);
        return { status: 'success', global_dept_id: nextId };
      });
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

  app.put('/api/global/global-departments/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    const deptId = Number(req.params.id);
    if (!deptId || Number.isNaN(deptId)) {
      res.status(400).json({ status: 'error', message: 'Invalid global department ID.' });
      return;
    }
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const existing = catalog.globalDepartments.find((d) => Number(d.global_dept_id) === deptId);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Branch department not found.' });
        return;
      }
      if (!assertBranchMutationAccess(res, user, existing.branch_id, `Department ${existing.department_name}`)) {
        return;
      }
      const patch = {
        department_name: String(req.body?.department_name ?? existing.department_name).trim(),
        description: String(req.body?.description ?? existing.description ?? '').trim(),
        local_consultation_fee:
          req.body?.local_consultation_fee !== undefined && req.body?.local_consultation_fee !== ''
            ? Number(req.body.local_consultation_fee)
            : existing.local_consultation_fee ?? null,
        is_specialized: req.body?.is_specialized === 'N' ? ('N' as const) : ('Y' as const),
      };
      await callGlobalUpstream(`global-departments/${deptId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...patch, branch_id: existing.branch_id, ...actorGovernanceMeta(user) }),
      }).catch(() => null);

      const sidecar = readGlobalSidecarStore();
      sidecar.department_updates[deptId] = { ...(sidecar.department_updates[deptId] || {}), ...patch };
      writeGlobalSidecarStore(sidecar);
      res.json({ status: 'success', global_dept_id: deptId, ...patch });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/global-departments/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    const deptId = Number(req.params.id);
    if (!deptId || Number.isNaN(deptId)) {
      res.status(400).json({ status: 'error', message: 'Invalid global department ID.' });
      return;
    }
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const existing = catalog.globalDepartments.find((d) => Number(d.global_dept_id) === deptId);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Branch department not found.' });
        return;
      }
      if (!assertBranchMutationAccess(res, user, existing.branch_id, `Department ${existing.department_name}`)) {
        return;
      }
      await callGlobalUpstream(`global-departments/${deptId}`, {
        method: 'DELETE',
        body: JSON.stringify({ branch_id: existing.branch_id, ...actorGovernanceMeta(user) }),
      }).catch(() => null);

      const sidecar = readGlobalSidecarStore();
      if (!sidecar.deactivated_dept_ids.includes(deptId)) {
        sidecar.deactivated_dept_ids.push(deptId);
      }
      writeGlobalSidecarStore(sidecar);
      res.json({ status: 'success', message: `Department ${existing.department_name} deactivated.` });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Consultation Types (per branch, isolated by branch for ADMIN)
  app.get('/api/global/global-consultation-types', requireAuth, async (req, res) => {
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
      const items = branchId
        ? catalog.consultationTypes.filter((c) => Number(c.branch_id) === branchId)
        : catalog.consultationTypes;
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-consultation-types', requireAuth, async (req, res) => {
    const user = userOf(req);
    const targetBranchId = Number(req.body?.branch_id || 0);
    if (!targetBranchId) {
      res.status(400).json({ status: 'error', message: 'Select a hospital branch.' });
      return;
    }
    if (!assertBranchMutationAccess(res, user, targetBranchId, 'Branch Consultation Type')) return;

    const validationErr = validateGlobalConsultationTypePayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }

    const name = String(req.body?.consultation_type_name || '').trim();
    const durationMins = Number(req.body?.duration_mins || 30);
    const localFee = Number(req.body?.local_consultation_fee ?? req.body?.base_fee ?? 0);
    const description = String(req.body?.description || '').trim();
    const globalDeptId = req.body?.global_dept_id ? Number(req.body.global_dept_id) : null;

    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const branch = catalog.branches.find((b) => Number(b.branch_id) === targetBranchId);
      const dept = globalDeptId
        ? catalog.globalDepartments.find((d) => Number(d.global_dept_id) === globalDeptId)
        : undefined;
      if (dept && Number(dept.branch_id) !== targetBranchId) {
        res.status(400).json({
          status: 'error',
          message: 'Selected department does not belong to the chosen branch.',
        });
        return;
      }

      const remoteRes = await callGlobalUpstream<{ status?: string; global_ctype_id?: number }>(
        'global-consultation-types',
        {
          method: 'POST',
          body: JSON.stringify({
            branch_id: targetBranchId,
            global_dept_id: globalDeptId,
            consultation_type_name: name,
            description,
            duration_mins: durationMins,
            local_consultation_fee: localFee,
            currency_code: branch?.currency_code || 'INR',
            ...actorGovernanceMeta(user),
          }),
        },
      ).catch(() => null);

      const sidecar = readGlobalSidecarStore();
      const maxExisting = Math.max(
        3000,
        ...catalog.consultationTypes.map((c) => Number(c.global_ctype_id || 0)),
        ...sidecar.consultation_types.map((c) => Number(c.global_ctype_id || 0)),
      );
      const nextId = Number(remoteRes?.global_ctype_id || 0) || maxExisting + 1;
      const created: GlobalConsultationType = {
        global_ctype_id: nextId,
        branch_id: targetBranchId,
        branch_code: branch?.branch_code || `BR-${targetBranchId}`,
        branch_name: branch?.branch_name || `Branch #${targetBranchId}`,
        country_code: branch?.country_code || '',
        country_name: branch?.country_name || '',
        global_dept_id: globalDeptId,
        department_name: dept?.department_name || null,
        consultation_type_name: name,
        description,
        duration_mins: durationMins,
        local_consultation_fee: localFee,
        currency_code: branch?.currency_code || 'INR',
        is_active: 'Y',
      };
      sidecar.consultation_types.push(created);
      writeGlobalSidecarStore(sidecar);

      recordRbacAuditLog({
        actor_user_id: user.user_id,
        actor_name: user.full_name,
        actor_email: user.email,
        actor_role: user.role,
        target_label: `${name} (${created.branch_code})`,
        action: 'GLOBAL_CONSULTATION_TYPE_CREATED',
        category: 'OPERATIONS',
        details: `${user.full_name} added consultation type "${name}" in ${created.branch_name}.`,
        severity: 'info',
      });
      res.status(201).json({ status: 'success', consultation_type: created, global_ctype_id: nextId });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/global/global-consultation-types/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid consultation type ID.' });
      return;
    }
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const existing = catalog.consultationTypes.find((c) => Number(c.global_ctype_id) === id);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Consultation type not found.' });
        return;
      }
      if (!assertBranchMutationAccess(res, user, existing.branch_id, `Consultation Type ${existing.consultation_type_name}`)) {
        return;
      }

      const nextDeptId =
        req.body?.global_dept_id !== undefined
          ? (req.body.global_dept_id ? Number(req.body.global_dept_id) : null)
          : (existing.global_dept_id ?? null);
      const matchedDept = nextDeptId
        ? catalog.globalDepartments.find((d) => Number(d.global_dept_id) === nextDeptId)
        : undefined;
      if (matchedDept && Number(matchedDept.branch_id) !== Number(existing.branch_id)) {
        res.status(400).json({
          status: 'error',
          message: 'Selected department does not belong to this consultation type branch.',
        });
        return;
      }

      const patch: Partial<GlobalConsultationType> = {
        global_dept_id: nextDeptId,
        department_name: matchedDept?.department_name ?? existing.department_name ?? null,
        consultation_type_name: String(req.body?.consultation_type_name ?? existing.consultation_type_name).trim(),
        description: String(req.body?.description ?? existing.description ?? '').trim(),
        duration_mins: Number(req.body?.duration_mins ?? existing.duration_mins),
        local_consultation_fee: Number(req.body?.local_consultation_fee ?? req.body?.base_fee ?? existing.local_consultation_fee),
      };

      const validationErr = validateGlobalConsultationTypePayload({
        branch_id: existing.branch_id,
        ...patch,
      });
      if (validationErr) {
        res.status(400).json({ status: 'error', message: validationErr });
        return;
      }

      const updated: GlobalConsultationType = {
        ...existing,
        ...patch,
      };
      await callGlobalUpstream(`global-consultation-types/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...updated, ...actorGovernanceMeta(user) }),
      }).catch(() => null);

      const sidecar = readGlobalSidecarStore();
      const idx = sidecar.consultation_types.findIndex((c) => Number(c.global_ctype_id) === id);
      if (idx >= 0) {
        sidecar.consultation_types[idx] = updated;
      }
      sidecar.consultation_type_updates[id] = {
        ...(sidecar.consultation_type_updates[id] || {}),
        ...patch,
      };
      writeGlobalSidecarStore(sidecar);
      res.json({ status: 'success', consultation_type: updated });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/global-consultation-types/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid consultation type ID.' });
      return;
    }
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const existing = catalog.consultationTypes.find((c) => Number(c.global_ctype_id) === id);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Consultation type not found.' });
        return;
      }
      if (!assertBranchMutationAccess(res, user, existing.branch_id, `Consultation Type ${existing.consultation_type_name}`)) {
        return;
      }
      await callGlobalUpstream(`global-consultation-types/${id}`, {
        method: 'DELETE',
        body: JSON.stringify({ branch_id: existing.branch_id, ...actorGovernanceMeta(user) }),
      }).catch(() => null);

      const sidecar = readGlobalSidecarStore();
      const idx = sidecar.consultation_types.findIndex((c) => Number(c.global_ctype_id) === id);
      if (idx >= 0) {
        sidecar.consultation_types[idx] = { ...existing, is_active: 'N' };
      }
      if (!sidecar.deactivated_ctype_ids.includes(id)) {
        sidecar.deactivated_ctype_ids.push(id);
      }
      writeGlobalSidecarStore(sidecar);
      res.json({ status: 'success', message: `Deactivated ${existing.consultation_type_name}.` });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Branch-Distinct Doctors (CRUD with Branch Isolation)
  app.get('/api/global/global-doctors', requireAuth, async (req, res) => {
    try {
      const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
      const docs = await fetchGlobalBranchDoctors(ordsBaseUrl);
      const items = branchId ? docs.filter((d) => Number(d.branch_id) === branchId) : docs;
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-doctors', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({
        status: 'error',
        message: 'Only Super Admin or Branch Administrator can add branch doctors.',
      });
      return;
    }
    const validationErr = validateCreateGlobalDoctorPayload(req.body || {});
    if (validationErr) {
      res.status(400).json({ status: 'error', message: validationErr });
      return;
    }
    const targetBranchId = Number(req.body.branch_id);
    if (!assertBranchMutationAccess(res, user, targetBranchId, 'Branch Doctor')) return;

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
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const branch = catalog.branches.find((b) => Number(b.branch_id) === targetBranchId);
      const dept = catalog.globalDepartments.find(
        (d) => Number(d.global_dept_id) === Number(req.body.global_dept_id),
      );
      if (dept && Number(dept.branch_id) !== targetBranchId) {
        res.status(400).json({
          status: 'error',
          message: 'Selected department does not belong to the chosen branch.',
        });
        return;
      }

      const payload = {
        branch_id: targetBranchId,
        global_dept_id: Number(req.body.global_dept_id),
        first_name: String(req.body.first_name).trim(),
        last_name: String(req.body.last_name).trim(),
        specialization: String(req.body.specialization || '').trim(),
        local_consultation_fee: Number(req.body.local_consultation_fee),
        currency_code: req.body.currency_code
          ? String(req.body.currency_code).trim().toUpperCase()
          : branch?.currency_code || undefined,
        tele_consult_flag: req.body.tele_consult_flag === 'N' ? ('N' as const) : ('Y' as const),
        employment_type: String(req.body.employment_type || 'FULL_TIME').trim().toUpperCase(),
      };
      const result = await callGlobalUpstream<{ status: string; global_doctor_id?: number }>(
        'global-doctors',
        { method: 'POST', body: JSON.stringify({ ...payload, ...actorGovernanceMeta(user) }) },
      ).catch(() => {
        const sidecar = readGlobalSidecarStore();
        const maxId = catalog.globalDoctors.reduce(
          (m, d) => Math.max(m, Number(d.global_doctor_id || 2000)),
          2000,
        );
        const nextDocId = Math.max(2001, maxId + 1);
        sidecar.created_doctors.push({
          global_doctor_id: nextIdSafe(nextDocId),
          branch_id: targetBranchId,
          branch_code: branch?.branch_code || `BR-${targetBranchId}`,
          branch_name: branch?.branch_name || `Branch #${targetBranchId}`,
          city: branch?.city || '',
          country_name: branch?.country_name || '',
          global_dept_id: payload.global_dept_id,
          department_name: dept?.department_name || payload.specialization || 'General Medicine',
          first_name: payload.first_name,
          last_name: payload.last_name,
          specialization: payload.specialization,
          local_consultation_fee: payload.local_consultation_fee,
          currency_code: payload.currency_code || branch?.currency_code || 'INR',
          tele_consult_flag: payload.tele_consult_flag,
          employment_type: payload.employment_type === 'PART_TIME' ? 'PART_TIME' : 'FULL_TIME',
          is_active: 'Y',
        });
        writeGlobalSidecarStore(sidecar);
        return { status: 'success', global_doctor_id: nextDocId };
      });

      const globalDoctorId = Number(result.global_doctor_id || 0);
      const allGlobalDocs = await fetchGlobalBranchDoctors(ordsBaseUrl);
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

  app.put('/api/global/global-doctors/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    const docId = Number(req.params.id);
    if (!docId || Number.isNaN(docId)) {
      res.status(400).json({ status: 'error', message: 'Invalid global doctor ID.' });
      return;
    }
    try {
      const docs = await fetchGlobalBranchDoctors(ordsBaseUrl);
      const existing = docs.find((d) => Number(d.global_doctor_id) === docId);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Global doctor not found.' });
        return;
      }
      if (!assertBranchMutationAccess(res, user, existing.branch_id, `Dr. ${existing.first_name} ${existing.last_name}`)) {
        return;
      }
      const patch = {
        first_name: String(req.body?.first_name ?? existing.first_name).trim(),
        last_name: String(req.body?.last_name ?? existing.last_name).trim(),
        specialization: String(req.body?.specialization ?? existing.specialization ?? '').trim(),
        local_consultation_fee: Number(req.body?.local_consultation_fee ?? existing.local_consultation_fee),
        tele_consult_flag: req.body?.tele_consult_flag === 'N' ? ('N' as const) : ('Y' as const),
        employment_type: req.body?.employment_type === 'PART_TIME' ? ('PART_TIME' as const) : ('FULL_TIME' as const),
      };
      await callGlobalUpstream(`global-doctors/${docId}`, {
        method: 'PUT',
        body: JSON.stringify({ ...patch, branch_id: existing.branch_id, ...actorGovernanceMeta(user) }),
      }).catch(() => null);
      const sidecar = readGlobalSidecarStore();
      sidecar.doctor_updates[docId] = { ...(sidecar.doctor_updates[docId] || {}), ...patch };
      writeGlobalSidecarStore(sidecar);
      res.json({ status: 'success', global_doctor_id: docId, ...patch });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/global-doctors/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    const docId = Number(req.params.id);
    if (!docId || Number.isNaN(docId)) {
      res.status(400).json({ status: 'error', message: 'Invalid global doctor ID.' });
      return;
    }
    try {
      const docs = await fetchGlobalBranchDoctors(ordsBaseUrl);
      const existing = docs.find((d) => Number(d.global_doctor_id) === docId);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Global doctor not found.' });
        return;
      }
      if (!assertBranchMutationAccess(res, user, existing.branch_id, `Dr. ${existing.first_name} ${existing.last_name}`)) {
        return;
      }
      await callGlobalUpstream(`global-doctors/${docId}`, {
        method: 'DELETE',
        body: JSON.stringify({ branch_id: existing.branch_id, ...actorGovernanceMeta(user) }),
      }).catch(() => null);
      const sidecar = readGlobalSidecarStore();
      if (!sidecar.deactivated_doctor_ids.includes(docId)) {
        sidecar.deactivated_doctor_ids.push(docId);
      }
      writeGlobalSidecarStore(sidecar);
      res.json({ status: 'success', message: `Deactivated Dr. ${existing.first_name} ${existing.last_name}.` });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Doctor Portal Credentials (HOSPITAL_GLOBAL_CATALOG_API)
  app.get('/api/global/doctor-credentials', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin or Branch Admin can view doctor credentials.' });
      return;
    }
    try {
      const raw = await fetchGlobalItems<Record<string, unknown>>(globalBaseUrl, 'doctor-credentials').catch(
        () => [] as Array<Record<string, unknown>>,
      );
      const items =
        user.role === 'ADMIN' && user.branch_id
          ? raw.filter((item) => Number(item.branch_id) === Number(user.branch_id))
          : raw;
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/doctor-credentials', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin or Branch Admin can provision doctor credentials.' });
      return;
    }
    const globalDoctorId = Number(req.body?.global_doctor_id || 0);
    const portalEmail = String(req.body?.portal_email || '').trim().toLowerCase();
    if (!globalDoctorId || !portalEmail.includes('@')) {
      res.status(400).json({ status: 'error', message: 'global_doctor_id and a valid portal_email are required.' });
      return;
    }
    try {
      const docs = await fetchGlobalBranchDoctors(ordsBaseUrl);
      const existing = docs.find((d) => Number(d.global_doctor_id) === globalDoctorId);
      if (!existing) {
        res.status(404).json({ status: 'error', message: 'Global doctor not found.' });
        return;
      }
      if (!assertBranchMutationAccess(res, user, existing.branch_id, `Doctor Credentials (#${globalDoctorId})`)) {
        return;
      }
      const result = await callGlobalUpstream<Record<string, unknown>>('doctor-credentials', {
        method: 'POST',
        body: JSON.stringify({
          global_doctor_id: globalDoctorId,
          portal_email: portalEmail,
          ...(req.body?.username ? { username: String(req.body.username).trim() } : {}),
          portal_status: String(req.body?.portal_status || 'ACTIVE').trim().toUpperCase(),
          ...actorGovernanceMeta(user),
        }),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/global/doctor-credentials/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin or Branch Admin can update doctor credentials.' });
      return;
    }
    const credId = Number(req.params.id);
    if (!credId || Number.isNaN(credId)) {
      res.status(400).json({ status: 'error', message: 'Invalid credential ID.' });
      return;
    }
    try {
      if (user.role === 'ADMIN') {
        const creds = await fetchGlobalItems<Record<string, unknown>>(globalBaseUrl, 'doctor-credentials').catch(() => []);
        const match = creds.find((c) => Number(c.cred_id) === credId);
        const targetBranchId = Number(match?.branch_id ?? req.body?.branch_id ?? user.branch_id ?? 0);
        if (!assertBranchMutationAccess(res, user, targetBranchId, `Doctor Credential #${credId}`)) {
          return;
        }
      }
      const result = await callGlobalUpstream<Record<string, unknown>>(`doctor-credentials/${credId}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...(req.body?.portal_email != null ? { portal_email: String(req.body.portal_email).trim().toLowerCase() } : {}),
          ...(req.body?.username != null ? { username: String(req.body.username).trim() } : {}),
          ...(req.body?.portal_status != null ? { portal_status: String(req.body.portal_status).trim().toUpperCase() } : {}),
          ...actorGovernanceMeta(user),
        }),
      });
      res.json(result);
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
    if (!assertBranchMutationAccess(res, user, Number(req.body?.branch_id || 0), 'Branch Department Mapping')) {
      return;
    }
    try {
      const result = await callGlobalUpstream('branch-departments', {
        method: 'POST',
        body: JSON.stringify({ ...req.body, ...actorGovernanceMeta(user) }),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/global/branch-departments/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Insufficient privileges.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid branch_dept_id.' });
      return;
    }
    try {
      if (user.role === 'ADMIN') {
        const mappings = await fetchGlobalItems<LegacyBranchDepartment>(globalBaseUrl, 'branch-departments').catch(() => []);
        const existing = mappings.find((m) => Number(m.branch_dept_id) === id);
        const targetBranchId = Number(existing?.branch_id ?? req.body?.branch_id ?? 0);
        if (!assertBranchMutationAccess(res, user, targetBranchId, 'Branch Department Mapping')) {
          return;
        }
      }
      const result = await callGlobalUpstream(`branch-departments/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...req.body, ...actorGovernanceMeta(user) }),
      });
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/branch-departments/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Insufficient privileges.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid branch_dept_id.' });
      return;
    }
    try {
      if (user.role === 'ADMIN') {
        const mappings = await fetchGlobalItems<LegacyBranchDepartment>(globalBaseUrl, 'branch-departments').catch(() => []);
        const existing = mappings.find((m) => Number(m.branch_dept_id) === id);
        if (!assertBranchMutationAccess(res, user, Number(existing?.branch_id ?? 0), 'Branch Department Mapping')) {
          return;
        }
      }
      const result = await callGlobalUpstream(`branch-departments/${id}`, {
        method: 'DELETE',
        body: JSON.stringify(actorGovernanceMeta(user)),
      });
      res.json(result);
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
    if (!assertBranchMutationAccess(res, user, Number(req.body?.branch_id || 0), 'Branch Doctor Assignment')) {
      return;
    }
    try {
      const result = await callGlobalUpstream('doctor-branches', {
        method: 'POST',
        body: JSON.stringify({ ...req.body, ...actorGovernanceMeta(user) }),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/global/doctor-branches/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Insufficient privileges.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid doc_branch_id.' });
      return;
    }
    try {
      if (user.role === 'ADMIN') {
        const mappings = await fetchGlobalItems<LegacyDoctorBranch>(globalBaseUrl, 'doctor-branches').catch(() => []);
        const existing = mappings.find((m) => Number(m.doc_branch_id) === id);
        const targetBranchId = Number(existing?.branch_id ?? req.body?.branch_id ?? 0);
        if (!assertBranchMutationAccess(res, user, targetBranchId, 'Branch Doctor Assignment')) {
          return;
        }
      }
      const result = await callGlobalUpstream(`doctor-branches/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...req.body, ...actorGovernanceMeta(user) }),
      });
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/doctor-branches/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Insufficient privileges.' });
      return;
    }
    const id = Number(req.params.id);
    if (!id || Number.isNaN(id)) {
      res.status(400).json({ status: 'error', message: 'Invalid doc_branch_id.' });
      return;
    }
    try {
      if (user.role === 'ADMIN') {
        const mappings = await fetchGlobalItems<LegacyDoctorBranch>(globalBaseUrl, 'doctor-branches').catch(() => []);
        const existing = mappings.find((m) => Number(m.doc_branch_id) === id);
        if (!assertBranchMutationAccess(res, user, Number(existing?.branch_id ?? 0), 'Branch Doctor Assignment')) {
          return;
        }
      }
      const result = await callGlobalUpstream(`doctor-branches/${id}`, {
        method: 'DELETE',
        body: JSON.stringify(actorGovernanceMeta(user)),
      });
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Slots — STRICTLY CONFIRMED-BY-DOCTOR, ACTIVE & NON-EXPIRED SLOTS ONLY!
  app.get('/api/global/slots', requireAuth, async (req, res) => {
    try {
      const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
      const [{ slots: mergedSlots }, templates, branchRow] = await Promise.all([
        fetchGlobalBranchSlotsAndAppointments(ordsBaseUrl, branchId),
        fetchSlotTemplatesSafe(),
        branchId
          ? fetchGlobalItems<GlobalBranch>(globalBaseUrl, 'branches')
              .then((rows) => rows.find((b) => Number(b.branch_id) === branchId) ?? null)
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const confirmedSidecarIds = new Set(
        readGlobalSidecarStore()
          .global_slots.filter((s) => s.confirmed_by_doctor === 'Y')
          .map((s) => Number(s.slot_id)),
      );
      const asSlots: Slot[] = mergedSlots
        .filter((s) => s.status === 'AVAILABLE' && Number(s.booked_patients || 0) < Number(s.max_patients_per_slot || 1))
        .map((s) => ({
          slot_id: s.slot_id,
          doctor_id: s.doctor_id,
          slot_date: s.slot_date,
          start_time: s.start_time,
          end_time: s.end_time,
          max_patients_per_slot: s.max_patients_per_slot,
          booked_patients: s.booked_patients,
          status: s.status,
          confirmed_by_doctor: s.confirmed_by_doctor,
          doctor_name: s.doctor_name,
          department_id: s.department_id,
          department_name: s.department_name,
        }));
      const confirmedSlotIds = new Set(
        filterConfirmedSlots(asSlots, templates)
          .filter((s) => s.status === 'AVAILABLE' && Number(s.booked_patients || 0) < Number(s.max_patients_per_slot || 1))
          .map((s) => Number(s.slot_id)),
      );

      const annotatedSlots: GlobalSlot[] = mergedSlots.map((s) => {
        const isConfirmed =
          s.confirmed_by_doctor !== 'N' &&
          (confirmedSlotIds.has(Number(s.slot_id)) ||
            confirmedSidecarIds.has(Number(s.slot_id)) ||
            s.confirmed_by_doctor === 'Y');
        return isConfirmed
          ? {
              ...s,
              branch_timezone: s.branch_timezone || branchRow?.timezone_iana || DEFAULT_HOSPITAL_TIMEZONE,
              confirmed_by_doctor: 'Y' as const,
            }
          : {
              ...s,
              branch_timezone: s.branch_timezone || branchRow?.timezone_iana || DEFAULT_HOSPITAL_TIMEZONE,
              confirmed_by_doctor: 'N' as const,
            };
      });

      const confirmedItems = filterConfirmedActiveGlobalSlots(annotatedSlots, {
        branchTimezone: branchRow?.timezone_iana || DEFAULT_HOSPITAL_TIMEZONE,
      });
      res.json({ status: 'success', items: confirmedItems });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/slots', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN' && user.role !== 'DOCTOR') {
      res.status(403).json({
        status: 'error',
        message: 'Only Doctors, Branch Admins, or Super Admin can open branch slots.',
      });
      return;
    }

    const reqBranchId = Number(req.body?.branch_id || user.branch_id || 0);
    if (user.role === 'ADMIN') {
      if (!assertBranchMutationAccess(res, user, reqBranchId, 'Branch OPD Slot')) return;
    }

    const ownDoctorId = Number(user.global_doctor_id ?? user.doctor_id ?? 0);
    const reqDoctorId = Number(req.body?.doctor_id || (user.role === 'DOCTOR' ? ownDoctorId : 0));
    if (user.role === 'DOCTOR' && ownDoctorId && reqDoctorId !== ownDoctorId) {
      res.status(403).json({ status: 'error', message: 'Doctors can only confirm slots for their own schedule.' });
      return;
    }
    if (user.role === 'DOCTOR' && user.branch_id != null && reqBranchId && reqBranchId !== Number(user.branch_id)) {
      res.status(403).json({
        status: 'error',
        message: 'Doctors can only open slots at their assigned hospital branch.',
      });
      return;
    }

    const slotDate = getIsoDatePart(String(req.body?.slot_date || ''));
    const startTime = String(req.body?.start_time || '').trim();
    const endTime = String(req.body?.end_time || '').trim();
    if (!reqDoctorId || !slotDate || !startTime || !endTime) {
      res.status(400).json({ status: 'error', message: 'doctor_id, slot_date, start_time, and end_time are required.' });
      return;
    }

    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const gdoc = catalog.globalDoctors.find((d) => Number(d.global_doctor_id) === reqDoctorId);
      const effectiveBranchId = reqBranchId || gdoc?.branch_id || 0;
      const branch = catalog.branches.find((b) => Number(b.branch_id) === effectiveBranchId);
      if (user.role === 'DOCTOR' && user.branch_id == null && effectiveBranchId) {
        const isHqBranch = branch?.is_headquarters === 'Y';
        const docBranches = isHqBranch
          ? []
          : await fetchGlobalItems<LegacyDoctorBranch>(globalBaseUrl, 'doctor-branches').catch(() => []);
        const isMappedToBranch = docBranches.some(
          (db) =>
            Number(db.branch_id) === effectiveBranchId &&
            Number(db.doctor_id) === reqDoctorId &&
            db.is_active !== 'N',
        );
        if (!isHqBranch && !isMappedToBranch) {
          res.status(403).json({
            status: 'error',
            message: 'Doctors can only open slots at their assigned or headquarters hospital branch.',
          });
          return;
        }
      }

      // Try OIC/ORDS global-slots / slots; record locally in globalSidecarStore so unscripted environments work too
      let createdSlotId = 0;
      const remoteRes = await callGlobalUpstream<{ slot_id?: number; id?: number }>(
        'global-slots',
        {
          method: 'POST',
          body: JSON.stringify({
            branch_id: effectiveBranchId,
            doctor_id: reqDoctorId,
            global_doctor_id: reqDoctorId,
            slot_date: slotDate,
            start_time: startTime,
            end_time: endTime,
            max_patients_per_slot: Number(req.body?.max_patients_per_slot || 1),
          }),
        },
      )
        .catch(() =>
          callGlobalUpstream<{ slot_id?: number; id?: number }>('slots', {
            method: 'POST',
            body: JSON.stringify(req.body),
          }),
        )
        .catch(() => null);

      createdSlotId = Number(remoteRes?.slot_id || remoteRes?.id || 0);
      const sidecar = readGlobalSidecarStore();
      if (!createdSlotId) {
        createdSlotId =
          sidecar.global_slots.reduce((m, s) => Math.max(m, Number(s.slot_id || 90000)), 90000) + 1;
      }

      const duplicate = sidecar.global_slots.find(
        (s) =>
          Number(s.doctor_id) === reqDoctorId &&
          getIsoDatePart(s.slot_date) === slotDate &&
          s.start_time.trim() === startTime &&
          s.status !== 'CANCELLED',
      );
      if (!duplicate) {
        sidecar.global_slots.push({
          slot_id: createdSlotId,
          branch_id: effectiveBranchId,
          branch_code: branch?.branch_code || gdoc?.branch_code || `BR-${effectiveBranchId}`,
          branch_name: branch?.branch_name || gdoc?.branch_name || `Branch #${effectiveBranchId}`,
          branch_timezone: branch?.timezone_iana || 'UTC',
          currency_code: branch?.currency_code || gdoc?.currency_code || 'USD',
          country_code: branch?.country_code || 'INTL',
          country_name: branch?.country_name || 'Global',
          branch_resolution: 'LINKED',
          doctor_id: reqDoctorId,
          doctor_name: gdoc ? `Dr. ${gdoc.first_name} ${gdoc.last_name}` : user.full_name,
          department_id: gdoc?.global_dept_id || 0,
          department_name: gdoc?.department_name || 'General OPD',
          slot_date: slotDate,
          start_time: startTime,
          end_time: endTime,
          max_patients_per_slot: Number(req.body?.max_patients_per_slot || 1),
          booked_patients: 0,
          status: 'AVAILABLE',
          confirmed_by_doctor: 'Y',
        });
        writeGlobalSidecarStore(sidecar);
      }
      recordOpenedSlotKey(reqDoctorId, slotDate, startTime);

      res.status(201).json({
        status: 'success',
        slot_id: duplicate?.slot_id ?? createdSlotId,
        message: `Confirmed slot on ${slotDate} (${startTime}-${endTime}).`,
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-slots', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN' && user.role !== 'DOCTOR') {
      res.status(403).json({
        status: 'error',
        message: 'Only Doctors, Branch Admins, or Super Admin can create global branch slots.',
      });
      return;
    }
    const reqBranchId = Number(req.body?.branch_id || user.branch_id || 0);
    if (user.role === 'ADMIN' && !assertBranchMutationAccess(res, user, reqBranchId, 'Global OPD Slot')) {
      return;
    }
    const ownDoctorId = Number(user.global_doctor_id ?? user.doctor_id ?? 0);
    const reqDoctorId = Number(req.body?.global_doctor_id || req.body?.doctor_id || (user.role === 'DOCTOR' ? ownDoctorId : 0));
    if (user.role === 'DOCTOR' && ownDoctorId && reqDoctorId !== ownDoctorId) {
      res.status(403).json({ status: 'error', message: 'Doctors can only create slots for their own schedule.' });
      return;
    }
    const slotDate = getIsoDatePart(String(req.body?.slot_date || ''));
    const startTime = String(req.body?.start_time || '').trim();
    const endTime = String(req.body?.end_time || '').trim();
    if (!reqDoctorId || !slotDate || !startTime || !endTime) {
      res.status(400).json({ status: 'error', message: 'global_doctor_id, slot_date, start_time, and end_time are required.' });
      return;
    }
    try {
      const catalog = await fetchGlobalNetworkCatalog(ordsBaseUrl);
      const gdoc = catalog.globalDoctors.find((d) => Number(d.global_doctor_id) === reqDoctorId);
      const effectiveBranchId = reqBranchId || gdoc?.branch_id || 0;
      const branch = catalog.branches.find((b) => Number(b.branch_id) === effectiveBranchId);
      const remoteRes = await callGlobalUpstream<{ status?: string; slot_id?: number; id?: number }>(
        'global-slots',
        {
          method: 'POST',
          body: JSON.stringify({
            branch_id: effectiveBranchId,
            doctor_id: reqDoctorId,
            global_doctor_id: reqDoctorId,
            slot_date: slotDate,
            start_time: startTime,
            end_time: endTime,
            max_patients_per_slot: Number(req.body?.max_patients_per_slot || 1),
          }),
        },
      ).catch(() => null);
      const sidecar = readGlobalSidecarStore();
      const createdSlotId =
        Number(remoteRes?.slot_id || remoteRes?.id || 0) ||
        sidecar.global_slots.reduce((m, s) => Math.max(m, Number(s.slot_id || 90000)), 90000) + 1;
      sidecar.global_slots.push({
        slot_id: createdSlotId,
        branch_id: effectiveBranchId,
        branch_code: branch?.branch_code || gdoc?.branch_code || `BR-${effectiveBranchId}`,
        branch_name: branch?.branch_name || gdoc?.branch_name || `Branch #${effectiveBranchId}`,
        branch_timezone: branch?.timezone_iana || 'UTC',
        currency_code: branch?.currency_code || gdoc?.currency_code || 'USD',
        country_code: branch?.country_code || 'INTL',
        country_name: branch?.country_name || 'Global',
        branch_resolution: 'LINKED',
        doctor_id: reqDoctorId,
        doctor_name: gdoc ? `Dr. ${gdoc.first_name} ${gdoc.last_name}` : user.full_name,
        department_id: gdoc?.global_dept_id || 0,
        department_name: gdoc?.department_name || 'General OPD',
        slot_date: slotDate,
        start_time: startTime,
        end_time: endTime,
        max_patients_per_slot: Number(req.body?.max_patients_per_slot || 1),
        booked_patients: 0,
        status: 'AVAILABLE',
        confirmed_by_doctor: 'Y',
      });
      writeGlobalSidecarStore(sidecar);
      recordOpenedSlotKey(reqDoctorId, slotDate, startTime);
      res.status(201).json({ status: 'success', slot_id: createdSlotId });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/global/global-slots/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN' && user.role !== 'DOCTOR') {
      res.status(403).json({ status: 'error', message: 'Insufficient privileges to update global slot.' });
      return;
    }
    const slotId = Number(req.params.id);
    if (!slotId || Number.isNaN(slotId)) {
      res.status(400).json({ status: 'error', message: 'Invalid slot ID.' });
      return;
    }
    try {
      const sidecar = readGlobalSidecarStore();
      const sidecarIdx = sidecar.global_slots.findIndex((s) => Number(s.slot_id) === slotId);
      const existing = sidecarIdx >= 0 ? sidecar.global_slots[sidecarIdx] : undefined;
      if (user.role === 'ADMIN' && existing) {
        if (!assertBranchMutationAccess(res, user, existing.branch_id, `Global Slot #${slotId}`)) return;
      }
      const ownDocId = Number(user.global_doctor_id ?? user.doctor_id ?? 0);
      if (user.role === 'DOCTOR' && existing && ownDocId && Number(existing.doctor_id) !== ownDocId) {
        res.status(403).json({ status: 'error', message: 'Doctors can only edit their own schedule slots.' });
        return;
      }
      const patchBody = {
        ...(req.body?.slot_date ? { slot_date: getIsoDatePart(String(req.body.slot_date)) } : {}),
        ...(req.body?.start_time ? { start_time: String(req.body.start_time).trim() } : {}),
        ...(req.body?.end_time ? { end_time: String(req.body.end_time).trim() } : {}),
        ...(req.body?.max_patients_per_slot !== undefined
          ? { max_patients_per_slot: Number(req.body.max_patients_per_slot) }
          : {}),
      };
      const result = await callGlobalUpstream<Record<string, unknown>>(`global-slots/${slotId}`, {
        method: 'PUT',
        body: JSON.stringify(patchBody),
      }).catch((err) => {
        if (sidecarIdx < 0) throw err;
        return null;
      });
      if (sidecarIdx >= 0) {
        const cur = sidecar.global_slots[sidecarIdx];
        const nextMax = patchBody.max_patients_per_slot ?? cur.max_patients_per_slot;
        sidecar.global_slots[sidecarIdx] = {
          ...cur,
          ...(patchBody.slot_date ? { slot_date: patchBody.slot_date } : {}),
          ...(patchBody.start_time ? { start_time: patchBody.start_time } : {}),
          ...(patchBody.end_time ? { end_time: patchBody.end_time } : {}),
          max_patients_per_slot: nextMax,
          status:
            cur.status === 'CANCELLED'
              ? 'CANCELLED'
              : cur.booked_patients >= nextMax
                ? 'SOLD_OUT'
                : 'AVAILABLE',
        };
        writeGlobalSidecarStore(sidecar);
      }
      res.json(result || { status: 'success', slot_id: slotId, message: 'Global slot updated' });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.delete('/api/global/global-slots/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN' && user.role !== 'DOCTOR') {
      res.status(403).json({ status: 'error', message: 'Insufficient privileges to cancel global slot.' });
      return;
    }
    const slotId = Number(req.params.id);
    if (!slotId || Number.isNaN(slotId)) {
      res.status(400).json({ status: 'error', message: 'Invalid slot ID.' });
      return;
    }
    try {
      const sidecar = readGlobalSidecarStore();
      const sidecarIdx = sidecar.global_slots.findIndex((s) => Number(s.slot_id) === slotId);
      const existing = sidecarIdx >= 0 ? sidecar.global_slots[sidecarIdx] : undefined;
      if (user.role === 'ADMIN' && existing) {
        if (!assertBranchMutationAccess(res, user, existing.branch_id, `Global Slot #${slotId}`)) return;
      }
      const ownDocId = Number(user.global_doctor_id ?? user.doctor_id ?? 0);
      if (user.role === 'DOCTOR' && existing && ownDocId && Number(existing.doctor_id) !== ownDocId) {
        res.status(403).json({ status: 'error', message: 'Doctors can only cancel their own schedule slots.' });
        return;
      }
      const result = await callGlobalUpstream<Record<string, unknown>>(`global-slots/${slotId}`, {
        method: 'DELETE',
        body: JSON.stringify(actorGovernanceMeta(user)),
      }).catch((err) => {
        if (sidecarIdx < 0) throw err;
        return null;
      });
      if (sidecarIdx >= 0) {
        sidecar.global_slots[sidecarIdx] = {
          ...sidecar.global_slots[sidecarIdx],
          status: 'CANCELLED',
        };
        writeGlobalSidecarStore(sidecar);
      }
      res.json(result || { status: 'success', slot_id: slotId, message: 'Global slot cancelled' });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Doctor Leaves (HOSPITAL_GLOBAL_SCHEDULE_API)
  app.get('/api/global/global-doctor-leaves', requireAuth, async (req, res) => {
    const user = userOf(req);
    try {
      const raw = await fetchGlobalItems<Record<string, unknown>>(globalBaseUrl, 'global-doctor-leaves').catch(
        () => [] as Array<Record<string, unknown>>,
      );
      let items = raw;
      if (user.role === 'DOCTOR') {
        const ownDocId = Number(user.global_doctor_id ?? user.doctor_id ?? 0);
        items = raw.filter((l) => Number(l.global_doctor_id ?? l.doctor_id) === ownDocId);
      } else if (user.role === 'ADMIN' && user.branch_id) {
        items = raw.filter((l) => Number(l.branch_id) === Number(user.branch_id));
      }
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-doctor-leaves', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'DOCTOR' && user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only doctors or administrators can submit global leave requests.' });
      return;
    }
    const ownDocId = Number(user.global_doctor_id ?? user.doctor_id ?? 0);
    const globalDoctorId = Number(
      req.body?.global_doctor_id || req.body?.doctor_id || (user.role === 'DOCTOR' ? ownDocId : 0),
    );
    if (user.role === 'DOCTOR' && ownDocId && globalDoctorId !== ownDocId) {
      res.status(403).json({ status: 'error', message: 'Doctors can only submit leave requests for themselves.' });
      return;
    }
    const startDate = getIsoDatePart(String(req.body?.start_date || ''));
    const endDate = getIsoDatePart(String(req.body?.end_date || ''));
    if (!globalDoctorId || !startDate || !endDate) {
      res.status(400).json({ status: 'error', message: 'global_doctor_id, start_date, and end_date are required.' });
      return;
    }
    try {
      if (user.role === 'ADMIN') {
        const docs = await fetchGlobalBranchDoctors(ordsBaseUrl);
        const doc = docs.find((d) => Number(d.global_doctor_id) === globalDoctorId);
        if (doc && !assertBranchMutationAccess(res, user, doc.branch_id, `Dr. ${doc.first_name} ${doc.last_name}`)) {
          return;
        }
      }
      const result = await callGlobalUpstream<Record<string, unknown>>('global-doctor-leaves', {
        method: 'POST',
        body: JSON.stringify({
          global_doctor_id: globalDoctorId,
          start_date: startDate,
          end_date: endDate,
          leave_reason: String(req.body?.leave_reason || '').trim(),
          requested_by: String(req.body?.requested_by || user.full_name).trim(),
        }),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-doctor-leaves/:id/decide', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      res.status(403).json({ status: 'error', message: 'Only Super Admin or Branch Admin can decide global doctor leave requests.' });
      return;
    }
    const leaveId = Number(req.params.id);
    const decision = String(req.body?.decision || '').trim().toUpperCase();
    if (!leaveId || (decision !== 'APPROVED' && decision !== 'REJECTED')) {
      res.status(400).json({ status: 'error', message: 'Valid leave ID and APPROVED or REJECTED decision are required.' });
      return;
    }
    try {
      if (user.role === 'ADMIN') {
        const leaves = await fetchGlobalItems<Record<string, unknown>>(globalBaseUrl, 'global-doctor-leaves').catch(() => []);
        const match = leaves.find((l) => Number(l.leave_id) === leaveId);
        const targetBranchId = Number(match?.branch_id ?? req.body?.branch_id ?? user.branch_id ?? 0);
        if (!assertBranchMutationAccess(res, user, targetBranchId, `Global Leave #${leaveId}`)) {
          return;
        }
      }
      const result = await callGlobalUpstream<Record<string, unknown>>(
        `global-doctor-leaves/${leaveId}/decide`,
        {
          method: 'POST',
          body: JSON.stringify({
            decision,
            actor_role: user.role,
            actor_branch_id: user.branch_id ?? null,
            decided_by: user.full_name,
            comments: String(req.body?.comments || '').trim(),
          }),
        },
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Appointments
  app.get('/api/global/appointments', requireAuth, async (req, res) => {
    const user = userOf(req);
    try {
      const reqBranchId = req.query.branch_id ? Number(req.query.branch_id) : null;
      const effectiveBranchId =
        user.role === 'ADMIN' && user.branch_id ? Number(user.branch_id) : reqBranchId;
      const { appointments } = await fetchGlobalBranchSlotsAndAppointments(
        ordsBaseUrl,
        effectiveBranchId,
      );
      let items = appointments;
      if (user.role === 'PATIENT' && user.patient_id) {
        items = items.filter((a) => Number(a.patient_id) === Number(user.patient_id));
      } else if (user.role === 'DOCTOR' && user.doctor_id) {
        items = items.filter((a) => Number(a.doctor_id) === Number(user.doctor_id));
      } else if (user.role === 'ADMIN' && user.branch_id) {
        items = items.filter((a) => Number(a.branch_id) === Number(user.branch_id));
      }
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/appointments', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (!canBookOnGlobalNetwork(user.role)) {
      res.status(403).json({
        status: 'error',
        message: 'Booking on Global CarePulse Network is restricted to Patient accounts.',
      });
      return;
    }
    const patientId = user.patient_id;
    if (!patientId) {
      res.status(400).json({ status: 'error', message: 'Valid patient_id is required.' });
      return;
    }
    const slotId = Number(req.body?.slot_id || 0);
    const branchId = Number(req.body?.branch_id || 0);
    if (!slotId || !branchId) {
      res.status(400).json({ status: 'error', message: 'slot_id and branch_id are required.' });
      return;
    }

    try {
      expireOverdueGlobalHolds(user);
      const consultationMode =
        String(req.body?.consultation_mode || '').trim().toUpperCase() === 'ONLINE'
          ? 'ONLINE'
          : 'FACE_TO_FACE';
      const payload = {
        patient_id: patientId,
        slot_id: slotId,
        branch_id: branchId,
        booking_source: req.body.booking_source || 'ONLINE',
        consultation_mode: consultationMode,
      };

      const sidecar = readGlobalSidecarStore();
      const qs = `?branch_id=${branchId}`;
      const [remoteSlots, remoteGlobalSlots, remoteAppointments, templates, catalog] =
        await Promise.all([
          fetchGlobalItems<GlobalSlot>(globalBaseUrl, `slots${qs}`).catch(() => [] as GlobalSlot[]),
          fetchGlobalItems<GlobalSlot>(globalBaseUrl, `global-slots${qs}`).catch(
            () => [] as GlobalSlot[],
          ),
          fetchGlobalItems<GlobalAppointment>(globalBaseUrl, `appointments${qs}`).catch(
            () => [] as GlobalAppointment[],
          ),
          fetchSlotTemplatesSafe(),
          fetchGlobalNetworkCatalog(ordsBaseUrl),
        ]);

      const mergedBranchSlots = mergeGlobalSlotsWithSidecar(
        remoteSlots,
        remoteGlobalSlots,
        sidecar.global_slots,
        branchId,
      );
      const sidecarSlotIdx = sidecar.global_slots.findIndex((s) => Number(s.slot_id) === slotId);
      const sidecarSlot = sidecarSlotIdx >= 0 ? sidecar.global_slots[sidecarSlotIdx] : undefined;
      const targetSlot = sidecarSlot || mergedBranchSlots.find((s) => Number(s.slot_id) === slotId);
      if (!targetSlot) {
        res.status(404).json({ status: 'error', message: 'Branch slot not found.' });
        return;
      }

      const branch = catalog.branches.find((b) => Number(b.branch_id) === branchId);
      const gdoc = catalog.globalDoctors.find(
        (d) => Number(d.global_doctor_id) === Number(targetSlot.doctor_id),
      );
      const isFromGlobalSlotsTable = remoteGlobalSlots.some((s) => Number(s.slot_id) === slotId);
      const isConfirmedSlot =
        targetSlot.confirmed_by_doctor === 'Y' ||
        isFromGlobalSlotsTable ||
        (targetSlot.confirmed_by_doctor !== 'N' &&
          filterConfirmedSlots(
            [
              {
                slot_id: targetSlot.slot_id,
                doctor_id: targetSlot.doctor_id,
                slot_date: targetSlot.slot_date,
                start_time: targetSlot.start_time,
                end_time: targetSlot.end_time,
                max_patients_per_slot: targetSlot.max_patients_per_slot,
                booked_patients: targetSlot.booked_patients,
                status: targetSlot.status,
                confirmed_by_doctor: targetSlot.confirmed_by_doctor,
              },
            ],
            templates,
          ).length > 0);

      if (!isConfirmedSlot) {
        res.status(400).json({
          status: 'error',
          message: 'Only active, doctor-confirmed slots can be booked.',
        });
        return;
      }

      const effectiveTz = targetSlot.branch_timezone || branch?.timezone_iana || DEFAULT_HOSPITAL_TIMEZONE;
      if (
        isSlotEndExpired(
          targetSlot.slot_date,
          targetSlot.start_time,
          targetSlot.end_time,
          new Date(),
          effectiveTz,
        )
      ) {
        res.status(400).json({
          status: 'error',
          message: 'Selected branch slot has already elapsed.',
        });
        return;
      }

      if (
        targetSlot.status !== 'AVAILABLE' ||
        Number(targetSlot.booked_patients || 0) >= Number(targetSlot.max_patients_per_slot || 1)
      ) {
        res.status(409).json({ status: 'error', message: 'Selected branch slot is already booked.' });
        return;
      }

      const allBranchAppts = [...remoteAppointments, ...sidecar.global_appointments];
      const duplicateSameSlot = allBranchAppts.some(
        (a) =>
          Number(a.patient_id) === Number(patientId) &&
          Number(a.slot_id) === slotId &&
          a.status !== 'CANCELLED',
      );
      if (duplicateSameSlot) {
        res.status(409).json({
          status: 'error',
          message: 'You already have an appointment booked for this slot.',
        });
        return;
      }
      const targetDateIso = getIsoDatePart(targetSlot.slot_date);
      const duplicateSameTime = allBranchAppts.some(
        (a) =>
          Number(a.patient_id) === Number(patientId) &&
          ['HELD', 'CONFIRMED'].includes(a.status) &&
          getIsoDatePart(a.slot_date) === targetDateIso &&
          String(a.start_time || '') === String(targetSlot.start_time || ''),
      );
      if (duplicateSameTime) {
        res.status(409).json({
          status: 'error',
          message: 'You already have another active appointment scheduled at this date and time.',
        });
        return;
      }

      const useSidecarBooking =
        Boolean(sidecarSlot) ||
        isFromGlobalSlotsTable ||
        Number(targetSlot.doctor_id) >= 2001 ||
        slotId >= 90000 ||
        (branch ? branch.is_headquarters !== 'Y' : false);

      if (useSidecarBooking) {
        const remoteBook = await callGlobalUpstream<{
          appointment_id?: number;
          appointment_ref?: string;
          hold_expires_at?: string | null;
        }>('global-appointments', {
          method: 'POST',
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null);

        const nextApptId =
          Number(remoteBook?.appointment_id || 0) ||
          Math.max(
            95000,
            sidecar.global_appointments.reduce((m, a) => Math.max(m, Number(a.appointment_id || 95000)), 95000),
            remoteAppointments.reduce((m, a) => Math.max(m, Number(a.appointment_id || 0)), 0),
          ) + 1;
        const apptRef =
          String(remoteBook?.appointment_ref || '').trim() ||
          `GBR-${branch?.branch_code || targetSlot.branch_code || branchId}-${nextApptId}`;
        const holdExpiresAt =
          remoteBook?.hold_expires_at || new Date(Date.now() + 10 * 60 * 1000).toISOString();
        const createdAppt: GlobalAppointment = {
          appointment_id: nextApptId,
          appointment_ref: apptRef,
          branch_id: branchId,
          branch_code: branch?.branch_code || targetSlot.branch_code,
          branch_name: branch?.branch_name || targetSlot.branch_name,
          branch_timezone: effectiveTz,
          currency_code: branch?.currency_code || targetSlot.currency_code || gdoc?.currency_code || 'INR',
          country_code: branch?.country_code || targetSlot.country_code || 'IN',
          country_name: branch?.country_name || targetSlot.country_name || 'India',
          branch_resolution: 'LINKED',
          patient_id: patientId,
          patient_name: user.role === 'PATIENT' ? user.full_name : `Patient #${patientId}`,
          slot_id: slotId,
          status: 'HELD',
          hold_expires_at: holdExpiresAt,
          created_on: new Date().toISOString(),
          booking_source: payload.booking_source,
          consultation_mode: consultationMode,
          slot_date: targetSlot.slot_date,
          start_time: targetSlot.start_time,
          end_time: targetSlot.end_time,
          doctor_id: targetSlot.doctor_id,
          doctor_name:
            targetSlot.doctor_name ||
            (gdoc ? `Dr. ${gdoc.first_name} ${gdoc.last_name}` : `Doctor #${targetSlot.doctor_id}`),
          department_id: targetSlot.department_id,
          department_name: targetSlot.department_name || gdoc?.department_name || 'OPD',
        };

        const nextBooked = Number(targetSlot.booked_patients || 0) + 1;
        const maxCap = Math.max(1, Number(targetSlot.max_patients_per_slot || 1));
        const updatedSlot: GlobalSlot & { confirmed_by_doctor?: 'Y' | 'N' } = {
          ...targetSlot,
          branch_timezone: effectiveTz,
          booked_patients: nextBooked,
          status: nextBooked >= maxCap ? 'SOLD_OUT' : 'AVAILABLE',
          confirmed_by_doctor: 'Y',
        };
        if (sidecarSlotIdx >= 0) {
          sidecar.global_slots[sidecarSlotIdx] = updatedSlot;
        } else {
          sidecar.global_slots.push(updatedSlot);
        }
        sidecar.global_appointments.push(createdAppt);
        writeGlobalSidecarStore(sidecar);

        deps.onGlobalAppointmentBooked?.({
          appointment: createdAppt,
          consultation_mode: consultationMode,
        });

        recordRbacAuditLog({
          actor_user_id: user.user_id,
          actor_name: user.full_name,
          actor_email: user.email,
          actor_role: user.role,
          target_label: apptRef,
          action: 'APPOINTMENT_BOOKED',
          category: 'APPOINTMENTS',
          new_value: `HELD (${consultationMode})`,
          details: `${user.full_name} (${user.role}) held global appointment ${apptRef} with ${createdAppt.doctor_name} at ${createdAppt.branch_name} (${targetDateIso} ${createdAppt.start_time}-${createdAppt.end_time}).`,
          severity: 'info',
        });

        res.status(201).json({
          status: 'success',
          appointment_id: nextApptId,
          appointment_ref: apptRef,
          appointment_status: 'HELD',
          hold_expires_at: holdExpiresAt,
          consultation_mode: consultationMode,
          appointment: createdAppt,
        });
        return;
      }

      const result = await callGlobalUpstream<{
        appointment_id?: number;
        appointment_ref?: string;
        hold_expires_at?: string | null;
      }>('appointments', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Direct Global Appointments Lifecycle (HOSPITAL_GLOBAL_BOOKING_API)
  app.post('/api/global/global-appointments', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (!canBookOnGlobalNetwork(user.role)) {
      res.status(403).json({
        status: 'error',
        message: 'Booking on Global CarePulse Network is restricted to Patient accounts.',
      });
      return;
    }
    const patientId = user.patient_id;
    const slotId = Number(req.body?.slot_id || 0);
    if (!patientId || !slotId) {
      res.status(400).json({ status: 'error', message: 'Valid patient_id and slot_id are required.' });
      return;
    }
    try {
      expireOverdueGlobalHolds(user);
      const consultationMode =
        String(req.body?.consultation_mode || '').trim().toUpperCase() === 'ONLINE'
          ? 'ONLINE'
          : 'FACE_TO_FACE';
      const result = await callGlobalUpstream<Record<string, unknown>>('global-appointments', {
        method: 'POST',
        body: JSON.stringify({
          patient_id: patientId,
          slot_id: slotId,
          booking_source: req.body?.booking_source || 'ONLINE',
          consultation_mode: consultationMode,
        }),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-appointments/expire-holds', requireAuth, async (req, res) => {
    const user = userOf(req);
    try {
      const remoteRes = await callGlobalUpstream<{ expired_count?: number }>(
        'global-appointments/expire-holds',
        { method: 'POST', body: JSON.stringify({}) },
      ).catch(() => ({ expired_count: 0 }));
      const sidecarCount = expireOverdueGlobalHolds(user);
      res.json({
        status: 'success',
        expired_count: Number(remoteRes?.expired_count || 0) + sidecarCount,
      });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-appointments/:id/pay-and-confirm', requireAuth, async (req, res) => {
    const user = userOf(req);
    const apptId = Number(req.params.id);
    if (!apptId || Number.isNaN(apptId)) {
      res.status(400).json({ status: 'error', message: 'Invalid global appointment ID.' });
      return;
    }
    try {
      const paymentMethod = String(req.body?.payment_method || 'UPI').trim().toUpperCase();
      const sidecar = readGlobalSidecarStore();
      const sidecarAppt = sidecar.global_appointments.find((a) => Number(a.appointment_id) === apptId);
      if (sidecarAppt && user.role === 'PATIENT' && Number(sidecarAppt.patient_id) !== Number(user.patient_id)) {
        res.status(403).json({ status: 'error', message: 'Patients can only pay for their own appointments.' });
        return;
      }
      const result = await callGlobalUpstream<Record<string, unknown>>(
        `global-appointments/${apptId}/pay-and-confirm`,
        { method: 'POST', body: JSON.stringify({ payment_method: paymentMethod }) },
      ).catch((err) => {
        if (!sidecarAppt) throw err;
        return null;
      });
      if (sidecarAppt) {
        sidecarAppt.status = 'CONFIRMED';
        sidecarAppt.hold_expires_at = null;
        writeGlobalSidecarStore(sidecar);
      }
      res.json(result || { status: 'success', appointment_id: apptId, message: 'Appointment paid and confirmed' });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-appointments/:id/cancel', requireAuth, async (req, res) => {
    const user = userOf(req);
    const apptId = Number(req.params.id);
    if (!apptId || Number.isNaN(apptId)) {
      res.status(400).json({ status: 'error', message: 'Invalid global appointment ID.' });
      return;
    }
    try {
      const sidecar = readGlobalSidecarStore();
      const sidecarAppt = sidecar.global_appointments.find((a) => Number(a.appointment_id) === apptId);
      if (sidecarAppt && user.role === 'PATIENT' && Number(sidecarAppt.patient_id) !== Number(user.patient_id)) {
        res.status(403).json({ status: 'error', message: 'Patients can only cancel their own appointments.' });
        return;
      }
      const result = await callGlobalUpstream<Record<string, unknown>>(
        `global-appointments/${apptId}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({
            cancelled_by: String(req.body?.cancelled_by || user.role || 'PATIENT').toUpperCase(),
            reason: String(req.body?.reason || '').trim(),
          }),
        },
      ).catch((err) => {
        if (!sidecarAppt) throw err;
        return null;
      });
      if (sidecarAppt) {
        sidecarAppt.status = 'CANCELLED';
        sidecarAppt.hold_expires_at = null;
        writeGlobalSidecarStore(sidecar);
        releaseGlobalSlotForCancelledAppt(sidecarAppt);
      }
      res.json(result || { status: 'success', appointment_id: apptId, message: 'Appointment cancelled' });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/global-appointments/:id/outcome', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role === 'PATIENT') {
      res.status(403).json({ status: 'error', message: 'Only clinical staff can record appointment outcomes.' });
      return;
    }
    const apptId = Number(req.params.id);
    const outcome = String(req.body?.outcome || '').trim().toUpperCase();
    if (!apptId || (outcome !== 'COMPLETED' && outcome !== 'NO_SHOW')) {
      res.status(400).json({ status: 'error', message: 'Valid appointment ID and outcome (COMPLETED or NO_SHOW) are required.' });
      return;
    }
    try {
      const sidecar = readGlobalSidecarStore();
      const sidecarAppt = sidecar.global_appointments.find((a) => Number(a.appointment_id) === apptId);
      const result = await callGlobalUpstream<Record<string, unknown>>(
        `global-appointments/${apptId}/outcome`,
        { method: 'POST', body: JSON.stringify({ outcome }) },
      ).catch((err) => {
        if (!sidecarAppt) throw err;
        return null;
      });
      if (sidecarAppt) {
        sidecarAppt.status = outcome;
        writeGlobalSidecarStore(sidecar);
      }
      res.json(result || { status: 'success', appointment_id: apptId, message: 'Appointment outcome updated' });
    } catch (err) {
      sendErr(res, err);
    }
  });

  // Global Payments
  app.get('/api/global/payments', requireAuth, async (req, res) => {
    const user = userOf(req);
    try {
      const reqBranchId = req.query.branch_id ? Number(req.query.branch_id) : null;
      const effectiveBranchId =
        user.role === 'ADMIN' && user.branch_id ? Number(user.branch_id) : reqBranchId;
      const rawItems = await fetchGlobalBranchPayments(ordsBaseUrl, effectiveBranchId);
      const items =
        user.role === 'ADMIN' && user.branch_id
          ? rawItems.filter((p) => Number(p.branch_id) === Number(user.branch_id))
          : rawItems;
      res.json({ status: 'success', items });
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.post('/api/global/payments', requireAuth, async (req, res) => {
    const user = userOf(req);
    try {
      expireOverdueGlobalHolds(user);
      const apptId = Number(req.body?.appointment_id || 0);
      const sidecar = readGlobalSidecarStore();
      const sidecarAppt = sidecar.global_appointments.find((a) => Number(a.appointment_id) === apptId);
      if (sidecarAppt) {
        if (user.role === 'PATIENT' && Number(sidecarAppt.patient_id) !== Number(user.patient_id)) {
          res.status(403).json({
            status: 'error',
            message: 'Patients can only pay for their own appointments.',
          });
          return;
        }
        if (
          (sidecarAppt.status === 'CANCELLED' && sidecarAppt.hold_expires_at === null) ||
          isAppointmentHoldExpired(sidecarAppt)
        ) {
          res.status(409).json({
            status: 'error',
            code: 'HOLD_EXPIRED',
            message:
              'This 10-minute booking hold has expired and the slot has been released. Please book a new slot.',
          });
          return;
        }
        if (['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(sidecarAppt.status)) {
          res.status(400).json({
            status: 'error',
            message: `Cannot record payment for an appointment with status ${sidecarAppt.status}.`,
          });
          return;
        }
        if (
          sidecarAppt.status === 'CONFIRMED' ||
          sidecar.global_payments.some(
            (p) => Number(p.appointment_id) === apptId && p.status === 'SUCCESS',
          )
        ) {
          res.status(409).json({
            status: 'error',
            message: `Payment has already been recorded for ${sidecarAppt.appointment_ref}.`,
          });
          return;
        }
        const localAmount = Number(req.body?.local_amount || req.body?.amount || 0);
        const inrAmount = Number(req.body?.amount_inr || req.body?.amount || localAmount);
        const remotePay = await callGlobalUpstream<{ payment_id?: number; payment_ref?: string }>(
          'payments',
          {
            method: 'POST',
            body: JSON.stringify({
              ...req.body,
              appointment_id: apptId,
              branch_id: sidecarAppt.branch_id,
              local_currency: String(req.body?.currency_code || req.body?.local_currency || sidecarAppt.currency_code || 'INR'),
              local_amount: localAmount,
              base_inr_amount: inrAmount,
              fx_rate_to_inr: Number(req.body?.fx_rate_to_inr || 1),
              payment_method: String(req.body?.payment_method || 'CARD').toUpperCase(),
            }),
            signal: AbortSignal.timeout(8_000),
          },
        ).catch(() => null);

        const nextPayId =
          Number(remotePay?.payment_id || 0) ||
          sidecar.global_payments.reduce((m, p) => Math.max(m, Number(p.payment_id || 98000)), 98000) + 1;
        const payRef = String(remotePay?.payment_ref || '').trim() || `GPAY-${Date.now()}`;
        const createdPay: GlobalPayment = {
          payment_id: nextPayId,
          appointment_id: apptId,
          appointment_ref: sidecarAppt.appointment_ref,
          branch_id: sidecarAppt.branch_id,
          branch_code: sidecarAppt.branch_code,
          branch_name: sidecarAppt.branch_name,
          country_code: sidecarAppt.country_code || 'INTL',
          payment_ref: payRef,
          base_inr_amount: inrAmount,
          local_currency: String(req.body?.currency_code || req.body?.local_currency || sidecarAppt.currency_code || 'INR'),
          local_amount: localAmount,
          fx_rate_to_inr: Number(req.body?.fx_rate_to_inr || 1),
          payment_method: String(req.body?.payment_method || 'CARD').toUpperCase(),
          status: 'SUCCESS',
          created_on: new Date().toISOString(),
        };
        sidecarAppt.status = 'CONFIRMED';
        sidecarAppt.hold_expires_at = null;
        sidecar.global_payments.push(createdPay);
        writeGlobalSidecarStore(sidecar);
        res.status(201).json({ status: 'success', payment_ref: payRef, payment: createdPay });
        return;
      }

      const result = await callGlobalUpstream('payments', {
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
      const result = await callGlobalUpstream('patient-profiles', {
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
      const result = await callGlobalUpstream('referrals', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      res.status(201).json(result);
    } catch (err) {
      sendErr(res, err);
    }
  });

  app.put('/api/global/referrals/:id', requireAuth, async (req, res) => {
    const user = userOf(req);
    if (user.role === 'PATIENT') {
      res.status(403).json({ status: 'error', message: 'Only hospital staff can update cross-branch referrals.' });
      return;
    }
    const referralId = Number(req.params.id);
    if (!referralId || Number.isNaN(referralId)) {
      res.status(400).json({ status: 'error', message: 'Invalid referral ID.' });
      return;
    }
    try {
      const payload = {
        ...req.body,
        updated_by: req.body?.updated_by || user.full_name,
        ...actorGovernanceMeta(user),
      };
      const result = await callGlobalUpstream(`referrals/${referralId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      res.json(result);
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

function nextIdSafe(v: number): number {
  return Number.isFinite(v) && v >= 2001 ? Math.floor(v) : 2001;
}
