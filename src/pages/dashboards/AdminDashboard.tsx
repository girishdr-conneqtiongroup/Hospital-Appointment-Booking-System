import {
  BarChart3,
  Building2,
  Calendar,
  CalendarCheck,
  CreditCard,
  Globe2,
  Hospital,
  ListOrdered,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Users,
} from 'lucide-react';
import type { DashboardSummaryResponse, RouteKey } from '../../types/opd';
import { useAuth } from '../../context/AuthContext';
import { canAccessRoute, hasModulePermission } from '../../utils/permissions';
import { formatGlobalCurrency } from '../../utils/globalBranch';
import { formatDisplayDate } from '../../utils/rules';
import { ConsultationModeBadge, StatusIndicator } from '../../components/layout/StatusIndicator';
import { PersonAvatar } from '../../components/common/PersonAvatar';

interface DashboardProps {
  data: DashboardSummaryResponse;
  onRefresh: () => void;
  refreshing: boolean;
  onNavigate: (route: RouteKey) => void;
}

export function AdminDashboard({ data, onRefresh, refreshing, onNavigate }: DashboardProps) {
  const { user } = useAuth();
  const { metrics } = data;
  const showAnalytics = canAccessRoute(user, 'analytics');
  const showSlots = canAccessRoute(user, 'slots');
  const showApprovals = canAccessRoute(user, 'approvals');
  const showAppointments = canAccessRoute(user, 'appointments');
  const showBranchSetup = canAccessRoute(user, 'global-management');
  const showDepartments = canAccessRoute(user, 'departments');
  const showConsultationTypes = canAccessRoute(user, 'consultation-types');
  const showDoctors = canAccessRoute(user, 'doctors');
  const showPayments = hasModulePermission(user, 'PAYMENTS', 'VIEW');

  const displayName = user?.full_name || 'Hospital Administrator';
  const branchName = data.branch_name || user?.branch_name || 'CarePulse Bengaluru Headquarters';
  const branchCode = data.branch_code || null;
  const branchCurrency = data.branch_currency || user?.currency_code || 'INR';
  const isHqBranch = branchCode
    ? branchCode === 'IN-BLR-HQ'
    : branchName.toLowerCase().includes('headquarters');

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-teal-200/80 bg-gradient-to-r from-teal-50 via-teal-50/40 to-white p-5 shadow-[0_4px_20px_-6px_rgba(13,148,136,0.12)] sm:p-6">
        <Building2
          className="pointer-events-none absolute -bottom-5 -right-3 h-36 w-36 text-teal-700/[0.06]"
          aria-hidden="true"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4 sm:items-center">
            <PersonAvatar
              name={displayName}
              size="lg"
              className="ring-2 ring-white rounded-full shadow-xs"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  {branchName}
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-teal-900 shadow-2xs">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>Branch Admin{branchCode ? ` · ${branchCode}` : ''}</span>
                </span>
              </div>
              <p className="mt-1.5 text-sm text-slate-600">
                Branch-scoped operations for {branchName}. Departments, consultation types, and doctor updates apply strictly within this branch.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {showBranchSetup && (
              <button
                type="button"
                onClick={() => onNavigate('global-management')}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <Hospital className="h-4 w-4" aria-hidden="true" />
                <span>Branch Setup</span>
              </button>
            )}
            {showAnalytics && (
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-white px-3.5 py-2 text-sm font-medium text-teal-900 shadow-2xs transition-colors hover:bg-teal-50 whitespace-nowrap shrink-0"
              >
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
                <span>Analytics</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{refreshing ? 'Refreshing...' : 'Refresh data'}</span>
            </button>
          </div>
        </div>

        {(showDepartments || showConsultationTypes || showDoctors) && (
          <div className="relative mt-4 flex flex-wrap items-center gap-2 border-t border-teal-200/60 pt-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-900 mr-1">
              <Globe2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Branch Catalog Actions:</span>
            </span>
            {showDepartments && (
              <button
                type="button"
                onClick={() => onNavigate('departments')}
                className="rounded-md border border-teal-200 bg-white px-2.5 py-1 text-xs font-medium text-teal-900 hover:bg-teal-50"
              >
                Departments
              </button>
            )}
            {showConsultationTypes && (
              <button
                type="button"
                onClick={() => onNavigate('consultation-types')}
                className="rounded-md border border-teal-200 bg-white px-2.5 py-1 text-xs font-medium text-teal-900 hover:bg-teal-50"
              >
                Consultation Types
              </button>
            )}
            {showDoctors && (
              <button
                type="button"
                onClick={() => onNavigate('doctors')}
                className="rounded-md border border-teal-200 bg-white px-2.5 py-1 text-xs font-medium text-teal-900 hover:bg-teal-50"
              >
                Doctors
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Patients
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Users className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_patients}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {isHqBranch ? 'Registered in CarePulse HQ' : `Served at ${branchName}`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-sky-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Active Doctors
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Stethoscope className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_doctors}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Across {metrics.total_departments} active departments
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Appointments
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Calendar className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_appointments}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.confirmed_appointments} confirmed · {metrics.online_consultations ?? 0} online ·{' '}
            {metrics.face_to_face_consultations ?? 0} face-to-face
          </p>
        </div>

        {showPayments ? (
          <div className="rounded-xl border border-slate-200 border-l-4 border-l-emerald-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Payments Collected
              </span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <CreditCard className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
              {formatGlobalCurrency(metrics.total_payments_amount, branchCurrency)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
              {metrics.payments_count} recorded transactions
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 border-l-4 border-l-amber-500 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Pending Approvals
              </span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <CreditCard className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
              {metrics.pending_approvals ?? 0}
            </p>
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums">Awaiting review</p>
          </div>
        )}
      </div>

      {/* Operational breakdown strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] transition-shadow hover:shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <CalendarCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span>Slot Availability</span>
            </span>
            {showSlots && (
              <button
                type="button"
                onClick={() => onNavigate('slots')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                View doctor shifts
              </button>
            )}
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {metrics.available_slots_today} / {metrics.total_slots_today}
          </p>
          <p className="mt-1 text-xs text-slate-500">Doctor-confirmed slots in active schedule</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] transition-shadow hover:shadow-sm">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <ListOrdered className="h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
            <span>Token Queue Status</span>
          </span>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {metrics.waiting_tokens} waiting · {metrics.in_consultation_tokens} in consultation
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">{metrics.done_tokens} completed</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] transition-shadow hover:shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
              <span>Cancellations &amp; Approvals</span>
            </span>
            {showApprovals && (
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                Review
              </button>
            )}
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {metrics.pending_approvals ?? 0} pending · {metrics.cancelled_appointments} cancelled
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {metrics.held_appointments} held online bookings awaiting payment
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Recent Appointments */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-semibold text-slate-900">Recent Appointments</h3>
            {showAppointments && (
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                Open Appointments
              </button>
            )}
          </div>
          {data.recent_appointments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No appointments recorded yet for {branchName}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-2.5 py-3">Reference</th>
                    <th className="px-2.5 py-3">Patient</th>
                    <th className="px-2.5 py-3">Doctor</th>
                    <th className="px-2.5 py-3">Schedule</th>
                    <th className="px-2.5 py-3">Mode</th>
                    <th className="px-2.5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recent_appointments.map((appt) => {
                    const doctorLabel = appt.doctor_name || `Slot #${appt.slot_id}`;
                    return (
                      <tr
                        key={appt.appointment_id}
                        className="transition-colors duration-150 hover:bg-teal-50/35"
                      >
                        <td className="px-2.5 py-3">
                          <span
                            title={appt.appointment_ref}
                            className="block max-w-[88px] truncate font-mono text-xs font-medium text-slate-700 tabular-nums"
                          >
                            {appt.appointment_ref}
                          </span>
                        </td>
                        <td className="px-2.5 py-3">
                          <div className="flex items-center gap-1.5">
                            <PersonAvatar name={appt.patient_name} size="xs" />
                            <span
                              title={appt.patient_name}
                              className="max-w-[92px] truncate font-medium text-slate-900"
                            >
                              {appt.patient_name}
                            </span>
                          </div>
                        </td>
                        <td className="px-2.5 py-3 text-slate-600">
                          <span title={doctorLabel} className="block max-w-[96px] truncate">
                            {doctorLabel}
                          </span>
                        </td>
                        <td className="px-2.5 py-3 font-mono text-xs text-slate-600 tabular-nums">
                          {appt.slot_date
                            ? `${formatDisplayDate(appt.slot_date)} ${appt.start_time || ''}`
                            : formatDisplayDate(appt.created_on)}
                        </td>
                        <td className="px-2.5 py-3 whitespace-nowrap">
                          <ConsultationModeBadge mode={appt.consultation_mode} />
                        </td>
                        <td className="px-2.5 py-3 whitespace-nowrap">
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

        {/* Doctor Utilisation */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-semibold text-slate-900">Doctor Slot Utilisation</h3>
            {showSlots && (
              <button
                type="button"
                onClick={() => onNavigate('slots')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                View Slots
              </button>
            )}
          </div>
          {data.utilisation.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No future slot utilisation metrics available.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.utilisation.slice(0, 6).map((row, idx) => (
                <div
                  key={`${row.department_name}-${row.doctor_name}-${idx}`}
                  className="px-5 py-3.5 space-y-2 transition-colors hover:bg-teal-50/35"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PersonAvatar name={row.doctor_name} size="xs" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {row.doctor_name}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {row.department_name} · {row.total_slots} slots
                        </p>
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums shrink-0">
                      <p className="font-semibold text-teal-800">{row.avg_utilisation_pct}%</p>
                      <p className="text-slate-500">
                        {row.total_booked}/{row.total_capacity}
                      </p>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-teal-600 transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, row.avg_utilisation_pct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

