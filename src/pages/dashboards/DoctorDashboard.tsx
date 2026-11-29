import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  ListOrdered,
  RefreshCw,
  Stethoscope,
  UserX,
} from 'lucide-react';
import type { Appointment, AuthUser, DashboardSummaryResponse, RouteKey } from '../../types/opd';
import { apiClient } from '../../services/apiClient';
import { useToast } from '../../context/ToastContext';
import { canAccessRoute, hasModulePermission } from '../../utils/permissions';
import { formatDisplayDate } from '../../utils/rules';
import { formatGlobalCurrency } from '../../utils/globalBranch';
import {
  doesDoctorNeedDailySlotsPrompt,
  formatShiftSummary,
  getAppointmentsAwaitingOutcome,
  getTodayIsoLocal,
  isDoctorWithinShiftWindow,
} from '../../utils/calendar';
import { ConsultationModeBadge, StatusIndicator } from '../../components/layout/StatusIndicator';
import { PersonAvatar } from '../../components/common/PersonAvatar';
import { DoctorSlotCalendar } from '../../components/calendar/DoctorSlotCalendar';
import { DoctorShiftModal } from '../../components/modals/DoctorShiftModal';

interface DoctorDashboardProps {
  user: AuthUser;
  data: DashboardSummaryResponse;
  onRefresh: () => Promise<void> | void;
  refreshing: boolean;
  onNavigate: (route: RouteKey) => void;
}

