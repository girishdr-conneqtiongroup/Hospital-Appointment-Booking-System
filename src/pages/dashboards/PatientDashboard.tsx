import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  CalendarPlus,
  Check,
  CheckCheck,
  Clock,
  CreditCard,
  Globe2,
  HeartPulse,
  Hospital,
  ListOrdered,
  MapPin,
  Phone,
  RefreshCw,
  Stethoscope,
  XCircle,
} from 'lucide-react';
import type {
  Appointment,
  AuthUser,
  DashboardSummaryResponse,
  GlobalNetworkPayload,
  GlobalPatientProfile,
  PortalNotification,
  RouteKey,
} from '../../types/opd';
import { apiClient } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { useToast } from '../../context/ToastContext';
import { canAccessRoute, hasModulePermission } from '../../utils/permissions';
import { GLOBAL_HERO_IMAGE, getCountryVisual } from '../../utils/globalBranchMedia';
import { formatGlobalCurrency } from '../../utils/globalBranch';
import {
  canCancelAppointment,
  canConfirmHeldAppointment,
  formatCurrencyInr,
  formatDisplayDate,
  formatDisplayDateTime,
  formatHoldRemaining,
  isHoldExpired,
  wasAppointmentHoldExpired,
} from '../../utils/rules';
import { ConsultationModeBadge, StatusIndicator } from '../../components/layout/StatusIndicator';
import { PersonAvatar } from '../../components/common/PersonAvatar';
import {
  AppointmentPaymentModal,
  type PaymentModalAppointmentDetails,
} from '../../components/modals/AppointmentPaymentModal';

interface PatientDashboardProps {
  user: AuthUser;
  data: DashboardSummaryResponse;
  onRefresh: () => void;
  refreshing: boolean;
  onNavigate: (route: RouteKey) => void;
  notifications?: PortalNotification[];
  onMarkNotificationRead?: (ids: string[]) => Promise<void> | void;
  onMarkAllNotificationsRead?: () => Promise<void> | void;
}

