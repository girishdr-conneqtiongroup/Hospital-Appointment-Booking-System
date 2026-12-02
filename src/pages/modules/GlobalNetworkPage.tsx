import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  BedDouble,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Globe2,
  HeartPulse,
  Hospital,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Video,
} from 'lucide-react';
import type {
  Appointment,
  Department,
  Doctor,
  GlobalBranch,
  GlobalBranchReferral,
  GlobalNetworkPayload,
  GlobalPatientProfile,
  GlobalSlot,
  Patient,
  RouteKey,
} from '../../types/opd';
import { apiClient } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  BRANCH_TIER_LABELS,
  convertLocalToInr,
  filterBranchesByHierarchy,
  filterCitiesByStateOrCountry,
  filterConfirmedActiveGlobalSlots,
  filterStatesByCountry,
  formatGlobalCurrency,
  getBranchDepartments,
  getBranchDoctors,
  getLocalTimeInTimezone,
  summarizeNetworkCoverage,
} from '../../utils/globalBranch';
import { GLOBAL_HERO_IMAGE, getCountryVisual } from '../../utils/globalBranchMedia';
import { formatCurrencyInr, formatDisplayDate } from '../../utils/rules';
import { canAdminMutateBranch, canBookOnGlobalNetwork } from '../../utils/rbac';
import { PersonAvatar } from '../../components/common/PersonAvatar';
import { Modal } from '../../components/common/Modal';
import { StatusIndicator } from '../../components/layout/StatusIndicator';
import { DashboardSkeleton } from '../../components/layout/SkeletonBlock';

interface GlobalNetworkPageProps {
  onNavigate: (route: RouteKey) => void;
  onDataChanged?: () => Promise<void> | void;
}