export function DoctorDashboard({
  user,
  data,
  onRefresh,
  refreshing,
  onNavigate,
}: DoctorDashboardProps) {
  const {
    metrics,
    doctor_profile,
    doctor_templates = [],
    doctor_shift = null,
    doctor_all_slots,
    doctor_leaves = [],
  } = data;

  const { notify } = useToast();
  const [shiftChangeOpen, setShiftChangeOpen] = useState(false);
  const [submittingOutcomeKey, setSubmittingOutcomeKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const todayIso = getTodayIsoLocal(now);
  const doctorId = user.doctor_id ?? doctor_profile?.doctor_id ?? 0;
  const doctorDisplayName = doctor_profile
    ? `Dr. ${doctor_profile.first_name} ${doctor_profile.last_name}`
    : user.full_name;
  const allDoctorSlots = doctor_all_slots ?? data.upcoming_slots;
  const needsDailySlots = doesDoctorNeedDailySlotsPrompt(
    allDoctorSlots,
    doctor_leaves,
    doctorId,
    todayIso,
  );
  const pendingOutcomeAppointments =
    data.pending_outcome_appointments ??
    getAppointmentsAwaitingOutcome(data.recent_appointments, doctorId);

  const handleQuickOutcome = async (
    appt: Appointment,
    outcome: 'COMPLETED' | 'NO_SHOW',
  ) => {
    const key = `${appt.appointment_id}:${outcome}`;
    setSubmittingOutcomeKey(key);
    try {
      await apiClient.updateAppointmentOutcome(appt.appointment_id, outcome);
      notify(
        outcome === 'COMPLETED'
          ? `Marked ${appt.appointment_ref} (${appt.patient_name}) as Completed`
          : `Marked ${appt.appointment_ref} (${appt.patient_name}) as No-Show`,
        'success',
      );
      await onRefresh();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Unable to record appointment outcome',
        'error',
      );
    } finally {
      setSubmittingOutcomeKey(null);
    }
  };

  const showSlots = canAccessRoute(user, 'slots');
  const showAppointments = canAccessRoute(user, 'appointments');
  const canManageSlots = hasModulePermission(user, 'SLOTS', 'CREATE');
  const isOnLeaveToday = Boolean(data.doctor_on_leave_today);
  const isOnDutyNow = isDoctorWithinShiftWindow({
    shiftConfig: doctor_shift,
    isOnLeaveToday,
    isActive: doctor_profile?.is_active,
    now,
  });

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
              name={doctorDisplayName}
              size="lg"
              statusDot={isOnLeaveToday ? 'leave' : isOnDutyNow ? 'online' : undefined}
              className="ring-2 ring-white rounded-full shadow-xs"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  {doctorDisplayName}
                </h2>
                {isOnLeaveToday ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                    <span>On Leave</span>
                  </span>
                ) : isOnDutyNow ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span>On Duty</span>
                  </span>
                ) : null}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xl sm:rounded-full border border-teal-200 bg-white/90 px-3 py-1 text-xs font-semibold text-teal-900 shadow-2xs">
                  <Stethoscope className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>
                    {user.department_name || 'Clinical Department'} OPD
                    {doctor_profile
                      ? ` • Consultation ${formatGlobalCurrency(
                          doctor_profile.consultation_fee,
                          user.currency_code || 'INR',
                        )}`
                      : ''}
                  </span>
                </span>
                {user.branch_name && (
                  <span className="inline-flex items-center rounded border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                    {user.branch_name}
                  </span>
                )}
                {doctor_profile?.specialization && (
                  <span className="text-xs font-medium text-slate-600">
                    {doctor_profile.specialization}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {/* Daily Slot Confirmation Status */}
      {needsDailySlots ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Mandatory Daily Slot Confirmation Required ({formatDisplayDate(todayIso)})
              </p>
              <p className="mt-0.5 text-xs text-amber-900">
                You have not generated any working-hours slots for today yet. Click any slot on your calendar below to confirm your availability for today.
              </p>
            </div>
          </div>
          {showSlots && (
            <button
              type="button"
              onClick={() => onNavigate('slots')}
              className="rounded-lg bg-amber-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-900 whitespace-nowrap shrink-0"
            >
              Open Full Schedule
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-950">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>
            {data.doctor_on_leave_today
              ? `Approved leave active for today (${formatDisplayDate(todayIso)}).`
              : `Today's availability confirmed (${data.doctor_slots_today_count ?? metrics.total_slots_today} slot(s) active for ${formatDisplayDate(todayIso)}).`}
          </span>
        </div>
      )}

      {/* Pending Post-Slot Outcomes Section */}
      {pendingOutcomeAppointments.length > 0 && (
        <section className="rounded-xl border border-rose-200 bg-white">
          <div className="flex flex-col gap-1 border-b border-rose-100 bg-rose-50/70 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-rose-950">
                Post-Slot Outcomes Pending Confirmation ({pendingOutcomeAppointments.length})
              </h3>
              <p className="text-xs text-rose-800">
                Slot end time has passed. Explicitly mark each appointment as Completed or No-Show for accurate analytics.
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingOutcomeAppointments.map((appt) => {
              const isBusy = submittingOutcomeKey?.startsWith(`${appt.appointment_id}:`) ?? false;
              return (
                <div
                  key={appt.appointment_id}
                  className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-rose-50/30 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3">
                    <PersonAvatar name={appt.patient_name} size="sm" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {appt.patient_name}
                        </span>
                        <span className="font-mono text-xs text-slate-500 tabular-nums">
                          {appt.appointment_ref}
                        </span>
                        <ConsultationModeBadge mode={appt.consultation_mode} />
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums">
                        {formatDisplayDate(appt.slot_date)} · {appt.start_time || '—'} –{' '}
                        {appt.end_time || '—'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickOutcome(appt, 'COMPLETED')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {submittingOutcomeKey === `${appt.appointment_id}:COMPLETED`
                          ? 'Saving...'
                          : 'Completed'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickOutcome(appt, 'NO_SHOW')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                    >
                      <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {submittingOutcomeKey === `${appt.appointment_id}:NO_SHOW`
                          ? 'Saving...'
                          : 'No-Show'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Personal Doctor KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              My Appointments
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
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

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-sky-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Today&apos;s Slots
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <CalendarClock className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {data.doctor_slots_today_count ?? metrics.total_slots_today}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.available_slots_today} open for booking
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              My Shift Window
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <Clock className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-base font-bold tracking-tight text-slate-900 tabular-nums">
            {doctor_shift
              ? formatShiftSummary(doctor_shift.sessions, doctor_shift.slot_duration_mins)
              : '09:00–13:00 · 14:00–17:00'}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">
              {doctor_shift?.pending_change_request
                ? 'Change pending admin approval'
                : doctor_shift?.is_registered
                  ? 'Registered shift'
                  : 'Registration required'}
            </span>
            {!doctor_shift?.pending_change_request && canManageSlots && (
              <button
                type="button"
                onClick={() => setShiftChangeOpen(true)}
                className="font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                {doctor_shift?.is_registered ? 'Request Change' : 'Register'}
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-emerald-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Patient Queue
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ListOrdered className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.waiting_tokens}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.in_consultation_tokens} in consultation · {metrics.done_tokens} done
          </p>
        </div>
      </div>

      {/* Interactive Doctor Working-Hours Slot Calendar */}
      {doctorId > 0 && showSlots && (
        <DoctorSlotCalendar
          doctorId={doctorId}
          doctorName={doctorDisplayName}
          slots={allDoctorSlots}
          templates={doctor_templates}
          leaves={doctor_leaves}
          shiftConfig={doctor_shift}
          readOnly={!canManageSlots}
          onRequestShiftChange={canManageSlots ? () => setShiftChangeOpen(true) : undefined}
          onSlotsChanged={onRefresh}
          compact
        />
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-semibold text-slate-900">My Appointments</h3>
          {showAppointments && (
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
            >
              View All Appointments
            </button>
          )}
        </div>
        {data.recent_appointments.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No patient appointments are currently scheduled for your profile.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Patient</th>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recent_appointments.map((appt) => (
                  <tr
                    key={appt.appointment_id}
                    className="transition-colors duration-150 hover:bg-teal-50/35"
                  >
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-700 tabular-nums">
                      {appt.appointment_ref}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <PersonAvatar name={appt.patient_name} size="xs" />
                        <span className="font-medium text-slate-900">{appt.patient_name}</span>
                      </div>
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <DoctorShiftModal
        open={shiftChangeOpen}
        mode={doctor_shift?.is_registered ? 'change' : 'register'}
        doctorName={doctorDisplayName}
        shift={doctor_shift}
        onClose={() => setShiftChangeOpen(false)}
        onCompleted={onRefresh}
      />
    </div>
  );
}
