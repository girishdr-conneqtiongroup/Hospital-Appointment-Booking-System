import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Clock, Stethoscope } from 'lucide-react';
import type { Department, Doctor, DoctorLeave, DoctorShiftConfig, Patient } from '../../types/opd';
import { apiClient, isEndpointNotDeployedError } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ROLE_LABELS } from '../../utils/permissions';
import { formatDisplayDate } from '../../utils/rules';
import { formatGlobalCurrency } from '../../utils/globalBranch';
import {
  formatShiftSummary,
  getTodayIsoLocal,
  isDateCoveredByApprovedLeave,
  isDoctorWithinShiftWindow,
} from '../../utils/calendar';
import { RegionFields } from '../../components/common/RegionFields';
import { PersonAvatar } from '../../components/common/PersonAvatar';
import { StatusIndicator } from '../../components/layout/StatusIndicator';
import { DoctorShiftModal } from '../../components/modals/DoctorShiftModal';

export function ProfilePage() {
  const { user } = useAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [branchName, setBranchName] = useState<string | null>(null);
  const [currencyCode, setCurrencyCode] = useState('INR');
  const [doctorShift, setDoctorShift] = useState<DoctorShiftConfig | null>(null);
  const [onLeaveToday, setOnLeaveToday] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [shiftModalOpen, setShiftModalOpen] = useState(false);

  // Patient Edit State
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [locality, setLocality] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<'MALE' | 'FEMALE' | 'OTHER' | ''>('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [saving, setSaving] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      if (user.role === 'PATIENT') {
        const list = await apiClient.getPatients();
        const found =
          (user.patient_id ? list.find((p) => p.patient_id === user.patient_id) : undefined) ||
          list[0] ||
          null;
        setPatient(found);
        if (found) {
          setFirstName(found.first_name || '');
          setLastName(found.last_name || '');
          setPhoneNumber(found.phone_number || '');
          setEmail(found.email || '');
          setCity(found.city || '');
          setLocality(found.locality || '');
          setDob(found.date_of_birth ? found.date_of_birth.slice(0, 10) : '');
          setGender((found.gender as 'MALE' | 'FEMALE' | 'OTHER' | '') || '');
          setBloodGroup(found.blood_group || '');
        }
      } else if (user.role === 'DOCTOR') {
        const [docs, activeDepts, shiftsRes, leaves] = await Promise.all([
          apiClient.getDoctors(),
          apiClient.getDepartments(),
          apiClient.getDoctorShifts().catch(() => ({ shift: undefined })),
          apiClient.getLeaves().catch(() => [] as DoctorLeave[]),
        ]);
        const depts = await apiClient.resolveDepartmentsForIds(
          docs.map((d) => d.department_id),
          activeDepts,
        );
        let found =
          (user.doctor_id ? docs.find((d) => d.doctor_id === user.doctor_id) : undefined) ||
          null;
        let resolvedBranchName: string | null = user.branch_name || null;
        let resolvedCurrency = user.currency_code || 'INR';

        if (!found) {
          const overview = await globalApi.getPublicOverview().catch(() => null);
          const globalDocs = overview?.global_doctors ?? [];
          const targetId = user.global_doctor_id ?? user.doctor_id;
          const cleanUserName = user.full_name.replace(/^dr\.?\s*/i, '').trim().toLowerCase();
          const gd =
            (targetId
              ? globalDocs.find((g) => Number(g.global_doctor_id) === Number(targetId))
              : undefined) ||
            globalDocs.find(
              (g) => `${g.first_name} ${g.last_name}`.trim().toLowerCase() === cleanUserName,
            );
          if (gd) {
            found = {
              doctor_id: gd.global_doctor_id,
              department_id: gd.global_dept_id,
              department_name: gd.department_name || `Department #${gd.global_dept_id}`,
              first_name: gd.first_name,
              last_name: gd.last_name,
              specialization: gd.specialization ?? null,
              consultation_fee: Number(gd.local_consultation_fee || 0),
              tele_consult_flag: gd.tele_consult_flag === 'N' ? 'N' : 'Y',
              employment_type: gd.employment_type === 'PART_TIME' ? 'PART_TIME' : 'FULL_TIME',
              is_active: gd.is_active === 'N' ? 'N' : 'Y',
            };
            resolvedBranchName = gd.branch_name || resolvedBranchName;
            resolvedCurrency = gd.currency_code || resolvedCurrency;
          }
        }

        if (!found && !user.doctor_id && !user.global_doctor_id) {
          found = docs[0] || null;
        }

        setDoctor(found);
        setDepartments(depts);
        setBranchName(resolvedBranchName);
        setCurrencyCode(resolvedCurrency);
        setDoctorShift(shiftsRes.shift || null);
        setOnLeaveToday(
          found ? isDateCoveredByApprovedLeave(getTodayIsoLocal(), leaves, found.doctor_id) : false,
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load profile', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, notify]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (user?.role !== 'DOCTOR') return;
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [user?.role]);

  const handleSavePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient) return;
    if (!firstName.trim() || !lastName.trim() || !phoneNumber.trim() || !city.trim() || !locality.trim()) {
      notify('First name, last name, phone number, city, and locality are required', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiClient.updatePatient(patient.patient_id, {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone_number: phoneNumber.trim(),
        email: email.trim(),
        city: city.trim(),
        locality: locality.trim(),
        date_of_birth: dob || undefined,
        gender: gender || undefined,
        blood_group: bloodGroup.trim() || undefined,
      });
      notify('Profile updated in Oracle GIRISH_PATIENTS', 'success');
      await loadProfile();
    } catch (err) {
      if (isEndpointNotDeployedError(err)) {
        notify('PUT /patients/:id ORDS endpoint is unavailable.', 'error');
      } else {
        notify(err instanceof Error ? err.message : 'Unable to update profile', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-56 animate-pulse rounded bg-slate-200" />
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (user.role === 'PATIENT') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">My Patient Profile</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Personal demographics stored in Oracle GIRISH_PATIENTS.
          </p>
        </div>

        {!patient ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No linked patient record found for your account ({user.email}).
          </div>
        ) : (
          <form
            onSubmit={handleSavePatient}
            className="overflow-hidden rounded-2xl border border-teal-200/80 bg-white shadow-[0_4px_20px_-6px_rgba(13,148,136,0.12)]"
          >
            <div className="relative border-b border-slate-100 bg-gradient-to-r from-teal-50 via-teal-50/40 to-white px-6 py-5">
              <Building2
                className="pointer-events-none absolute -bottom-5 -right-3 h-32 w-32 text-teal-700/[0.06]"
                aria-hidden="true"
              />
              <div className="relative flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <PersonAvatar
                    name={`${patient.first_name} ${patient.last_name}`}
                    size="lg"
                    className="ring-2 ring-white rounded-full shadow-xs"
                  />
                  <div>
                    <h3 className="text-lg font-bold tracking-tight text-slate-900">
                      {patient.first_name} {patient.last_name}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600 font-mono tabular-nums">
                      Patient ID #{patient.patient_id} · {user.email}
                    </p>
                  </div>
                </div>
                <StatusIndicator status="ACTIVE" />
              </div>
            </div>
            <div className="p-6 space-y-5">

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="prof-first" className="block text-sm font-medium text-slate-700">
                  First name *
                </label>
                <input
                  id="prof-first"
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="prof-last" className="block text-sm font-medium text-slate-700">
                  Last name *
                </label>
                <input
                  id="prof-last"
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="prof-phone" className="block text-sm font-medium text-slate-700">
                  Phone number *
                </label>
                <input
                  id="prof-phone"
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="prof-email" className="block text-sm font-medium text-slate-700">
                  Email
                </label>
                <input
                  id="prof-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <RegionFields
              idPrefix="prof"
              city={city}
              locality={locality}
              onCityChange={setCity}
              onLocalityChange={setLocality}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="prof-dob" className="block text-sm font-medium text-slate-700">
                  Date of birth
                </label>
                <input
                  id="prof-dob"
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="prof-gender" className="block text-sm font-medium text-slate-700">
                  Gender
                </label>
                <select
                  id="prof-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'MALE' | 'FEMALE' | 'OTHER' | '')}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                >
                  <option value="">Select</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="prof-blood" className="block text-sm font-medium text-slate-700">
                  Blood group
                </label>
                <input
                  id="prof-blood"
                  type="text"
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  placeholder="O+"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-4">
              <span className="text-xs text-slate-500">
                Recorded DOB: {formatDisplayDate(patient.date_of_birth)}
              </span>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
            </div>
          </form>
        )}
      </div>
    );
  }

  if (user.role === 'DOCTOR' && doctor) {
    const deptName =
      departments.find((d) => d.department_id === doctor.department_id)?.department_name ||
      doctor.department_name ||
      user.department_name ||
      `Department #${doctor.department_id}`;
    const isOnDutyNow = isDoctorWithinShiftWindow({
      shiftConfig: doctorShift,
      isOnLeaveToday: onLeaveToday,
      isActive: doctor.is_active,
      now,
    });

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Doctor Clinical Profile</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Practitioner record and recurring OPD consultation schedule from Oracle.
          </p>
        </div>

        <div className="overflow-hidden rounded-2xl border border-teal-200/80 bg-white shadow-[0_4px_20px_-6px_rgba(13,148,136,0.12)]">
          <div className="relative bg-gradient-to-r from-teal-50 via-teal-50/40 to-white p-6 border-b border-slate-100">
            <Building2
              className="pointer-events-none absolute -bottom-5 -right-3 h-36 w-36 text-teal-700/[0.06]"
              aria-hidden="true"
            />
            <div className="relative flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <PersonAvatar
                  name={`Dr. ${doctor.first_name} ${doctor.last_name}`}
                  size="lg"
                  statusDot={
                    doctor.is_active === 'N'
                      ? 'offline'
                      : onLeaveToday
                        ? 'leave'
                        : isOnDutyNow
                          ? 'online'
                          : undefined
                  }
                  className="ring-2 ring-white rounded-full shadow-xs"
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-xl font-bold tracking-tight text-slate-900">
                      Dr. {doctor.first_name} {doctor.last_name}
                    </h3>
                    {doctor.is_active === 'N' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                        <span>Inactive</span>
                      </span>
                    ) : onLeaveToday ? (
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
                        {deptName} OPD • Consultation{' '}
                        {formatGlobalCurrency(doctor.consultation_fee, currencyCode)}
                      </span>
                    </span>
                    {branchName && (
                      <span className="inline-flex items-center rounded border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                        {branchName}
                      </span>
                    )}
                    {doctor.specialization && (
                      <span className="text-xs font-medium text-slate-600">
                        {doctor.specialization}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <StatusIndicator status={doctor.is_active === 'N' ? 'INACTIVE' : 'ACTIVE'} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 p-6 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <p className="text-xs font-medium text-slate-500">Doctor ID</p>
              <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                #{doctor.doctor_id}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <p className="text-xs font-medium text-slate-500">Consultation Fee</p>
              <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                {formatGlobalCurrency(doctor.consultation_fee, currencyCode)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <p className="text-xs font-medium text-slate-500">Tele-Consultation</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {doctor.tele_consult_flag === 'Y' ? 'Enabled' : 'In-person only'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <p className="text-xs font-medium text-slate-500">Employment</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {doctor.employment_type === 'PART_TIME' ? 'Part-time' : 'Full-time'}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Clock className="h-4 w-4 text-teal-700" aria-hidden="true" />
                <span>Registered OPD Shift Window</span>
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Your shift window defines daily working hours. Any shift update requires administrator approval.
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(doctorShift?.pending_change_request)}
              onClick={() => setShiftModalOpen(true)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {doctorShift?.pending_change_request
                ? 'Shift Change Pending Approval'
                : doctorShift?.is_registered
                  ? 'Request Shift Change'
                  : 'Register Shift Window'}
            </button>
          </div>

          {doctorShift ? (
            <div className="mt-4 grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-500">Shift Sessions &amp; Slot Length</p>
                <p className="mt-1 font-mono text-sm font-semibold text-slate-900">
                  {formatShiftSummary(doctorShift.sessions, doctorShift.slot_duration_mins)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Working Days</p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {doctorShift.working_days.map((d) => d.slice(0, 3)).join(', ')}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Registration Status</p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {doctorShift.is_registered ? 'Confirmed' : 'Pending first-login registration'}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">Unable to load shift configuration.</p>
          )}
        </div>

        <DoctorShiftModal
          open={shiftModalOpen}
          mode={doctorShift?.is_registered ? 'change' : 'register'}
          doctorName={`Dr. ${doctor.first_name} ${doctor.last_name}`}
          shift={doctorShift}
          onClose={() => setShiftModalOpen(false)}
          onCompleted={loadProfile}
        />
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-teal-200/80 bg-white shadow-[0_4px_20px_-6px_rgba(13,148,136,0.12)]">
      <div className="relative border-b border-slate-100 bg-gradient-to-r from-teal-50 via-teal-50/40 to-white p-6">
        <Building2
          className="pointer-events-none absolute -bottom-5 -right-3 h-32 w-32 text-teal-700/[0.06]"
          aria-hidden="true"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <PersonAvatar
              name={user.full_name}
              size="lg"
              className="ring-2 ring-white rounded-full shadow-xs"
            />
            <div>
              <h2 className="text-xl font-bold tracking-tight text-slate-900">{user.full_name}</h2>
              <p className="mt-0.5 text-sm text-slate-600">
                {ROLE_LABELS[user.role]} · {user.email}
              </p>
            </div>
          </div>
          <StatusIndicator status="ACTIVE" />
        </div>
      </div>
      <div className="p-6 text-xs text-slate-600">
        Username: <span className="font-mono font-medium text-slate-900">{user.username}</span>
      </div>
    </div>
  );
}
