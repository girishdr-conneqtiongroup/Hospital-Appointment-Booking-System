import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  Globe2,
  Hospital,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  UserX,
  Video,
} from 'lucide-react';
import type {
  GlobalNetworkPayload,
  RouteKey,
  SuperAdminOverviewResponse,
} from '../../types/opd';
import { apiClient } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { useToast } from '../../context/ToastContext';
import { ROLE_LABELS } from '../../utils/permissions';
import { getCountryVisual } from '../../utils/globalBranchMedia';
import { formatDisplayDate, formatDisplayDateTime } from '../../utils/rules';
import { ConsultationModeBadge, StatusIndicator } from '../../components/layout/StatusIndicator';
import { DashboardSkeleton } from '../../components/layout/SkeletonBlock';
import { PersonAvatar } from '../../components/common/PersonAvatar';

interface SuperAdminDashboardProps {
  onNavigate: (route: RouteKey) => void;
}

export function SuperAdminDashboard({ onNavigate }: SuperAdminDashboardProps) {
  const { notify } = useToast();
  const [overview, setOverview] = useState<SuperAdminOverviewResponse | null>(null);
  const [globalNetwork, setGlobalNetwork] = useState<GlobalNetworkPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [res, globalRes] = await Promise.all([
        apiClient.getRbacOverview(),
        globalApi.getNetwork().catch(() => null),
      ]);
      setOverview(res);
      if (globalRes) setGlobalNetwork(globalRes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load Super Admin overview';
      setErrorMsg(msg);
      notify(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (loading && !overview) {
    return <DashboardSkeleton />;
  }

  if (errorMsg && !overview) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-6">
        <h2 className="text-base font-semibold text-red-900">Unable to load Governance Overview</h2>
        <p className="mt-1 text-sm text-red-700">{errorMsg}</p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!overview) return null;

  const {
    metrics,
    recent_registrations,
    recent_permission_changes,
    recent_security_activities,
    roles,
    consultation_metrics,
    recent_appointments = [],
  } = overview;

  return (
    <div className="space-y-6">
      {/* Header & Governance Quick Actions */}
      <div className="relative overflow-hidden rounded-2xl border border-teal-200/80 bg-gradient-to-r from-teal-50 via-teal-50/40 to-white p-5 shadow-[0_4px_20px_-6px_rgba(13,148,136,0.12)] sm:p-6">
        <Building2
          className="pointer-events-none absolute -bottom-5 -right-3 h-36 w-36 text-teal-700/[0.06]"
          aria-hidden="true"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4 sm:items-center">
            <PersonAvatar
              name="Super Admin"
              size="lg"
              className="ring-2 ring-white rounded-full shadow-xs"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  Super Admin Governance Overview
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-teal-900 shadow-2xs">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>System Governance &amp; RBAC</span>
                </span>
              </div>
              <p className="mt-1.5 text-sm text-slate-600">
                Centralized identity directory, protected 5-role hierarchy, granular RBAC permissions, and security telemetry.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('permission-management')}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-teal-800 whitespace-nowrap"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>Permission Matrix</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('users-roles')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <UserCog className="h-4 w-4" aria-hidden="true" />
              <span>User Management</span>
            </button>
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* 8 Requested Governance KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Users
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Users className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_users}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">1 immutable Super Admin + managed directory</p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-sky-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Administrators
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_admins}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Provisioned exclusively by Super Admin</p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Doctors
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Stethoscope className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_doctors}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Clinical practitioners across OPD</p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-cyan-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Receptionists
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700">
              <UserPlus className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_receptionists}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Front-desk booking &amp; check-in staff</p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-violet-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Patients
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
              <Users className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_patients}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Registered outpatient portal accounts</p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-emerald-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Active Accounts
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <UserCheck className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-emerald-700 tabular-nums">
            {metrics.active_accounts}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Permitted to authenticate &amp; access APIs</p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-slate-500 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Inactive Accounts
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <UserX className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.inactive_accounts}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Deactivated accounts blocked at login</p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-rose-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Suspended Accounts
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
              <ShieldAlert className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-rose-700 tabular-nums">
            {metrics.suspended_accounts}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Suspended sessions immediately revoked</p>
        </div>
      </div>

      {/* Global Multi-Country & Branch Governance Strip */}
      <section className="overflow-hidden rounded-xl border border-teal-200/80 bg-white shadow-[0_2px_12px_-4px_rgba(13,148,136,0.08)]">
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-gradient-to-r from-teal-50/70 via-white to-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-2xs">
              <Globe2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Global Multi-Branch Expansion &amp; Geo Hierarchy
              </h3>
              <p className="text-xs text-slate-600">
                Provision Countries, States, Cities, Hospital Branches, Branch Departments, and Branch Doctors across the international CarePulse network.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('global-management')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Manage Countries &amp; Branches</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('global-network')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Hospital className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Explore Global Network</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-y divide-slate-100 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
          {[
            { label: 'Countries', value: globalNetwork?.countries.length ?? '—' },
            { label: 'States / Regions', value: globalNetwork?.states.length ?? '—' },
            { label: 'Cities', value: globalNetwork?.cities.length ?? '—' },
            { label: 'Hospital Branches', value: globalNetwork?.branches.length ?? '—' },
            { label: 'Branch Depts', value: globalNetwork?.global_departments.length ?? '—' },
            { label: 'Branch Doctors', value: globalNetwork?.global_doctors.length ?? '—' },
          ].map((stat) => (
            <div key={stat.label} className="px-5 py-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {stat.label}
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {globalNetwork && globalNetwork.countries.length > 0 && (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 bg-slate-50/50 p-4 sm:grid-cols-2 lg:grid-cols-5">
            {globalNetwork.countries.slice(0, 5).map((country) => {
              const visual = getCountryVisual(country.country_code);
              const branchCount = globalNetwork.branches.filter(
                (b) => b.country_id === country.country_id,
              ).length;
              const cityCount = globalNetwork.cities.filter(
                (c) => c.country_id === country.country_id,
              ).length;
              return (
                <button
                  key={country.country_id}
                  type="button"
                  onClick={() => onNavigate('global-management')}
                  className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2.5 text-left transition-colors hover:border-teal-400 hover:bg-teal-50/25"
                >
                  <img
                    src={visual.src}
                    alt={visual.alt}
                    referrerPolicy="no-referrer"
                    className="h-11 w-14 shrink-0 rounded-md object-cover bg-slate-100"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900">
                      {country.country_name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {branchCount} branches · {cityCount} cities
                    </p>
                    <p className="font-mono text-[10px] font-medium text-teal-700">
                      {country.currency_code} · {country.default_timezone}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Role Hierarchy Snapshot & Quick Links */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Protected 5-Role Hierarchy</h3>
            <p className="text-xs text-slate-500">
              All five core system roles remain protected against deletion or unauthorized privilege escalation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
            <button
              type="button"
              onClick={() => onNavigate('role-management')}
              className="text-teal-700 hover:underline whitespace-nowrap"
            >
              Open Role Management
            </button>
            <button
              type="button"
              onClick={() => onNavigate('security-settings')}
              className="text-teal-700 hover:underline whitespace-nowrap"
            >
              Security Settings
            </button>
            <button
              type="button"
              onClick={() => onNavigate('audit-logs')}
              className="text-teal-700 hover:underline whitespace-nowrap"
            >
              Full Audit Trail
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          {roles.map((r) => (
            <div key={r.role} className="p-4 transition-colors hover:bg-teal-50/35">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-slate-900">{r.role}</span>
                {r.is_immutable ? (
                  <Lock className="h-3.5 w-3.5 text-teal-700" aria-label="Immutable core role" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">{r.label}</p>
              <div className="mt-3 flex items-center justify-between font-mono text-xs tabular-nums text-slate-700">
                <span>
                  {r.active_count}/{r.user_count} active
                </span>
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-800 font-semibold">
                  {r.permission_count} perms
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* OPD Consultation Mode Summary & Recent Appointments */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              OPD Consultation Mode Overview
            </h3>
            <p className="text-xs text-slate-500">
              Active appointments segmented by Online vs Face-to-Face consultation mode.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-medium text-sky-800">
              <Video className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
              <span>
                Online: <strong>{consultation_metrics?.online_consultations ?? 0}</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-teal-800">
              <UserCheck className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              <span>
                Face-to-Face: <strong>{consultation_metrics?.face_to_face_consultations ?? 0}</strong>
              </span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="font-semibold text-teal-700 hover:underline whitespace-nowrap"
            >
              Open Appointments
            </button>
          </div>
        </div>
        {recent_appointments.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No live OPD appointments recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Doctor</th>
                  <th className="px-4 py-3">Schedule</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recent_appointments.slice(0, 6).map((appt) => {
                  const patientLabel = appt.patient_name || `Patient #${appt.patient_id}`;
                  return (
                    <tr
                      key={appt.appointment_id}
                      className="transition-colors duration-150 hover:bg-teal-50/35"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-700 tabular-nums">
                        {appt.appointment_ref}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <PersonAvatar name={patientLabel} size="xs" />
                          <span className="font-medium text-slate-900">{patientLabel}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {appt.doctor_name || `Slot #${appt.slot_id}`}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        {appt.slot_date
                          ? `${formatDisplayDate(appt.slot_date)} ${appt.start_time || ''}`
                          : formatDisplayDate(appt.created_on)}
                      </td>
                      <td className="px-4 py-3">
                        <ConsultationModeBadge mode={appt.consultation_mode} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusIndicator status={appt.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3 Live Governance Activity Panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Recent User Registrations */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">Recent User Registrations</h3>
            <button
              type="button"
              onClick={() => onNavigate('users-roles')}
              className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
            >
              Manage Users
            </button>
          </div>
          {recent_registrations.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">No user accounts found.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recent_registrations.map((u) => (
                <div
                  key={u.user_key}
                  className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-teal-50/35"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PersonAvatar name={u.full_name} size="xs" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{u.full_name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {ROLE_LABELS[u.role]} · {u.email}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusIndicator status={u.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Permission Changes */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">Recent Permission Changes</h3>
            <button
              type="button"
              onClick={() => onNavigate('permission-management')}
              className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
            >
              Edit Matrix
            </button>
          </div>
          {recent_permission_changes.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No permission or role modifications recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recent_permission_changes.map((log) => (
                <div
                  key={log.id}
                  className="px-5 py-3 space-y-1 transition-colors hover:bg-teal-50/35"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {log.action}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {formatDisplayDateTime(log.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2">{log.details}</p>
                  <p className="text-[11px] text-slate-500">
                    Actor: {log.actor_name} · Target: {log.target_label || 'System'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Security Activities */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">Recent Security Activities</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit-logs')}
              className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
            >
              Audit Logs
            </button>
          </div>
          {recent_security_activities.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No recent security events logged.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recent_security_activities.map((log) => (
                <div
                  key={log.id}
                  className="px-5 py-3 space-y-1 transition-colors hover:bg-teal-50/35"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-xs font-semibold ${
                        log.severity === 'critical'
                          ? 'text-red-700'
                          : log.severity === 'warning'
                            ? 'text-amber-800'
                            : 'text-slate-900'
                      }`}
                    >
                      {log.action}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {formatDisplayDateTime(log.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2">{log.details}</p>
                  <p className="text-[11px] text-slate-500">
                    {log.actor_name} ({log.actor_role})
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

