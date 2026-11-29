import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  ClipboardCheck,
  Crown,
  Globe2,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import type {
  GlobalBranch,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
  GlobalCity,
  GlobalCountry,
  RoleName,
} from '../../types/opd';
import { ROLE_PORTAL_CARDS } from '../../utils/permissions';
import { apiClient } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { GLOBAL_HERO_IMAGE, getCountryVisual } from '../../utils/globalBranchMedia';
import heroMedicalTeamImg from '../../assets/images/hero_medical_team_1795880354682.jpg';
import roleAdminOpsImg from '../../assets/images/role_admin_ops_1795880354871.jpg';
import roleDoctorCareImg from '../../assets/images/role_doctor_care_1795880355932.jpg';
import roleReceptionDeskImg from '../../assets/images/role_reception_desk_1795880356122.jpg';
import rolePatientPortalImg from '../../assets/images/role_patient_portal_1795880357729.jpg';

interface RoleSelectorPageProps {
  onSelectRole: (role: RoleName) => void;
}

type StandardRole = Exclude<RoleName, 'SUPER_ADMIN'>;

const ROLE_ICON: Record<RoleName, typeof ShieldCheck> = {
  SUPER_ADMIN: Crown,
  ADMIN: ShieldCheck,
  DOCTOR: Stethoscope,
  RECEPTIONIST: ClipboardCheck,
  PATIENT: UserRound,
};

interface RoleThemeStyle {
  image: string;
  imageAlt: string;
  fallbackGradient: string;
  cardAccentBorder: string;
  iconBg: string;
  portalLabelColor: string;
  buttonClass: string;
}

const STANDARD_ROLE_THEMES: Record<StandardRole, RoleThemeStyle> = {
  PATIENT: {
    image: rolePatientPortalImg,
    imageAlt: 'Patient consulting comfortably with a CarePulse OPD doctor',
    fallbackGradient: 'from-teal-50 to-emerald-100 text-teal-700',
    cardAccentBorder:
      'border-teal-200/90 hover:border-teal-500 shadow-[0_6px_24px_-6px_rgba(13,148,136,0.10)] hover:shadow-[0_14px_30px_-8px_rgba(13,148,136,0.20)]',
    iconBg: 'bg-teal-50 text-teal-700 group-hover:bg-teal-700 group-hover:text-white',
    portalLabelColor: 'text-teal-700',
    buttonClass: 'bg-teal-700 text-white hover:bg-teal-800 focus-visible:ring-teal-700/30',
  },
  DOCTOR: {
    image: roleDoctorCareImg,
    imageAlt: 'Physician reviewing outpatient clinical records in consultation room',
    fallbackGradient: 'from-sky-50 to-cyan-100 text-sky-700',
    cardAccentBorder:
      'border-sky-200/90 hover:border-sky-500 shadow-[0_6px_24px_-6px_rgba(2,132,199,0.10)] hover:shadow-[0_14px_30px_-8px_rgba(2,132,199,0.20)]',
    iconBg: 'bg-sky-50 text-sky-700 group-hover:bg-sky-700 group-hover:text-white',
    portalLabelColor: 'text-sky-700',
    buttonClass: 'bg-sky-700 text-white hover:bg-sky-800 focus-visible:ring-sky-700/30',
  },
  RECEPTIONIST: {
    image: roleReceptionDeskImg,
    imageAlt: 'CarePulse OPD outpatient front desk and patient check-in counter',
    fallbackGradient: 'from-emerald-50 to-teal-100 text-emerald-700',
    cardAccentBorder:
      'border-emerald-200/90 hover:border-emerald-500 shadow-[0_6px_24px_-6px_rgba(5,150,105,0.10)] hover:shadow-[0_14px_30px_-8px_rgba(5,150,105,0.20)]',
    iconBg: 'bg-emerald-50 text-emerald-700 group-hover:bg-emerald-700 group-hover:text-white',
    portalLabelColor: 'text-emerald-700',
    buttonClass: 'bg-emerald-700 text-white hover:bg-emerald-800 focus-visible:ring-emerald-700/30',
  },
  ADMIN: {
    image: roleAdminOpsImg,
    imageAlt: 'Hospital administration and clinical operations suite',
    fallbackGradient: 'from-indigo-50 to-slate-100 text-indigo-700',
    cardAccentBorder:
      'border-indigo-200/90 hover:border-indigo-500 shadow-[0_6px_24px_-6px_rgba(79,70,229,0.10)] hover:shadow-[0_14px_30px_-8px_rgba(79,70,229,0.18)]',
    iconBg: 'bg-indigo-50 text-indigo-700 group-hover:bg-indigo-700 group-hover:text-white',
    portalLabelColor: 'text-indigo-700',
    buttonClass: 'bg-indigo-700 text-white hover:bg-indigo-800 focus-visible:ring-indigo-700/30',
  },
};