export function PatientDashboard({
  user,
  data,
  onRefresh,
  refreshing,
  onNavigate,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
}: PatientDashboardProps) {
  const { notify } = useToast();
  const { metrics, patient_profile } = data;
  const canBook = canAccessRoute(user, 'book-appointment');
  const showAppointments = canAccessRoute(user, 'appointments');
  const canConfirm =
    hasModulePermission(user, 'APPOINTMENTS', 'UPDATE') ||
    (user.role === 'PATIENT' && hasModulePermission(user, 'APPOINTMENTS', 'CREATE'));
  const canCancel = hasModulePermission(user, 'APPOINTMENTS', 'DELETE');
  const showPayments = hasModulePermission(user, 'PAYMENTS', 'VIEW');
  const showPrescriptions = canAccessRoute(user, 'prescriptions');
  const unreadNotifications = notifications.filter((n) => !n.read);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyApptId, setBusyApptId] = useState<number | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<PaymentModalAppointmentDetails | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const autoSweptRef = useRef<Set<number>>(new Set());
  const [globalNetwork, setGlobalNetwork] = useState<GlobalNetworkPayload | null>(null);
  const [globalProfile, setGlobalProfile] = useState<GlobalPatientProfile | null>(null);

  const patientDisplayName = patient_profile
    ? `${patient_profile.first_name} ${patient_profile.last_name}`
    : user.full_name;

  useEffect(() => {
    Promise.all([
      globalApi.getNetwork().catch(() => null),
      user.patient_id
        ? globalApi.getPatientProfiles().catch(() => [])
        : Promise.resolve([]),
    ]).then(([net, profiles]) => {
      if (net) setGlobalNetwork(net);
      if (user.patient_id && Array.isArray(profiles)) {
        const match = profiles.find((p) => p.patient_id === user.patient_id) || null;
        setGlobalProfile(match);
      }
    });
  }, [user.patient_id]);

  useEffect(() => {
    if (!data.recent_appointments.some((a) => a.status === 'HELD')) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [data.recent_appointments]);

  useEffect(() => {
    const newlyExpired = data.recent_appointments.filter(
      (a) =>
        a.status === 'HELD' &&
        isHoldExpired(a.hold_expires_at, nowMs) &&
        !autoSweptRef.current.has(a.appointment_id),
    );
    if (newlyExpired.length === 0) return;
    for (const a of newlyExpired) autoSweptRef.current.add(a.appointment_id);
    onRefresh();
  }, [data.recent_appointments, nowMs, onRefresh]);

  const handleOpenConfirmPaymentModal = (appt: Appointment) => {
    const doc = data.doctors.find((d) => d.doctor_id === appt.doctor_id);
    const fee = Number(appt.consultation_fee ?? doc?.consultation_fee ?? 0);
    setPaymentTarget({
      appointment_id: appt.appointment_id,
      appointment_ref: appt.appointment_ref,
      doctor_name:
        appt.doctor_name ||
        (doc ? `Dr. ${doc.first_name} ${doc.last_name}` : `Slot #${appt.slot_id}`),
      department_name: appt.department_name || 'OPD',
      patient_name: appt.patient_name,
      slot_date: appt.slot_date,
      start_time: appt.start_time,
      end_time: appt.end_time,
      consultation_mode: appt.consultation_mode,
      consultation_fee: fee,
      currency_code: appt.currency_code ?? null,
    });
  };

  const handlePayAndConfirmAppointment = async (
    paymentMethod: 'UPI' | 'CARD' | 'NET_BANKING' | 'CASH',
  ) => {
    if (!paymentTarget) return;
    setPaymentBusy(true);
    try {
      const res = await apiClient.payAndConfirmAppointment(paymentTarget.appointment_id, {
        payment_method: paymentMethod,
      });
      const code = (paymentTarget.currency_code || 'INR').trim().toUpperCase();
      const formattedFee =
        code === 'INR'
          ? formatCurrencyInr(paymentTarget.consultation_fee)
          : formatGlobalCurrency(paymentTarget.consultation_fee, code);
      notify(
        `Paid ${formattedFee} (${res.payment_ref || paymentMethod}) · Appointment ${paymentTarget.appointment_ref} confirmed!`,
        'success',
      );
      setPaymentTarget(null);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Payment or confirmation failed', 'error');
      onRefresh();
    } finally {
      setPaymentBusy(false);
    }
  };

  const handleQuickHoldAction = async (appt: Appointment, action: 'cancel') => {
    setBusyApptId(appt.appointment_id);
    try {
      await apiClient.cancelAppointment(appt.appointment_id);
      notify(`Appointment ${appt.appointment_ref} cancelled and slot released`, 'success');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : `Unable to ${action} appointment`, 'error');
      onRefresh();
    } finally {
      setBusyApptId(null);
    }
  };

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
              name={patientDisplayName}
              size="lg"
              className="ring-2 ring-white rounded-full shadow-xs"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  Welcome, {patientDisplayName}
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                  <HeartPulse className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  <span>Outpatient Care</span>
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xl sm:rounded-full border border-teal-200 bg-white/90 px-3 py-1 text-xs font-semibold text-teal-900 shadow-2xs">
                  <Phone className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>
                    {patient_profile?.phone_number
                      ? `Phone ${patient_profile.phone_number}`
                      : user.email}
                    {patient_profile?.blood_group ? ` • Blood Group ${patient_profile.blood_group}` : ''}
                    {patient_profile?.gender ? ` • ${patient_profile.gender}` : ''}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canBook && (
              <button
                type="button"
                onClick={() => onNavigate('book-appointment')}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-teal-800 whitespace-nowrap"
              >
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                <span>Book Appointment</span>
              </button>
            )}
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
            {metrics.confirmed_appointments} confirmed · {metrics.held_appointments} held
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-sky-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Departments
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Building2 className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.total_departments}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.total_doctors} specialists available
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 border-l-4 border-l-indigo-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              My Tokens
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <ListOrdered className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {metrics.waiting_tokens + metrics.in_consultation_tokens}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Active queue tokens</p>
        </div>

        {showPayments && (
          <div className="rounded-xl border border-slate-200 border-l-4 border-l-emerald-600 bg-white p-5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)] transition-shadow hover:shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Payments
              </span>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <CreditCard className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
              {formatCurrencyInr(metrics.total_payments_amount)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
              {metrics.payments_count} receipts
            </p>
          </div>
        )}
      </div>

      {/* Global Hospitals & Preferred Home Branch Showcase */}
      {globalNetwork && globalNetwork.branches.length > 0 && (() => {
        const homeBranch =
          globalNetwork.branches.find((b) => b.branch_id === globalProfile?.home_branch_id) ||
          globalNetwork.branches.find((b) => b.is_headquarters === 'Y') ||
          globalNetwork.branches[0];
        const homeVisual = getCountryVisual(homeBranch?.country_code);
        return (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_4px_20px_-6px_rgba(15,23,42,0.08)]">
            <div className="grid grid-cols-1 lg:grid-cols-12">
              <div className="relative min-h-[180px] bg-teal-950 lg:col-span-5">
                <img
                  src={homeBranch ? homeVisual.src : GLOBAL_HERO_IMAGE}
                  alt={homeBranch?.branch_name || 'CarePulse Global Hospitals'}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-85"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent"
                  aria-hidden="true"
                />
                <div className="relative z-10 flex h-full flex-col justify-end p-5 text-white">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-teal-200">
                    <MapPin className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />
                    <span>
                      {globalProfile?.home_branch_id ? 'Preferred Home Branch' : 'Featured Flagship Center'}
                    </span>
                  </span>
                  <h3 className="mt-1 text-lg font-bold tracking-tight text-white">
                    {homeBranch?.branch_name}
                  </h3>
                  <p className="mt-0.5 text-xs text-teal-50/90">
                    {homeBranch?.city}, {homeBranch?.country_name} ·{' '}
                    {homeBranch?.currency_code}
                  </p>
                </div>
              </div>

              <div className="flex flex-col justify-between p-5 lg:col-span-7">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
                        <Globe2 className="h-4 w-4" aria-hidden="true" />
                        <span>Global Hospital Network</span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-slate-900 sm:text-lg">
                        Book care across {globalNetwork.countries.length} countries &amp;{' '}
                        {globalNetwork.branches.length} branches
                      </h3>
                      <p className="mt-1 text-xs text-slate-600">
                        Browse branch-specific specialists, view fees in local currency, and choose your preferred home hospital.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('global-network')}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-teal-800"
                    >
                      <Hospital className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Explore Global Hospitals</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    {globalNetwork.countries.slice(0, 5).map((country) => {
                      const vis = getCountryVisual(country.country_code);
                      const count = globalNetwork.branches.filter(
                        (b) => b.country_id === country.country_id && b.is_active === 'Y',
                      ).length;
                      return (
                        <button
                          key={country.country_id}
                          type="button"
                          onClick={() => onNavigate('global-network')}
                          className="group overflow-hidden rounded-lg border border-slate-200 bg-slate-50/50 text-left transition-colors hover:border-teal-400 hover:bg-white"
                        >
                          <img
                            src={vis.src}
                            alt={vis.alt}
                            referrerPolicy="no-referrer"
                            className="h-14 w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                          <div className="p-2">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {country.country_name}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {count} {count === 1 ? 'branch' : 'branches'}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Prescription Notifications */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <Bell className="h-4 w-4" aria-hidden="true" />
            </span>
            <h3 className="text-base font-semibold text-slate-900">Prescription Notifications</h3>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                unreadNotifications.length > 0
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {unreadNotifications.length} unread
            </span>
          </div>
          <div className="flex items-center gap-3">
            {unreadNotifications.length > 0 && onMarkAllNotificationsRead && (
              <button
                type="button"
                onClick={() => void onMarkAllNotificationsRead()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            )}
            {showPrescriptions && (
              <button
                type="button"
                onClick={() => onNavigate('prescriptions')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                Open Prescriptions
              </button>
            )}
          </div>
        </div>
        {unreadNotifications.length === 0 ? (
          <div className="px-5 py-6 text-sm text-slate-500">
            No unread prescription notifications. You will be notified here whenever a doctor issues or updates a prescription.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {unreadNotifications.slice(0, 8).map((n) => (
              <div
                key={n.id}
                className="flex flex-col gap-3 bg-teal-50/40 px-5 py-3.5 transition-colors hover:bg-teal-50/60 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-teal-600" />
                    <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                    {n.appointment_ref && (
                      <span className="font-mono text-xs text-slate-500">
                        Ref: {n.appointment_ref}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700">{n.message}</p>
                  <p className="text-xs text-slate-500">
                    {n.doctor_name ? `Doctor: ${n.doctor_name} · ` : ''}
                    <span className="font-mono text-[11px]">
                      {formatDisplayDateTime(n.created_at)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {showPrescriptions && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onMarkNotificationRead) {
                          void onMarkNotificationRead([n.id]);
                        }
                        onNavigate('prescriptions');
                      }}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white shadow-2xs hover:bg-teal-800 whitespace-nowrap"
                    >
                      Check Prescription
                    </button>
                  )}
                  {onMarkNotificationRead && (
                    <button
                      type="button"
                      onClick={() => void onMarkNotificationRead([n.id])}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mark read</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-semibold text-slate-900">My Appointments</h3>
            {showAppointments && (
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                View All
              </button>
            )}
          </div>
          {data.recent_appointments.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">You have no appointments booked yet.</p>
              {canBook && (
                <button
                  type="button"
                  onClick={() => onNavigate('book-appointment')}
                  className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
                >
                  Book your first appointment
                </button>
              )}
            </div>
          ) : (
            (() => {
              const showActionCol =
                (canConfirm || canCancel) &&
                data.recent_appointments.some((appt) => {
                  const confirmAllowed = canConfirm && canConfirmHeldAppointment(appt, nowMs);
                  const cancelAllowed =
                    appt.status === 'HELD' && canCancel && canCancelAppointment(appt, nowMs);
                  return confirmAllowed || cancelAllowed;
                });
              return (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-2.5 py-3">Reference</th>
                        <th className="px-2.5 py-3">Doctor</th>
                        <th className="px-2.5 py-3">Date &amp; Time</th>
                        <th className="px-2.5 py-3">Mode</th>
                        <th className="px-2.5 py-3">Status</th>
                        {showActionCol && <th className="px-2.5 py-3 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.recent_appointments.map((appt) => {
                        const expired = wasAppointmentHoldExpired(appt, nowMs);
                        const confirmAllowed = canConfirm && canConfirmHeldAppointment(appt, nowMs);
                        const cancelAllowed =
                          appt.status === 'HELD' && canCancel && canCancelAppointment(appt, nowMs);
                        const isBusy = busyApptId === appt.appointment_id;
                        const doctorLabel = appt.doctor_name || `Slot #${appt.slot_id}`;
                        return (
                          <tr
                            key={appt.appointment_id}
                            className="transition-colors duration-150 hover:bg-teal-50/35"
                          >
                            <td className="px-2.5 py-3">
                              <div
                                title={appt.appointment_ref}
                                className="max-w-[96px] truncate font-mono text-xs font-medium text-slate-700 tabular-nums"
                              >
                                {appt.appointment_ref}
                              </div>
                              {appt.status === 'HELD' && appt.hold_expires_at && (
                                <div
                                  className={`mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] tabular-nums ${
                                    expired ? 'text-red-700' : 'text-amber-700'
                                  }`}
                                >
                                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>Hold: {formatHoldRemaining(appt.hold_expires_at, nowMs)}</span>
                                </div>
                              )}
                            </td>
                            <td className="px-2.5 py-3">
                              <div className="flex items-center gap-2">
                                <PersonAvatar name={doctorLabel} size="xs" />
                                <span
                                  className="max-w-[125px] truncate font-medium text-slate-900"
                                  title={doctorLabel}
                                >
                                  {doctorLabel}
                                </span>
                              </div>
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
                              <StatusIndicator
                                status={expired ? 'EXPIRED' : appt.status}
                                label={expired ? 'HOLD EXPIRED' : undefined}
                              />
                            </td>
                            {showActionCol && (
                              <td className="px-2.5 py-3 text-right whitespace-nowrap">
                                {confirmAllowed || cancelAllowed ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    {confirmAllowed && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleOpenConfirmPaymentModal(appt)}
                                        className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                                      >
                                        <Check className="h-3 w-3" aria-hidden="true" />
                                        <span>Confirm &amp; Pay</span>
                                      </button>
                                    )}
                                    {cancelAllowed && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleQuickHoldAction(appt, 'cancel')}
                                        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                                      >
                                        <XCircle className="h-3 w-3" aria-hidden="true" />
                                        <span>Cancel</span>
                                      </button>
                                    )}
                                  </div>
                                ) : null}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-semibold text-slate-900">Hospital Departments</h3>
            {canBook && (
              <button
                type="button"
                onClick={() => onNavigate('book-appointment')}
                className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
              >
                Open Booking Calendar
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {data.departments.map((dept) => {
              const docCount = data.doctors.filter(
                (doc) => doc.department_id === dept.department_id,
              ).length;
              return (
                <div
                  key={dept.department_id}
                  className="flex items-center justify-between px-5 py-3.5 transition-colors hover:bg-teal-50/35"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                      <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span className="truncate text-sm font-medium text-slate-900">
                      {dept.department_name}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-full border border-teal-200 bg-teal-50/70 px-2.5 py-0.5 font-mono text-xs font-medium text-teal-800 tabular-nums">
                    {docCount} {docCount === 1 ? 'doctor' : 'doctors'}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <AppointmentPaymentModal
        open={Boolean(paymentTarget)}
        appointment={paymentTarget}
        onPayAndConfirm={handlePayAndConfirmAppointment}
        onClose={() => setPaymentTarget(null)}
        busy={paymentBusy}
      />
    </div>
  );
}