export function GlobalNetworkPage({ onNavigate, onDataChanged }: GlobalNetworkPageProps) {
  const { user } = useAuth();
  const { notify } = useToast();
  const isPatient = user?.role === 'PATIENT';
  const canBookSlot = canBookOnGlobalNetwork(user?.role);
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const isStaff = !isPatient;

  const [network, setNetwork] = useState<GlobalNetworkPayload | null>(null);
  const [referrals, setReferrals] = useState<GlobalBranchReferral[]>([]);
  const [myProfile, setMyProfile] = useState<GlobalPatientProfile | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [coreDoctors, setCoreDoctors] = useState<Doctor[]>([]);
  const [coreDepts, setCoreDepts] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'explorer' | 'utilisation' | 'referrals'>('explorer');

  // Cascading geo filters
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [stateFilter, setStateFilter] = useState<string>('ALL');
  const [cityFilter, setCityFilter] = useState<string>('ALL');
  const [tierFilter, setTierFilter] = useState<string>('ALL');
  const [telehealthOnly, setTelehealthOnly] = useState(false);
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [search, setSearch] = useState('');

  // Branch inspector & booking modal
  const [selectedBranch, setSelectedBranch] = useState<GlobalBranch | null>(null);
  const [selectedDeptId, setSelectedDeptId] = useState<string>('ALL');
  const [branchSlots, setBranchSlots] = useState<GlobalSlot[]>([]);
  const [branchApptsCount, setBranchApptsCount] = useState(0);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [bookingMode, setBookingMode] = useState<'FACE_TO_FACE' | 'ONLINE'>('FACE_TO_FACE');
  const [bookingPatientId, setBookingPatientId] = useState<string>('');
  const [bookingBusySlotId, setBookingBusySlotId] = useState<number | null>(null);
  const [settingHomeBranchId, setSettingHomeBranchId] = useState<number | null>(null);

  // Quick open branch slot (for Doctors / Admins / Super Admin)
  const [slotFormOpen, setSlotFormOpen] = useState(false);
  const [slotDoctorId, setSlotDoctorId] = useState('');
  const [slotDate, setSlotDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [slotStart, setSlotStart] = useState('10:00');
  const [slotEnd, setSlotEnd] = useState('10:30');
  const [slotMax, setSlotMax] = useState('1');
  const [creatingSlot, setCreatingSlot] = useState(false);

  // Cross-branch referral modal (for Staff)
  const [refModalOpen, setRefModalOpen] = useState(false);
  const [refPatientId, setRefPatientId] = useState('');
  const [refSourceBranchId, setRefSourceBranchId] = useState('');
  const [refTargetBranchId, setRefTargetBranchId] = useState('');
  const [refDeptId, setRefDeptId] = useState('');
  const [refDoctorId, setRefDoctorId] = useState('');
  const [refPriority, setRefPriority] = useState<'ROUTINE' | 'URGENT' | 'EMERGENCY'>('ROUTINE');
  const [refReason, setRefReason] = useState('');
  const [refNotes, setRefNotes] = useState('');
  const [creatingRef, setCreatingRef] = useState(false);
  const [updatingRefId, setUpdatingRefId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [net, profiles, refs, pats, docs, depts] = await Promise.all([
        globalApi.getNetwork(),
        globalApi.getPatientProfiles().catch(() => [] as GlobalPatientProfile[]),
        isStaff ? globalApi.getReferrals().catch(() => [] as GlobalBranchReferral[]) : Promise.resolve([]),
        isStaff ? apiClient.getPatients().catch(() => [] as Patient[]) : Promise.resolve([]),
        apiClient.getDoctors().catch(() => [] as Doctor[]),
        apiClient.getDepartments().catch(() => [] as Department[]),
      ]);
      setNetwork(net);
      setReferrals(refs);
      setPatients(pats);
      setCoreDoctors(docs);
      setCoreDepts(depts);
      if (isPatient && user?.patient_id) {
        setMyProfile(
          profiles.find((p) => Number(p.patient_id) === Number(user.patient_id)) ?? null,
        );
      }
      if (pats[0] && !bookingPatientId) {
        setBookingPatientId(String(pats[0].patient_id));
      }
      if (pats[0] && !refPatientId) {
        setRefPatientId(String(pats[0].patient_id));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load Global CarePulse network', 'error');
    } finally {
      setLoading(false);
    }
  }, [isPatient, isStaff, notify, user?.patient_id, bookingPatientId, refPatientId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openBranchModal = async (branch: GlobalBranch) => {
    setSelectedBranch(branch);
    setSelectedDeptId('ALL');
    setSlotFormOpen(false);
    setSlotsLoading(true);
    try {
      const [slots, appts] = await Promise.all([
        globalApi.getSlots(branch.branch_id),
        globalApi.getAppointments(branch.branch_id).catch(() => []),
      ]);
      setBranchSlots(slots.filter((s) => s.status === 'AVAILABLE'));
      setBranchApptsCount(appts.length);
    } catch {
      setBranchSlots([]);
      setBranchApptsCount(0);
    } finally {
      setSlotsLoading(false);
    }
  };

  const handleSetHomeBranch = async (branch: GlobalBranch) => {
    if (!user?.patient_id) return;
    setSettingHomeBranchId(branch.branch_id);
    try {
      await globalApi.upsertPatientProfile({
        patient_id: user.patient_id,
        country_id: branch.country_id,
        home_branch_id: branch.branch_id,
        city: branch.city,
        preferred_currency: branch.currency_code,
      });
      notify(`Home branch set to ${branch.branch_name} (${branch.currency_code})`, 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save home branch', 'error');
    } finally {
      setSettingHomeBranchId(null);
    }
  };

  const handleBookBranchSlot = async (slot: GlobalSlot) => {
    if (!selectedBranch || !canBookSlot) return;
    const pid = user?.patient_id;
    if (!pid) {
      notify('Patient profile required to book a branch slot.', 'error');
      return;
    }
    setBookingBusySlotId(slot.slot_id);
    try {
      const res = await globalApi.bookAppointment({
        patient_id: pid,
        slot_id: slot.slot_id,
        branch_id: selectedBranch.branch_id,
        booking_source: 'ONLINE',
        consultation_mode: bookingMode,
      });
      notify(
        `Branch appointment held for 10 minutes (${res.appointment_ref || 'HELD'}). Visit My Appointments to Confirm & Pay or Cancel.`,
        'success',
      );
      await openBranchModal(selectedBranch);
      await onDataChanged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to book branch slot', 'error');
    } finally {
      setBookingBusySlotId(null);
    }
  };

  const handleCreateBranchSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const ownDoctorId = user?.global_doctor_id ?? user?.doctor_id;
    const effectiveDoctorId =
      user?.role === 'DOCTOR' && ownDoctorId ? String(ownDoctorId) : slotDoctorId;
    if (!selectedBranch || !effectiveDoctorId) {
      notify('Select an assigned branch doctor to open a slot.', 'error');
      return;
    }
    setCreatingSlot(true);
    try {
      await globalApi.createSlot({
        doctor_id: Number(effectiveDoctorId),
        branch_id: selectedBranch.branch_id,
        slot_date: slotDate,
        start_time: slotStart,
        end_time: slotEnd,
        max_patients_per_slot: Number(slotMax) || 1,
      });
      notify(`Opened branch slot at ${selectedBranch.branch_name}`, 'success');
      setSlotFormOpen(false);
      await openBranchModal(selectedBranch);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create branch slot', 'error');
    } finally {
      setCreatingSlot(false);
    }
  };

  const handleCreateReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refPatientId || !refSourceBranchId || !refTargetBranchId || !refDeptId || !refReason.trim()) {
      notify('Complete patient, source/target branches, department, and clinical reason.', 'error');
      return;
    }
    if (refSourceBranchId === refTargetBranchId) {
      notify('Source and target hospital branches must be different.', 'error');
      return;
    }
    const pat = patients.find((p) => String(p.patient_id) === refPatientId);
    setCreatingRef(true);
    try {
      const res = await globalApi.createReferral({
        patient_id: Number(refPatientId),
        patient_name: pat ? `${pat.first_name} ${pat.last_name}` : `Patient #${refPatientId}`,
        source_branch_id: Number(refSourceBranchId),
        target_branch_id: Number(refTargetBranchId),
        department_id: Number(refDeptId),
        doctor_id: refDoctorId ? Number(refDoctorId) : null,
        priority: refPriority,
        clinical_reason: refReason.trim(),
        notes: refNotes.trim(),
      });
      notify(`Referral ${res.referral_ref || ''} submitted to target branch`, 'success');
      setRefModalOpen(false);
      setRefReason('');
      setRefNotes('');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create referral', 'error');
    } finally {
      setCreatingRef(false);
    }
  };

  const handleUpdateReferralStatus = async (
    referral: GlobalBranchReferral,
    status: 'ACCEPTED' | 'COMPLETED' | 'CANCELLED',
  ) => {
    setUpdatingRefId(referral.referral_id);
    try {
      await globalApi.updateReferral(referral.referral_id, { status });
      notify(`Referral ${referral.referral_ref} updated to ${status}`, 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update referral status', 'error');
    } finally {
      setUpdatingRefId(null);
    }
  };

  const countries = network?.countries ?? [];
  const states = network?.states ?? [];
  const cities = network?.cities ?? [];
  const branches = network?.branches ?? [];
  const globalDepartments = network?.global_departments ?? [];
  const globalDoctors = network?.global_doctors ?? [];
  const branchDepartments = network?.branch_departments ?? [];
  const doctorBranches = network?.doctor_branches ?? [];
  const utilisation = network?.utilisation ?? [];

  const coverage = useMemo(
    () =>
      summarizeNetworkCoverage({
        countries,
        states,
        cities,
        branches,
        globalDepartments,
        globalDoctors,
      }),
    [countries, states, cities, branches, globalDepartments, globalDoctors],
  );

  const visibleStates = useMemo(
    () => filterStatesByCountry(states, countryFilter),
    [states, countryFilter],
  );

  const visibleCities = useMemo(
    () => filterCitiesByStateOrCountry(cities, { countryId: countryFilter, stateId: stateFilter }),
    [cities, countryFilter, stateFilter],
  );

  const filteredBranches = useMemo(
    () =>
      filterBranchesByHierarchy(branches, {
        countryId: countryFilter,
        stateId: stateFilter,
        cityId: cityFilter,
        tier: tierFilter,
        telehealthOnly,
        emergencyOnly,
        search,
      }),
    [branches, countryFilter, stateFilter, cityFilter, tierFilter, telehealthOnly, emergencyOnly, search],
  );

  const selectedBranchGlobalDepts = useMemo(
    () => getBranchDepartments(globalDepartments, selectedBranch?.branch_id),
    [globalDepartments, selectedBranch?.branch_id],
  );

  const selectedBranchGlobalDocs = useMemo(
    () => getBranchDoctors(globalDoctors, selectedBranch?.branch_id, selectedDeptId),
    [globalDoctors, selectedBranch?.branch_id, selectedDeptId],
  );

  const selectedBranchCoreDocs = useMemo(() => {
    if (!selectedBranch) return [];
    return doctorBranches.filter(
      (db) => Number(db.branch_id) === Number(selectedBranch.branch_id) && db.is_active !== 'N',
    );
  }, [doctorBranches, selectedBranch]);

  const selectedBranchCoreDepts = useMemo(() => {
    if (!selectedBranch) return [];
    return branchDepartments.filter(
      (bd) => Number(bd.branch_id) === Number(selectedBranch.branch_id) && bd.is_active !== 'N',
    );
  }, [branchDepartments, selectedBranch]);

  if (loading && !network) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-6">
      {/* Cinematic Global Hospital Network Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-teal-900/15 bg-teal-950 shadow-[0_14px_38px_-12px_rgba(15,23,42,0.22)]">
        <img
          src={GLOBAL_HERO_IMAGE}
          alt="CarePulse Global international hospital atrium"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-85"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-teal-950/95 via-teal-900/82 to-teal-950/45"
          aria-hidden="true"
        />
        <div className="relative z-10 flex flex-col justify-between gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-200">
              <Globe2 className="h-4 w-4 text-teal-300" aria-hidden="true" />
              <span>Global CarePulse Hospital Network</span>
            </div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
              World-class outpatient clinics across {coverage.activeCountries} countries &amp;{' '}
              {coverage.activeCities} cities.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-teal-50/90">
              {isPatient
                ? 'Explore CarePulse hospitals across India, UAE, Singapore, the UK, and the USA. View local specialists, compare local currency consultation fees, and set your preferred home branch.'
                : 'Inspect multi-country hospitals, regional branches, distinct branch departments, specialist rosters, live branch utilisation, and cross-branch patient transfers.'}
            </p>
            {isPatient && myProfile?.branch_name && (
              <div className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-xs">
                <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                <span>
                  Home Branch: <strong>{myProfile.branch_name}</strong> ({myProfile.preferred_currency || 'INR'})
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col items-start gap-4 lg:items-end shrink-0">
            <div className="grid grid-cols-3 gap-4 border-t border-white/15 pt-4 text-white lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0">
              <div>
                <p className="font-mono text-2xl font-bold tabular-nums">{coverage.activeBranches}</p>
                <p className="text-[11px] text-teal-200">Hospital Branches</p>
              </div>
              <div>
                <p className="font-mono text-2xl font-bold tabular-nums">{coverage.totalGlobalDoctors}</p>
                <p className="text-[11px] text-teal-200">Branch Specialists</p>
              </div>
              <div>
                <p className="font-mono text-2xl font-bold tabular-nums">{coverage.totalBeds}</p>
                <p className="text-[11px] text-teal-200">Clinical Beds</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(isSuperAdmin || user?.role === 'ADMIN') && (
                <button
                  type="button"
                  onClick={() => onNavigate('global-management')}
                  className="inline-flex items-center gap-2 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-teal-900 shadow-xs transition-colors hover:bg-teal-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isSuperAdmin ? 'Manage Countries & Branches' : 'Manage My Branch'}</span>
                </button>
              )}
              {isStaff && (
                <button
                  type="button"
                  onClick={() => {
                    if (branches.length >= 2) {
                      setRefSourceBranchId(String(branches[0].branch_id));
                      setRefTargetBranchId(String(branches[1].branch_id));
                    }
                    if (coreDepts[0] && !refDeptId) {
                      setRefDeptId(String(coreDepts[0].department_id));
                    }
                    setRefModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-xs transition-colors hover:bg-white/20 whitespace-nowrap"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New Referral</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadData()}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-xs font-medium text-white backdrop-blur-xs transition-colors hover:bg-white/20 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Staff Mode Switcher */}
      {isStaff && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setActiveTab('explorer')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'explorer'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              Hospital Directory ({branches.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('utilisation')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'utilisation'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              Branch Utilisation &amp; FX Revenue
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('referrals')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'referrals'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              Cross-Branch Referrals ({referrals.length})
            </button>
          </div>
          <p className="text-xs text-slate-500">
            {coverage.activeStates} states/regions · {coverage.totalSpecialties} branch specialties ·{' '}
            {coverage.emergencyBranches} 24x7 emergency hubs
          </p>
        </div>
      )}

      {activeTab === 'explorer' && (
        <>
          {/* Country Spotlight Strip */}
          <section aria-label="Countries in CarePulse Global Network" className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Select by Country</h3>
              {countryFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => {
                    setCountryFilter('ALL');
                    setStateFilter('ALL');
                    setCityFilter('ALL');
                  }}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Show all {countries.length} countries
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {countries.map((country) => {
                const visual = getCountryVisual(country.country_code);
                const countryBranchCount = branches.filter(
                  (b) => Number(b.country_id) === Number(country.country_id),
                ).length;
                const isSelected = countryFilter === String(country.country_id);
                return (
                  <button
                    key={country.country_id}
                    type="button"
                    onClick={() => {
                      if (isSelected) {
                        setCountryFilter('ALL');
                      } else {
                        setCountryFilter(String(country.country_id));
                      }
                      setStateFilter('ALL');
                      setCityFilter('ALL');
                    }}
                    className={`group overflow-hidden rounded-xl border bg-white text-left transition-all duration-200 hover:-translate-y-0.5 ${
                      isSelected
                        ? 'border-teal-700 ring-2 ring-teal-700/20 shadow-md'
                        : 'border-slate-200 hover:border-teal-400 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]'
                    }`}
                  >
                    <div className="relative h-28 w-full overflow-hidden bg-slate-100">
                      <img
                        src={visual.src}
                        alt={visual.alt}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div
                        className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent"
                        aria-hidden="true"
                      />
                      <div className="absolute bottom-2.5 left-3 right-3 flex items-end justify-between text-white">
                        <span className="text-sm font-bold leading-tight drop-shadow-xs">
                          {country.country_name}
                        </span>
                        <span className="rounded bg-slate-950/60 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-teal-200">
                          {country.country_code}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5 text-xs text-slate-600 tabular-nums">
                      <span>
                        {countryBranchCount} {countryBranchCount === 1 ? 'branch' : 'branches'}
                      </span>
                      <span className="font-mono font-semibold text-teal-800">
                        {country.currency_code} ({country.phone_dial_code})
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Cascading Geo Filters: Country -> State -> City -> Tier */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label htmlFor="geo-country-filter" className="block text-xs font-semibold text-slate-600">
                  Country
                </label>
                <select
                  id="geo-country-filter"
                  value={countryFilter}
                  onChange={(e) => {
                    setCountryFilter(e.target.value);
                    setStateFilter('ALL');
                    setCityFilter('ALL');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="ALL">All Countries ({countries.length})</option>
                  {countries.map((c) => (
                    <option key={c.country_id} value={String(c.country_id)}>
                      {c.country_name} ({c.currency_code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="geo-state-filter" className="block text-xs font-semibold text-slate-600">
                  State / Region
                </label>
                <select
                  id="geo-state-filter"
                  value={stateFilter}
                  onChange={(e) => {
                    setStateFilter(e.target.value);
                    setCityFilter('ALL');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="ALL">All States ({visibleStates.length})</option>
                  {visibleStates.map((s) => (
                    <option key={s.state_id} value={String(s.state_id)}>
                      {s.state_name} ({s.state_code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="geo-city-filter" className="block text-xs font-semibold text-slate-600">
                  City
                </label>
                <select
                  id="geo-city-filter"
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="ALL">All Cities ({visibleCities.length})</option>
                  {visibleCities.map((ct) => (
                    <option key={ct.city_id} value={String(ct.city_id)}>
                      {ct.city_name} ({ct.city_code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="geo-tier-filter" className="block text-xs font-semibold text-slate-600">
                  Facility Tier
                </label>
                <select
                  id="geo-tier-filter"
                  value={tierFilter}
                  onChange={(e) => setTierFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="ALL">All Tiers</option>
                  <option value="FLAGSHIP_HQ">Flagship HQ</option>
                  <option value="REGIONAL_HUB">Regional Hub</option>
                  <option value="CITY_CLINIC">City Clinic</option>
                </select>
              </div>

              <div>
                <label htmlFor="geo-branch-search" className="block text-xs font-semibold text-slate-600">
                  Search Hospital / Code
                </label>
                <div className="relative mt-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="geo-branch-search"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Bengaluru, Dubai, Harley..."
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={telehealthOnly}
                    onChange={(e) => setTelehealthOnly(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <span>Telehealth Enabled</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={emergencyOnly}
                    onChange={(e) => setEmergencyOnly(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <span>24x7 Emergency Care</span>
                </label>
              </div>
              <span className="text-xs font-medium text-slate-500 tabular-nums">
                Showing {filteredBranches.length} of {branches.length} branches
              </span>
            </div>
          </section>

          {/* Branch Directory Cards */}
          {filteredBranches.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
              <Hospital className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
              <h3 className="mt-3 text-base font-semibold text-slate-900">
                No branches match your selected filters
              </h3>
              <p className="mt-1 text-sm text-slate-500">
                Reset your country, state, city, or service filter to view all CarePulse Global hospitals.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCountryFilter('ALL');
                  setStateFilter('ALL');
                  setCityFilter('ALL');
                  setTierFilter('ALL');
                  setTelehealthOnly(false);
                  setEmergencyOnly(false);
                  setSearch('');
                }}
                className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filteredBranches.map((branch) => {
                const visual = getCountryVisual(branch.country_code);
                const depts = getBranchDepartments(globalDepartments, branch.branch_id);
                const docs = getBranchDoctors(globalDoctors, branch.branch_id);
                const isHome = Number(myProfile?.home_branch_id) === Number(branch.branch_id);
                const tierLabel =
                  BRANCH_TIER_LABELS[branch.branch_tier || 'CITY_CLINIC'] || 'City Clinic';

                return (
                  <article
                    key={branch.branch_id}
                    className={`group flex flex-col overflow-hidden rounded-xl border bg-white transition-all duration-200 hover:-translate-y-0.5 ${
                      isHome
                        ? 'border-teal-600 ring-1 ring-teal-600/20 shadow-[0_8px_24px_-8px_rgba(13,148,136,0.20)]'
                        : 'border-slate-200 hover:border-teal-400 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]'
                    }`}
                  >
                    <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-100">
                      <img
                        src={visual.src}
                        alt={`${branch.branch_name} — ${branch.city}, ${branch.country_name}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <div
                        className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent"
                        aria-hidden="true"
                      />
                      <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-2 text-white">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-teal-200">
                            {branch.city}
                            {branch.state_name ? ` · ${branch.state_name}` : ''} ·{' '}
                            {branch.country_name}
                          </p>
                          <h3 className="truncate text-base font-bold leading-snug text-white">
                            {branch.branch_name}
                          </h3>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-teal-100 tabular-nums">
                          {getLocalTimeInTimezone(branch.timezone_iana)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                          <span className="font-semibold text-teal-800">{tierLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">{branch.branch_code}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {branch.currency_code}
                          </span>
                          {isHome && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-emerald-700">Your Home Branch</span>
                            </>
                          )}
                        </div>

                        {branch.address_line && (
                          <p className="flex items-start gap-2 text-xs text-slate-600">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                            <span>
                              {branch.address_line}
                              {branch.postal_code ? `, ${branch.postal_code}` : ''}
                            </span>
                          </p>
                        )}

                        <div className="grid grid-cols-3 gap-2 border-y border-slate-100 py-2.5 text-center tabular-nums">
                          <div>
                            <p className="font-mono text-sm font-bold text-slate-900">
                              {depts.length || branchDepartments.filter((b) => b.branch_id === branch.branch_id).length}
                            </p>
                            <p className="text-[11px] text-slate-500">Specialties</p>
                          </div>
                          <div className="border-x border-slate-100">
                            <p className="font-mono text-sm font-bold text-slate-900">
                              {docs.length || doctorBranches.filter((d) => d.branch_id === branch.branch_id).length}
                            </p>
                            <p className="text-[11px] text-slate-500">Specialists</p>
                          </div>
                          <div>
                            <p className="font-mono text-sm font-bold text-slate-900">
                              {branch.bed_capacity ?? 40}
                            </p>
                            <p className="text-[11px] text-slate-500">Beds</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                          {branch.emergency_24x7 === 'Y' && (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-800">
                              <HeartPulse className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                              <span>24x7 Emergency</span>
                            </span>
                          )}
                          {branch.telehealth_enabled !== 'N' && (
                            <span className="inline-flex items-center gap-1 font-medium text-sky-800">
                              <Video className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
                              <span>Video Consults</span>
                            </span>
                          )}
                          {branch.phone && (
                            <span className="inline-flex items-center gap-1 text-slate-500 font-mono text-[11px]">
                              <Phone className="h-3 w-3" aria-hidden="true" />
                              <span>{branch.phone}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => void openBranchModal(branch)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
                        >
                          <span>Explore Branch &amp; Doctors</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isPatient && !isHome && (
                          <button
                            type="button"
                            disabled={settingHomeBranchId === branch.branch_id}
                            onClick={() => void handleSetHomeBranch(branch)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
                          >
                            {settingHomeBranchId === branch.branch_id ? 'Saving...' : 'Set Home'}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Branch Utilisation & Multi-Currency Revenue Tab (Staff) */}
      {isStaff && activeTab === 'utilisation' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Global Branch Utilisation &amp; Multi-Currency Revenue
              </h3>
              <p className="text-xs text-slate-500">
                Live slot capacity, appointment completions, and local/INR revenue from GBR_V_BRANCH_UTILISATION (legacy/voice unlinked rows default to HQ).
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Country / City</th>
                  <th className="px-4 py-3 text-right">Slots (Booked/Total)</th>
                  <th className="px-4 py-3 text-right">Appointments</th>
                  <th className="px-4 py-3 text-right">Local Revenue</th>
                  <th className="px-4 py-3 text-right">INR Equivalent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {utilisation.map((row) => (
                  <tr key={row.branch_id} className="hover:bg-teal-50/35">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{row.branch_name}</p>
                      <p className="font-mono text-xs text-slate-500">
                        {row.branch_code} · {row.timezone_iana}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {row.city}, {row.country_name}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-800">
                      {row.booked_slots} / {row.total_slots}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-800">
                      {row.total_appointments} ({row.confirmed_appointments} conf ·{' '}
                      {row.completed_appointments} done)
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-teal-800">
                      {formatGlobalCurrency(row.total_local_revenue, row.currency_code)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900">
                      {formatCurrencyInr(row.total_inr_revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Cross-Branch Referrals Tab (Staff) */}
      {isStaff && activeTab === 'referrals' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Cross-Branch Patient Referrals
              </h3>
              <p className="text-xs text-slate-500">
                Coordinate specialized care transfers across international and regional CarePulse branches.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (branches.length >= 2 && !refSourceBranchId) {
                  setRefSourceBranchId(String(branches[0].branch_id));
                  setRefTargetBranchId(String(branches[1].branch_id));
                }
                if (coreDepts[0] && !refDeptId) {
                  setRefDeptId(String(coreDepts[0].department_id));
                }
                setRefModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Create Referral</span>
            </button>
          </div>
          {referrals.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No cross-branch referrals recorded yet. Use Create Referral to transfer a patient between CarePulse facilities.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Ref</th>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Source → Target Branch</th>
                    <th className="px-4 py-3">Specialty / Doctor</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {referrals.map((r) => {
                    const st = String(r.status || 'REQUESTED').toUpperCase();
                    const isBusy = updatingRefId === r.referral_id;
                    return (
                      <tr key={r.referral_id} className="hover:bg-teal-50/35">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                          {r.referral_ref}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">{r.patient_name}</td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {r.source_branch_name || `Branch #${r.source_branch_id}`} →{' '}
                          <strong className="text-teal-800">
                            {r.target_branch_name || `Branch #${r.target_branch_id}`}
                          </strong>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {r.department_name || `Dept #${r.department_id}`}
                          {r.doctor_name ? ` · ${r.doctor_name}` : ''}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                          {r.priority}
                        </td>
                        <td className="px-4 py-3">
                          <StatusIndicator status={r.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {st === 'REQUESTED' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateReferralStatus(r, 'ACCEPTED')}
                                className="rounded-md border border-teal-200 bg-white px-2 py-1 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                              >
                                Accept
                              </button>
                            )}
                            {(st === 'REQUESTED' || st === 'ACCEPTED') && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateReferralStatus(r, 'COMPLETED')}
                                className="rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                              >
                                Complete
                              </button>
                            )}
                            {(st === 'REQUESTED' || st === 'ACCEPTED') && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateReferralStatus(r, 'CANCELLED')}
                                className="rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                Cancel
                              </button>
                            )}
                            {(st === 'COMPLETED' || st === 'CANCELLED') && (
                              <span className="text-xs text-slate-400">Closed</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Branch Detail, Distinct Departments, Distinct Doctors & Slot Booking Modal */}
      <Modal
        open={Boolean(selectedBranch)}
        onClose={() => setSelectedBranch(null)}
        title={selectedBranch ? selectedBranch.branch_name : 'Branch Details'}
        maxWidth="2xl"
      >
        {selectedBranch && (
          <div className="space-y-6">
            <div className="relative overflow-hidden rounded-xl border border-slate-200">
              <img
                src={getCountryVisual(selectedBranch.country_code).src}
                alt={selectedBranch.branch_name}
                referrerPolicy="no-referrer"
                className="h-44 w-full object-cover"
              />
              <div
                className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent"
                aria-hidden="true"
              />
              <div className="absolute inset-x-5 bottom-4 flex flex-col justify-between gap-2 text-white sm:flex-row sm:items-end">
                <div>
                  <p className="text-xs font-semibold text-teal-200">
                    {BRANCH_TIER_LABELS[selectedBranch.branch_tier || 'CITY_CLINIC']} ·{' '}
                    {selectedBranch.branch_code}
                  </p>
                  <h4 className="text-lg font-bold">{selectedBranch.branch_name}</h4>
                  <p className="text-xs text-slate-200">
                    {selectedBranch.address_line ? `${selectedBranch.address_line}, ` : ''}
                    {selectedBranch.city}
                    {selectedBranch.state_name ? `, ${selectedBranch.state_name}` : ''},{' '}
                    {selectedBranch.country_name}
                  </p>
                </div>
                <div className="text-xs sm:text-right font-mono">
                  <p className="text-teal-200">
                    Local Time: {getLocalTimeInTimezone(selectedBranch.timezone_iana)}
                  </p>
                  <p className="text-white">
                    Currency: {selectedBranch.currency_code} (1 {selectedBranch.currency_code} = Rs.{' '}
                    {selectedBranch.fx_rate_to_inr ?? 1})
                  </p>
                </div>
              </div>
            </div>

            {/* Branch Quick Info Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <BedDouble className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  <span>{selectedBranch.bed_capacity ?? 40} beds</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Clock className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  <span>{selectedBranch.timezone_iana}</span>
                </span>
                {selectedBranch.email && <span>{selectedBranch.email}</span>}
                <span className="font-mono text-slate-500">{branchApptsCount} branch appts</span>
              </div>
              {isPatient && (
                <button
                  type="button"
                  onClick={() => void handleSetHomeBranch(selectedBranch)}
                  disabled={settingHomeBranchId === selectedBranch.branch_id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-white px-3 py-1.5 font-semibold text-teal-800 hover:bg-teal-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Set as Home Branch</span>
                </button>
              )}
            </div>

            {/* Branch-Distinct Departments */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-sm font-semibold text-slate-900">
                  Branch Clinical Departments ({selectedBranchGlobalDepts.length || selectedBranchCoreDepts.length})
                </h5>
                {selectedDeptId !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSelectedDeptId('ALL')}
                    className="text-xs font-semibold text-teal-700 hover:underline"
                  >
                    Show all specialists
                  </button>
                )}
              </div>
              {selectedBranchGlobalDepts.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedDeptId('ALL')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selectedDeptId === 'ALL'
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    All Specialties
                  </button>
                  {selectedBranchGlobalDepts.map((dept) => {
                    const active = selectedDeptId === String(dept.global_dept_id);
                    return (
                      <button
                        key={dept.global_dept_id}
                        type="button"
                        onClick={() => setSelectedDeptId(String(dept.global_dept_id))}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {dept.department_name}
                        {dept.local_consultation_fee
                          ? ` · ${formatGlobalCurrency(dept.local_consultation_fee, selectedBranch.currency_code)}`
                          : ''}
                      </button>
                    );
                  })}
                </div>
              ) : selectedBranchCoreDepts.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-2 text-xs text-slate-700">
                  {selectedBranchCoreDepts.map((bd) => (
                    <span
                      key={bd.branch_dept_id}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-medium"
                    >
                      {bd.department_name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  No branch-specific departments assigned yet. Super Admin can add departments in Global Setup.
                </p>
              )}
            </div>

            {/* Branch Specialists Roster */}
            {(() => {
              const fallbackHqDocs =
                selectedBranchGlobalDocs.length === 0 && selectedBranch.is_headquarters === 'Y'
                  ? (selectedBranchCoreDocs.length > 0
                      ? selectedBranchCoreDocs.map((db) => {
                          const doc = coreDoctors.find((c) => c.doctor_id === db.doctor_id);
                          const dept = coreDepts.find((d) => d.department_id === db.department_id);
                          return {
                            id: `hq-link-${db.doc_branch_id}`,
                            fullName: db.doctor_name.startsWith('Dr.')
                              ? db.doctor_name
                              : `Dr. ${db.doctor_name}`,
                            departmentName: dept?.department_name || 'OPD Department',
                            specialization: doc?.specialization || 'Consultant Specialist',
                            fee: db.local_consultation_fee ?? doc?.consultation_fee ?? 500,
                            currency: db.currency_code || selectedBranch.currency_code,
                            tele: true,
                          };
                        })
                      : coreDoctors
                          .filter((d) => d.is_active !== 'N')
                          .map((doc) => ({
                            id: `hq-core-${doc.doctor_id}`,
                            fullName: `Dr. ${doc.first_name} ${doc.last_name}`,
                            departmentName:
                              coreDepts.find((d) => d.department_id === doc.department_id)
                                ?.department_name ||
                              doc.department_name ||
                              'OPD Department',
                            specialization: doc.specialization || 'Consultant Specialist',
                            fee: doc.consultation_fee ?? 500,
                            currency: selectedBranch.currency_code || 'INR',
                            tele: true,
                          })))
                  : [];

              const totalSpecialistCount =
                selectedBranchGlobalDocs.length > 0
                  ? selectedBranchGlobalDocs.length
                  : fallbackHqDocs.length;

              return (
                <div>
                  <h5 className="text-sm font-semibold text-slate-900">
                    Branch Specialists ({totalSpecialistCount})
                  </h5>
                  {totalSpecialistCount === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      No distinct global doctors matched for this filter at {selectedBranch.branch_name}.
                    </p>
                  ) : selectedBranchGlobalDocs.length > 0 ? (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {selectedBranchGlobalDocs.map((doc) => {
                        const fullName = `Dr. ${doc.first_name} ${doc.last_name}`;
                        const inrFee = convertLocalToInr(
                          doc.local_consultation_fee,
                          selectedBranch.fx_rate_to_inr ?? 1,
                        );
                        return (
                          <div
                            key={doc.global_doctor_id}
                            className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <PersonAvatar name={fullName} size="md" />
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-slate-900">
                                  {fullName}
                                </p>
                                <p className="truncate text-xs font-medium text-teal-800">
                                  {doc.department_name}
                                </p>
                                <p className="mt-0.5 truncate text-xs text-slate-500">
                                  {doc.specialization || 'Consultant Physician'} ·{' '}
                                  {doc.tele_consult_flag === 'Y' ? 'Video & In-Person' : 'In-Person'}
                                </p>
                              </div>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              <p className="font-mono text-sm font-bold text-slate-900">
                                {formatGlobalCurrency(
                                  doc.local_consultation_fee,
                                  doc.currency_code || selectedBranch.currency_code,
                                )}
                              </p>
                              {selectedBranch.currency_code !== 'INR' && (
                                <p className="font-mono text-[11px] text-slate-400">
                                  ~{formatCurrencyInr(inrFee)}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {fallbackHqDocs.slice(0, 8).map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <PersonAvatar name={doc.fullName} size="md" />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900">
                                {doc.fullName}
                              </p>
                              <p className="truncate text-xs font-medium text-teal-800">
                                {doc.departmentName}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-slate-500">
                                {doc.specialization} ·{' '}
                                {doc.tele ? 'Video & In-Person' : 'In-Person'}
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="font-mono text-sm font-bold text-slate-900">
                              {formatGlobalCurrency(doc.fee, doc.currency)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Live Confirmed Branch Slots (GBR_V_SLOTS + GBR_BOOK_APPOINTMENT) */}
            {(() => {
              const ownDoctorId = user?.global_doctor_id ?? user?.doctor_id;
              const doctorBelongsToBranch =
                user?.role === 'DOCTOR' &&
                (user.branch_id != null
                  ? Number(user.branch_id) === Number(selectedBranch.branch_id)
                  : selectedBranch.is_headquarters === 'Y' ||
                    selectedBranchCoreDocs.some(
                      (db) => Number(db.doctor_id) === Number(user.doctor_id),
                    ) ||
                    selectedBranchGlobalDocs.some(
                      (gd) =>
                        Number(gd.global_doctor_id) === Number(ownDoctorId),
                    ));

              const canOpenBranchSlot =
                isSuperAdmin ||
                canAdminMutateBranch({
                  actorRole: user?.role,
                  actorBranchId: user?.branch_id,
                  targetBranchId: selectedBranch.branch_id,
                }) ||
                doctorBelongsToBranch;

              const branchDocOptions: Array<{ doctor_id: number; label: string }> = [
                ...selectedBranchGlobalDocs.map((d) => ({
                  doctor_id: d.global_doctor_id,
                  label: `Dr. ${d.first_name} ${d.last_name} (${d.department_name || 'Specialist'})`,
                })),
                ...selectedBranchCoreDocs.map((d) => ({
                  doctor_id: d.doctor_id,
                  label: d.doctor_name.startsWith('Dr.') ? d.doctor_name : `Dr. ${d.doctor_name}`,
                })),
                ...(selectedBranch.is_headquarters === 'Y'
                  ? coreDoctors
                      .filter(
                        (cd) =>
                          cd.is_active !== 'N' &&
                          !selectedBranchCoreDocs.some((sb) => sb.doctor_id === cd.doctor_id),
                      )
                      .map((cd) => ({
                        doctor_id: cd.doctor_id,
                        label: `Dr. ${cd.first_name} ${cd.last_name}`,
                      }))
                  : []),
              ];

              const allBranchGlobalDocs = globalDoctors.filter(
                (d) => Number(d.branch_id) === Number(selectedBranch.branch_id) && d.is_active !== 'N',
              );

              const visibleConfirmedSlots = filterConfirmedActiveGlobalSlots(branchSlots, {
                selectedDeptId,
                branchTimezone: selectedBranch.timezone_iana,
                branchDoctors: allBranchGlobalDocs,
              });

              const showSlotsSection = canBookSlot
                ? visibleConfirmedSlots.length > 0
                : visibleConfirmedSlots.length > 0 || canOpenBranchSlot;

              if (!showSlotsSection) {
                return null;
              }

              return (
                <div className="border-t border-slate-200 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h5 className="text-sm font-semibold text-slate-900">
                        Confirmed Consultation Slots at {selectedBranch.city}
                      </h5>
                      <p className="text-xs text-slate-500">
                        {canBookSlot
                          ? `Only active slots explicitly confirmed by doctors at ${selectedBranch.branch_code} are shown for booking.`
                          : visibleConfirmedSlots.length > 0
                            ? `Doctor-confirmed active consultation schedule at ${selectedBranch.branch_code}.`
                            : `Open and confirm consultation slots at ${selectedBranch.branch_code}.`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canBookSlot && selectedBranch.is_headquarters === 'Y' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBranch(null);
                            onNavigate('book-appointment');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                        >
                          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Open Full HQ Calendar</span>
                        </button>
                      )}
                      {canOpenBranchSlot && (
                        <button
                          type="button"
                          onClick={() => {
                            if (user?.role === 'DOCTOR' && ownDoctorId) {
                              setSlotDoctorId(String(ownDoctorId));
                            } else if (!slotDoctorId && branchDocOptions[0]) {
                              setSlotDoctorId(String(branchDocOptions[0].doctor_id));
                            }
                            setSlotFormOpen((prev) => !prev);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Open Branch Slot</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {slotFormOpen && canOpenBranchSlot && (
                    <form
                      onSubmit={handleCreateBranchSlot}
                      className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-4 sm:grid-cols-5"
                    >
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Assigned Doctor
                        </label>
                        <select
                          value={
                            user?.role === 'DOCTOR' && ownDoctorId
                              ? String(ownDoctorId)
                              : slotDoctorId
                          }
                          disabled={user?.role === 'DOCTOR'}
                          onChange={(e) => setSlotDoctorId(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                        >
                          {branchDocOptions.length === 0 && user?.role === 'DOCTOR' && ownDoctorId ? (
                            <option value={String(ownDoctorId)}>{user.full_name}</option>
                          ) : branchDocOptions.length === 0 ? (
                            <option value="">No doctors assigned to branch</option>
                          ) : (
                            branchDocOptions.map((d) => (
                              <option key={d.doctor_id} value={String(d.doctor_id)}>
                                {d.label}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">Date</label>
                        <input
                          type="date"
                          value={slotDate}
                          onChange={(e) => setSlotDate(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">Start</label>
                          <input
                            type="time"
                            value={slotStart}
                            onChange={(e) => setSlotStart(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700">End</label>
                          <input
                            type="time"
                            value={slotEnd}
                            onChange={(e) => setSlotEnd(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex items-end gap-2">
                        <button
                          type="submit"
                          disabled={creatingSlot}
                          className="w-full rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                        >
                          {creatingSlot ? 'Saving...' : 'Create Slot'}
                        </button>
                      </div>
                    </form>
                  )}

                  {canBookSlot && visibleConfirmedSlots.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
                        <button
                          type="button"
                          onClick={() => setBookingMode('FACE_TO_FACE')}
                          className={`rounded-md px-3 py-1 font-medium ${
                            bookingMode === 'FACE_TO_FACE'
                              ? 'bg-white text-teal-800 shadow-2xs'
                              : 'text-slate-600'
                          }`}
                        >
                          In-Person Visit
                        </button>
                        <button
                          type="button"
                          onClick={() => setBookingMode('ONLINE')}
                          className={`rounded-md px-3 py-1 font-medium ${
                            bookingMode === 'ONLINE'
                              ? 'bg-white text-sky-800 shadow-2xs'
                              : 'text-slate-600'
                          }`}
                        >
                          Video Consult
                        </button>
                      </div>
                    </div>
                  )}

                  {slotsLoading ? (
                    <p className="mt-3 text-xs text-slate-500">Loading confirmed branch slots...</p>
                  ) : visibleConfirmedSlots.length > 0 ? (
                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {visibleConfirmedSlots.slice(0, 8).map((slot) => (
                        <div
                          key={slot.slot_id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {slot.doctor_name.startsWith('Dr.') ? slot.doctor_name : `Dr. ${slot.doctor_name}`} · {slot.department_name}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
                              {formatDisplayDate(slot.slot_date)} · {slot.start_time}–{slot.end_time}
                            </p>
                          </div>
                          {canBookSlot ? (
                            <button
                              type="button"
                              disabled={bookingBusySlotId === slot.slot_id}
                              onClick={() => void handleBookBranchSlot(slot)}
                              className="shrink-0 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                            >
                              {bookingBusySlotId === slot.slot_id ? 'Booking...' : 'Book Slot'}
                            </button>
                          ) : (
                            <span className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                              Confirmed
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* Cross-Branch Referral Modal (Staff) */}
      <Modal
        open={refModalOpen}
        onClose={() => setRefModalOpen(false)}
        title="Issue Cross-Branch Patient Referral"
        maxWidth="xl"
      >
        <form onSubmit={handleCreateReferral} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Patient</label>
            <select
              value={refPatientId}
              onChange={(e) => setRefPatientId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {patients.map((p) => (
                <option key={p.patient_id} value={String(p.patient_id)}>
                  {p.first_name} {p.last_name} ({p.phone_number})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Source Branch</label>
              <select
                value={refSourceBranchId}
                onChange={(e) => setRefSourceBranchId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {branches.map((b) => (
                  <option key={b.branch_id} value={String(b.branch_id)}>
                    {b.branch_name} ({b.country_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Target Branch</label>
              <select
                value={refTargetBranchId}
                onChange={(e) => setRefTargetBranchId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {branches.map((b) => (
                  <option key={b.branch_id} value={String(b.branch_id)}>
                    {b.branch_name} ({b.country_code})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Department</label>
              <select
                value={refDeptId}
                onChange={(e) => setRefDeptId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {coreDepts.map((d) => (
                  <option key={d.department_id} value={String(d.department_id)}>
                    {d.department_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Doctor (Optional)</label>
              <select
                value={refDoctorId}
                onChange={(e) => setRefDoctorId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Any Specialist</option>
                {coreDoctors.map((d) => (
                  <option key={d.doctor_id} value={String(d.doctor_id)}>
                    Dr. {d.first_name} {d.last_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Priority</label>
              <select
                value={refPriority}
                onChange={(e) =>
                  setRefPriority(e.target.value as 'ROUTINE' | 'URGENT' | 'EMERGENCY')
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ROUTINE">ROUTINE</option>
                <option value="URGENT">URGENT</option>
                <option value="EMERGENCY">EMERGENCY</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Clinical Reason</label>
            <textarea
              required
              rows={2}
              value={refReason}
              onChange={(e) => setRefReason(e.target.value)}
              placeholder="e.g., Specialized cardiac electrophysiology evaluation at London Harley Street"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Transfer Notes</label>
            <input
              type="text"
              value={refNotes}
              onChange={(e) => setRefNotes(e.target.value)}
              placeholder="Optional summary or telemetry notes"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRefModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingRef}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {creatingRef ? 'Submitting...' : 'Submit Referral'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
