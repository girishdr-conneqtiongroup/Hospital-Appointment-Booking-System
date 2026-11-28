import {
  Building2,
  Calendar,
  CalendarClock,
  CalendarPlus,
  ClipboardCheck,
  ListOrdered,
  RefreshCw,
  UserPlus,
  Users,
} from 'lucide-react';
import type { DashboardSummaryResponse, RouteKey } from '../../types/opd';
import { useAuth } from '../../context/AuthContext';
import { canAccessRoute, hasModulePermission } from '../../utils/permissions';
import { formatCurrencyInr, formatDisplayDate } from '../../utils/rules';
import { ConsultationModeBadge, StatusIndicator } from '../../components/layout/StatusIndicator';
import { PersonAvatar } from '../../components/common/PersonAvatar';

interface ReceptionistDashboardProps {
  data: DashboardSummaryResponse;
  onRefresh: () => void;
  refreshing: boolean;
  onNavigate: (route: RouteKey) => void;
}

export function ReceptionistDashboard({
  data,
  onRefresh,
  refreshing,
  onNavigate,
}: ReceptionistDashboardProps) {
  const { user } = useAuth();
  const { metrics } = data;
  const canRegisterPatient = canAccessRoute(user, 'register-patient');
  const canBookAppointment = canAccessRoute(user, 'book-appointment');
  const showSlots = canAccessRoute(user, 'slots');
  const showAppointments = canAccessRoute(user, 'appointments');
  const showPayments = hasModulePermission(user, 'PAYMENTS', 'VIEW');

  const displayName = user?.full_name || 'Front Desk Coordinator';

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
                  Front-Desk Operations
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-teal-900 shadow-2xs">
                  <ClipboardCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>OPD Reception</span>
                </span>
              </div>
              <p className="mt-1.5 text-sm text-slate-600">
                Manage patient registrations, walk-in bookings, slot availability, and daily token queues.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canRegisterPatient && (
              <button
                type="button"
                onClick={() => onNavigate('register-patient')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>Register Patient</span>
              </button>
            )}
            {canBookAppointment && (
              <button
                type="button"
                onClick={() => onNavigate('book-appointment')}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-teal-800 whitespace-nowrap"
              >
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                <span>Book Walk-in / OPD</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh dashboard data"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Registered Patients
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Users className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_patients}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Searchable at front desk</p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-sky-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Appointments
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Calendar className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_appointments}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.held_appointments} held · {metrics.confirmed_appointments} confirmed ·{' '}
            {metrics.online_consultations ?? 0} online · {metrics.face_to_face_consultations ?? 0}{' '}
            face-to-face
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Open Slots
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <CalendarClock className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.available_slots_today}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Out of {metrics.total_slots_today} active slots
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-emerald-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Token Queue
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ListOrdered className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.waiting_tokens}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {showPayments
              ? `Waiting · ${formatCurrencyInr(metrics.total_payments_amount)} collected`
              : `${metrics.in_consultation_tokens} in consultation · ${metrics.done_tokens} done`}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-semibold text-slate-900">Upcoming Available Slots</h3>
            {showSlots && (
              <button
                type="button"
                onClick={() => onNavigate('slots')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                All Slots
              </button>
            )}
          </div>
          {data.upcoming_slots.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No upcoming slots returned from Oracle ORDS.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Doctor</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.upcoming_slots.slice(0, 8).map((slot) => {
                    const docLabel =
                      slot.doctor_name ||
                      (slot.doctor_id ? `Doctor #${slot.doctor_id}` : 'Assigned Doctor');
                    return (
                      <tr
                        key={slot.slot_id}
                        className="transition-colors duration-150 hover:bg-teal-50/35"
                      >
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                          {formatDisplayDate(slot.slot_date)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-900 tabular-nums">
                          {slot.start_time} – {slot.end_time}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <PersonAvatar name={docLabel} size="xs" />
                            <span className="font-medium text-slate-900">{docLabel}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{slot.department_name || '—'}</td>
                        <td className="px-4 py-3">
                          <StatusIndicator status={slot.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-semibold text-slate-900">Recent Bookings</h3>
            {showAppointments && (
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                Manage
              </button>
            )}
          </div>
          {data.recent_appointments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No bookings yet.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recent_appointments.slice(0, 6).map((appt) => (
                <div
                  key={appt.appointment_id}
                  className="px-5 py-3.5 space-y-2 transition-colors hover:bg-teal-50/35"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PersonAvatar name={appt.patient_name} size="xs" />
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {appt.patient_name}
                      </span>
                    </div>
                    <StatusIndicator status={appt.status} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pl-9">
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {appt.appointment_ref} · {appt.doctor_name || `Slot #${appt.slot_id}`}
                    </p>
                    <ConsultationModeBadge mode={appt.consultation_mode} />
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