function MedicalCrossMark() {
  return (
    <div
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/15 text-white backdrop-blur-xs"
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current">
        <path d="M9.5 3.5A1.5 1.5 0 0 1 11 2h2a1.5 1.5 0 0 1 1.5 1.5V9.5h6A1.5 1.5 0 0 1 22 11v2a1.5 1.5 0 0 1-1.5 1.5h-6v6A1.5 1.5 0 0 1 13 22h-2a1.5 1.5 0 0 1-1.5-1.5v-6h-6A1.5 1.5 0 0 1 2 13v-2a1.5 1.5 0 0 1 1.5-1.5h6v-6Z" />
      </svg>
    </div>
  );
}

export function RoleSelectorPage({ onSelectRole }: RoleSelectorPageProps) {
  const [allowPatientReg, setAllowPatientReg] = useState(true);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [globalHeroFailed, setGlobalHeroFailed] = useState(false);
  const [failedRoleImages, setFailedRoleImages] = useState<Partial<Record<StandardRole, boolean>>>({});
  const [failedCountryImages, setFailedCountryImages] = useState<Record<string, boolean>>({});
  const [globalOverview, setGlobalOverview] = useState<{
    countries: GlobalCountry[];
    cities: GlobalCity[];
    branches: GlobalBranch[];
    global_departments: GlobalBranchDepartment[];
    global_doctors: GlobalBranchDoctor[];
  } | null>(null);

  useEffect(() => {
    apiClient
      .getSecurityPolicy()
      .then((res) => setAllowPatientReg(res.allow_patient_registration))
      .catch(() => null);
    globalApi
      .getPublicOverview()
      .then((res) =>
        setGlobalOverview({
          countries: res.countries || [],
          cities: res.cities || [],
          branches: res.branches || [],
          global_departments: res.global_departments || [],
          global_doctors: res.global_doctors || [],
        }),
      )
      .catch(() => null);
  }, []);

  const roleHint: Record<RoleName, string> = {
    SUPER_ADMIN: '1 immutable root governance account',
    ADMIN: 'Provisioned by Super Admin',
    DOCTOR: 'Provisioned by Administrator or Super Admin',
    RECEPTIONIST: 'Provisioned by Administrator or Super Admin',
    PATIENT: allowPatientReg
      ? 'Login · Register · Forgot Password'
      : 'Login · Forgot Password (Self-registration disabled)',
  };

  const superCard = ROLE_PORTAL_CARDS.find((c) => c.role === 'SUPER_ADMIN')!;
  const standardCards = ROLE_PORTAL_CARDS.filter(
    (c): c is (typeof ROLE_PORTAL_CARDS)[number] & { role: StandardRole } =>
      c.role !== 'SUPER_ADMIN',
  );

  return (
    <div className="flex flex-1 flex-col justify-between bg-slate-50 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
      <div className="mx-auto w-full max-w-6xl space-y-7">
        {/* Top Hero Banner */}
        <section
          aria-label="CarePulse OPD Hospital Welcome"
          className="relative overflow-hidden rounded-2xl border border-teal-900/15 bg-teal-950 shadow-[0_14px_38px_-12px_rgba(15,23,42,0.22)]"
        >
          {!heroImgFailed ? (
            <img
              src={heroMedicalTeamImg}
              alt="CarePulse OPD medical team welcoming patients in hospital atrium"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-90"
            />
          ) : (
            <div
              className="absolute inset-0 bg-gradient-to-br from-teal-900 via-teal-800 to-slate-900"
              aria-hidden="true"
            />
          )}

          {/* Dark Teal Contrast Scrim */}
          <div
            className="absolute inset-0 bg-gradient-to-r from-teal-950/92 via-teal-900/78 to-teal-950/35"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col justify-between gap-6 px-6 py-8 sm:px-9 sm:py-10 lg:min-h-[250px] lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <div className="flex items-center gap-3.5">
                <MedicalCrossMark />
                <div>
                  <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap">
                    CarePulse OPD
                  </span>
                  <p className="text-xs font-medium text-teal-100/90">
                    Outpatient Hospital Care &amp; Clinical Scheduling
                  </p>
                </div>
              </div>

              <h1 className="mt-5 text-[clamp(1.75rem,3vw,2.5rem)] font-bold leading-tight tracking-tight text-white [text-wrap:balance]">
                Seamless outpatient appointments and coordinated hospital care.
              </h1>
              <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-teal-50/90 sm:text-[15px]">
                Select your role below to book consultations, manage doctor slots, check in walk-in
                patients, or oversee clinic operations.
              </p>
            </div>

            <div className="shrink-0 border-t border-white/15 pt-4 text-xs font-medium tracking-wide text-teal-50/95 lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-200">
                Accredited Care Standards
              </p>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-medium text-white">
                <span>24/7 OPD</span>
                <span aria-hidden="true" className="text-teal-300">
                  ·
                </span>
                <span>NABL Accredited</span>
                <span aria-hidden="true" className="text-teal-300">
                  ·
                </span>
                <span>Instant Token</span>
              </p>
            </div>
          </div>
        </section>

        {/* 4 Primary Role Cards (Admin, Doctor, Receptionist, Patient) */}
        <section aria-label="Select a CarePulse OPD Portal">
          <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Choose your portal to sign in
            </h2>
            <p className="text-xs text-slate-500">
              Dedicated access for patients, physicians, front-desk reception, and hospital admins
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {standardCards.map((card) => {
              const Icon = ROLE_ICON[card.role];
              const theme = STANDARD_ROLE_THEMES[card.role];
              const imgFailed = Boolean(failedRoleImages[card.role]);

              return (
                <article
                  key={card.role}
                  className={`group flex flex-col overflow-hidden rounded-xl border bg-white p-4 transition-all duration-200 hover:-translate-y-0.5 sm:flex-row sm:items-stretch sm:gap-5 ${theme.cardAccentBorder}`}
                >
                  {/* Thematic Hospital Thumbnail */}
                  <div className="relative h-40 w-full shrink-0 overflow-hidden rounded-lg bg-slate-100 sm:h-auto sm:w-44">
                    {!imgFailed ? (
                      <img
                        src={theme.image}
                        alt={theme.imageAlt}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedRoleImages((prev) => ({ ...prev, [card.role]: true }))
                        }
                        className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div
                        className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${theme.fallbackGradient}`}
                        aria-hidden="true"
                      >
                        <Icon className="h-9 w-9 opacity-80" />
                      </div>
                    )}
                  </div>

                  {/* Role Details & Action */}
                  <div className="flex min-w-0 flex-1 flex-col justify-between pt-4 sm:py-0.5 sm:pt-0">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-200 ${theme.iconBg}`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-slate-900">{card.title}</h3>
                          <p className={`truncate text-xs font-medium ${theme.portalLabelColor}`}>
                            {card.portalTitle}
                          </p>
                        </div>
                      </div>

                      <p className="mt-3 text-sm leading-relaxed text-slate-600">
                        {card.description}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">{roleHint[card.role]}</p>
                    </div>

                    <div className="mt-4 pt-1">
                      <button
                        type="button"
                        aria-label={`Continue as ${card.title}`}
                        onClick={() => onSelectRole(card.role)}
                        className={`inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors duration-200 focus:outline-none focus-visible:ring-2 sm:w-auto ${theme.buttonClass}`}
                      >
                        <span>Continue</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Global CarePulse Multi-Country Hospital Network Showcase */}
        {globalOverview && globalOverview.countries.length > 0 && (
          <section
            aria-label="CarePulse Global Hospital Network"
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_6px_24px_-8px_rgba(15,23,42,0.08)]"
          >
            <div className="relative overflow-hidden border-b border-slate-200 bg-teal-950 px-6 py-6 text-white sm:px-8">
              {!globalHeroFailed ? (
                <img
                  src={GLOBAL_HERO_IMAGE}
                  alt="CarePulse International multi-country hospital campus network"
                  referrerPolicy="no-referrer"
                  onError={() => setGlobalHeroFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-35"
                />
              ) : null}
              <div
                className="absolute inset-0 bg-gradient-to-r from-teal-950/95 via-teal-900/85 to-slate-900/75"
                aria-hidden="true"
              />
              <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-200">
                    <Globe2 className="h-4 w-4 text-teal-300" aria-hidden="true" />
                    <span>CarePulse International Network</span>
                  </div>
                  <h2 className="mt-1.5 text-xl font-bold tracking-tight text-white sm:text-2xl">
                    Connected outpatient care across {globalOverview.countries.length} countries and{' '}
                    {globalOverview.branches.length} hospital branches
                  </h2>
                  <p className="mt-1.5 text-sm text-teal-50/90">
                    Book face-to-face or telehealth consultations in your preferred city and local
                    currency, with cross-border specialist referrals built in.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-5 shrink-0">
                  <div className="flex items-center gap-5 text-xs text-teal-100 tabular-nums">
                    <div>
                      <p className="font-mono text-2xl font-bold text-white">
                        {globalOverview.countries.length}
                      </p>
                      <p>Countries</p>
                    </div>
                    <div className="h-8 w-px bg-white/15" aria-hidden="true" />
                    <div>
                      <p className="font-mono text-2xl font-bold text-white">
                        {globalOverview.cities.length}
                      </p>
                      <p>Cities</p>
                    </div>
                    <div className="h-8 w-px bg-white/15" aria-hidden="true" />
                    <div>
                      <p className="font-mono text-2xl font-bold text-white">
                        {globalOverview.branches.length}
                      </p>
                      <p>Branches</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectRole('PATIENT')}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-white px-4 py-2 text-sm font-semibold text-teal-900 shadow-xs transition-colors hover:bg-teal-50"
                  >
                    <span>Explore &amp; Book</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5">
              {globalOverview.countries.slice(0, 5).map((country) => {
                const visual = getCountryVisual(country.country_code);
                const countryBranches = globalOverview.branches.filter(
                  (b) => b.country_id === country.country_id && b.is_active === 'Y',
                );
                const countryCities = globalOverview.cities.filter(
                  (c) => c.country_id === country.country_id,
                );
                const branchIds = new Set(countryBranches.map((b) => b.branch_id));
                const docCount = globalOverview.global_doctors.filter((d) =>
                  branchIds.has(d.branch_id),
                ).length;
                const imgFailed = Boolean(failedCountryImages[country.country_code]);

                return (
                  <button
                    key={country.country_id}
                    type="button"
                    onClick={() => onSelectRole('PATIENT')}
                    className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50/40 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-teal-400 hover:bg-white hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/30"
                  >
                    <div className="relative h-28 w-full overflow-hidden bg-slate-100">
                      {!imgFailed ? (
                        <img
                          src={visual.src}
                          alt={visual.alt}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedCountryImages((prev) => ({
                              ...prev,
                              [country.country_code]: true,
                            }))
                          }
                          className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                      ) : (
                        <div
                          className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${visual.gradient} text-white`}
                          aria-hidden="true"
                        >
                          <Building2 className="h-7 w-7 opacity-80" />
                        </div>
                      )}
                      <div
                        className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-slate-950/75 to-transparent"
                        aria-hidden="true"
                      />
                      <span className="absolute bottom-2 left-2.5 font-mono text-[11px] font-semibold tracking-wider text-white">
                        {country.country_code} · {country.currency_code}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-3.5">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 group-hover:text-teal-800">
                          {country.country_name}
                        </h3>
                        <p className="mt-1 text-xs text-slate-500 tabular-nums">
                          {countryBranches.length}{' '}
                          {countryBranches.length === 1 ? 'branch' : 'branches'} ·{' '}
                          {countryCities.length} {countryCities.length === 1 ? 'city' : 'cities'}
                        </p>
                      </div>
                      <p className="mt-2.5 text-[11px] font-medium text-teal-700 tabular-nums">
                        {docCount > 0 ? `${docCount} branch specialists` : 'CarePulse OPD center'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Compact Subtle System Governance Login Footer Bar */}
      <footer className="mx-auto mt-8 w-full max-w-6xl border-t border-slate-200/80 pt-4">
        <div className="flex flex-col items-start justify-between gap-2 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>CarePulse OPD · Role-based Outpatient Management Portal</p>
          <button
            type="button"
            aria-label={`System Governance Login (${superCard.title})`}
            onClick={() => onSelectRole(superCard.role)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/30"
          >
            <Crown className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>System Governance Login</span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </footer>
    </div>
  );
}
