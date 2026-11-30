import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Download, Globe2, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import type {
  Appointment,
  Department,
  Doctor,
  DoctorShiftConfig,
  GlobalBranch,
  GlobalBranchDepartment,
  Slot,
  SlotTemplate,
} from '../../types/opd';
import { apiClient } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { hasModulePermission } from '../../utils/permissions';
import { canAdminMutateBranch } from '../../utils/rbac';
import { formatGlobalCurrency, getBranchDepartments, resolveHeadquartersBranch } from '../../utils/globalBranch';
import { buildCsvString, downloadCsvFile } from '../../utils/csv';
import { enrichAppointments, enrichSlots, formatDisplayDate } from '../../utils/rules';
import { formatShiftSummary, isSlotEndExpired } from '../../utils/calendar';
import { DataTable, type DataColumn } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import { ConfirmDialog } from '../../components/layout/ConfirmDialog';
import { StatusIndicator } from '../../components/layout/StatusIndicator';
import { PersonAvatar } from '../../components/common/PersonAvatar';
import { DoctorRatingBadge } from '../../components/feedback/DoctorRatingBadge';
import { feedbackApi, type DoctorRating } from '../../services/feedbackApi';

interface DoctorDirectoryRow extends Doctor {
  branch_id: number;
  branch_name: string;
  country_name: string;
  currency_code: string;
  source_scope: 'HQ' | 'GLOBAL';
}

export function DoctorsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const canCreate = hasModulePermission(user, 'DOCTORS', 'CREATE');
  const canEdit = hasModulePermission(user, 'DOCTORS', 'UPDATE');
  const canDelete = hasModulePermission(user, 'DOCTORS', 'DELETE');
  const canExport = hasModulePermission(user, 'DOCTORS', 'EXPORT');
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const [doctors, setDoctors] = useState<DoctorDirectoryRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [allDepartments, setAllDepartments] = useState<Department[]>([]);
  const [branches, setBranches] = useState<GlobalBranch[]>([]);
  const [globalDepartments, setGlobalDepartments] = useState<GlobalBranchDepartment[]>([]);
  const [hqBranchId, setHqBranchId] = useState<number>(2);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [shifts, setShifts] = useState<DoctorShiftConfig[]>([]);
  const [inspectDoctor, setInspectDoctor] = useState<DoctorDirectoryRow | null>(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const didInitBranchFilter = useRef(false);
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [ratings, setRatings] = useState<Record<number, DoctorRating>>({});

  useEffect(() => {
    feedbackApi
      .doctorRatings()
      .then((items) => setRatings(Object.fromEntries(items.map((r) => [r.doctor_id, r]))))
      .catch(() => setRatings({}));
  }, []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DoctorDirectoryRow | null>(null);
  const [targetBranchId, setTargetBranchId] = useState<string>('2');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [consultationFee, setConsultationFee] = useState('');
  const [teleConsult, setTeleConsult] = useState<'Y' | 'N'>('N');
  const [employmentType, setEmploymentType] = useState<'FULL_TIME' | 'PART_TIME'>('FULL_TIME');
  const [loginEmail, setLoginEmail] = useState('');
  const [initialPassword, setInitialPassword] = useState('Doctor@123');
  const [saving, setSaving] = useState(false);

  const [deactivateTarget, setDeactivateTarget] = useState<DoctorDirectoryRow | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [docs, activeDepts, rawSlots, rawTemplates, rawAppts, shiftsRes, net] =
        await Promise.all([
          apiClient.getDoctors(),
          apiClient.getDepartments(),
          apiClient.getSlots().catch(() => [] as Slot[]),
          apiClient.getSlotTemplates().catch(() => [] as SlotTemplate[]),
          apiClient.getAppointments().catch(() => [] as Appointment[]),
          apiClient.getDoctorShifts().catch(() => ({ shifts: [] as DoctorShiftConfig[] })),
          globalApi.getNetwork().catch(() => null),
        ]);

      const resolvedDepts = await apiClient.resolveDepartmentsForIds(
        docs.map((d) => d.department_id),
        activeDepts,
      );

      const branchList = net?.branches || [];
      const hq = resolveHeadquartersBranch(branchList);
      const resolvedHqId = hq?.branch_id ?? 2;
      const branchMap = new Map(branchList.map((b) => [Number(b.branch_id), b]));

      const unifiedDocs: DoctorDirectoryRow[] = docs.map((d) => ({
        ...d,
        branch_id: resolvedHqId,
        branch_name: hq?.branch_name || 'CarePulse Bengaluru Headquarters',
        country_name: hq?.country_name || 'India',
        currency_code: hq?.currency_code || 'INR',
        source_scope: 'HQ',
      }));

      const seenIds = new Set(unifiedDocs.map((d) => d.doctor_id));
      for (const gd of net?.global_doctors || []) {
        if (gd.is_active === 'N' || seenIds.has(gd.global_doctor_id)) continue;
        seenIds.add(gd.global_doctor_id);
        const br = branchMap.get(Number(gd.branch_id));
        unifiedDocs.push({
          doctor_id: gd.global_doctor_id,
          department_id: gd.global_dept_id,
          department_name: gd.department_name,
          first_name: gd.first_name,
          last_name: gd.last_name,
          specialization: gd.specialization || '',
          consultation_fee: Number(gd.local_consultation_fee || 0),
          tele_consult_flag: gd.tele_consult_flag || 'N',
          employment_type: (gd.employment_type as 'FULL_TIME' | 'PART_TIME') || 'FULL_TIME',
          is_active: gd.is_active || 'Y',
          branch_id: Number(gd.branch_id),
          branch_name: gd.branch_name || br?.branch_name || `Branch #${gd.branch_id}`,
          country_name: br?.country_name || 'Global',
          currency_code: gd.currency_code || br?.currency_code || 'INR',
          source_scope: 'GLOBAL',
        });
      }

      const mergedAllDepts: Department[] = [...resolvedDepts];
      const seenDeptIds = new Set(mergedAllDepts.map((d) => d.department_id));
      for (const gd of net?.global_departments || []) {
        if (seenDeptIds.has(gd.global_dept_id)) continue;
        seenDeptIds.add(gd.global_dept_id);
        mergedAllDepts.push({
          department_id: gd.global_dept_id,
          department_name: gd.department_name,
          description: gd.description,
          is_active: gd.is_active || 'Y',
        });
      }

      const joinedSlots = enrichSlots(rawSlots, rawTemplates, unifiedDocs, mergedAllDepts);
      const joinedAppts = enrichAppointments(rawAppts, joinedSlots, unifiedDocs);

      setDoctors(unifiedDocs);
      setDepartments(activeDepts);
      setAllDepartments(mergedAllDepts);
      setBranches(branchList);
      setGlobalDepartments(net?.global_departments || []);
      setHqBranchId(resolvedHqId);
      setSlots(joinedSlots);
      setAppointments(joinedAppts);
      setShifts(shiftsRes.shifts || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load doctors', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!didInitBranchFilter.current && user?.role === 'ADMIN' && user?.branch_id) {
      didInitBranchFilter.current = true;
      setBranchFilter(String(user.branch_id));
    }
  }, [user?.role, user?.branch_id]);

  const deptMap = useMemo(
    () =>
      new Map(
        allDepartments.map((d) => [
          d.department_id,
          d.is_active === 'N' ? `${d.department_name} (Inactive)` : d.department_name,
        ]),
      ),
    [allDepartments],
  );

  const modalBranchIdNum = Number(targetBranchId || hqBranchId);
  const modalIsHqBranch = modalBranchIdNum === hqBranchId;
  const modalBranchObj = useMemo(
    () => branches.find((b) => Number(b.branch_id) === modalBranchIdNum) || null,
    [branches, modalBranchIdNum],
  );

  const modalDeptOptions = useMemo(() => {
    if (modalIsHqBranch && (!editing || editing.source_scope === 'HQ')) {
      return departments.map((d) => ({
        id: d.department_id,
        name: d.department_name,
      }));
    }
    return getBranchDepartments(globalDepartments, modalBranchIdNum).map((d) => ({
      id: d.global_dept_id,
      name: `${d.department_name} (${d.department_code})`,
    }));
  }, [modalIsHqBranch, editing, departments, globalDepartments, modalBranchIdNum]);

  const openCreate = () => {
    const defaultBranchId =
      user?.role === 'ADMIN' && user?.branch_id ? Number(user.branch_id) : hqBranchId;
    setEditing(null);
    setTargetBranchId(String(defaultBranchId));
    if (defaultBranchId === hqBranchId) {
      setDepartmentId(departments[0] ? String(departments[0].department_id) : '');
    } else {
      const bDepts = getBranchDepartments(globalDepartments, defaultBranchId);
      setDepartmentId(bDepts[0] ? String(bDepts[0].global_dept_id) : '');
    }
    setFirstName('');
    setLastName('');
    setSpecialization('');
    setConsultationFee('500');
    setTeleConsult('N');
    setEmploymentType('FULL_TIME');
    setLoginEmail('');
    setInitialPassword('Doctor@123');
    setModalOpen(true);
  };

  const openEdit = (doc: DoctorDirectoryRow) => {
    setEditing(doc);
    setTargetBranchId(String(doc.branch_id));
    setDepartmentId(String(doc.department_id));
    setFirstName(doc.first_name);
    setLastName(doc.last_name);
    setSpecialization(doc.specialization || '');
    setConsultationFee(String(doc.consultation_fee));
    setTeleConsult(doc.tele_consult_flag);
    setEmploymentType(doc.employment_type || 'FULL_TIME');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!departmentId || !firstName.trim() || !lastName.trim() || !consultationFee) {
      notify('Department, first name, last name, and consultation fee are required', 'error');
      return;
    }
    const fee = Number(consultationFee);
    if (Number.isNaN(fee) || fee < 0) {
      notify('Consultation fee must be a valid non-negative number', 'error');
      return;
    }
    if (
      !canAdminMutateBranch({
        actorRole: user?.role,
        actorBranchId: user?.branch_id,
        targetBranchId: modalBranchIdNum,
      })
    ) {
      notify('You can only add or update doctors in your assigned CarePulse branch.', 'error');
      return;
    }

    setSaving(true);
    try {
      const isGlobalWrite = editing ? editing.source_scope === 'GLOBAL' : !modalIsHqBranch;
      if (isGlobalWrite) {
        if (editing) {
          await globalApi.updateGlobalDoctor(editing.doctor_id, {
            branch_id: modalBranchIdNum,
            global_dept_id: Number(departmentId),
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            specialization: specialization.trim() || undefined,
            local_consultation_fee: fee,
            currency_code: modalBranchObj?.currency_code,
            tele_consult_flag: teleConsult,
            employment_type: employmentType,
          });
          notify('Branch doctor profile updated', 'success');
        } else {
          const created = await globalApi.createGlobalDoctor({
            branch_id: modalBranchIdNum,
            global_dept_id: Number(departmentId),
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            specialization: specialization.trim() || undefined,
            local_consultation_fee: fee,
            currency_code: modalBranchObj?.currency_code,
            tele_consult_flag: teleConsult,
            employment_type: employmentType,
            ...(loginEmail.trim() ? { login_email: loginEmail.trim().toLowerCase() } : {}),
            ...(initialPassword.trim() ? { initial_password: initialPassword.trim() } : {}),
          });
          notify(
            created.login_email
              ? `Branch doctor registered! Portal login: ${created.login_email}`
              : 'Branch doctor added successfully',
            'success',
          );
        }
      } else {
        const payload = {
          department_id: Number(departmentId),
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          specialization: specialization.trim() || undefined,
          consultation_fee: fee,
          tele_consult_flag: teleConsult,
          employment_type: employmentType,
        };
        if (editing) {
          await apiClient.updateDoctor(editing.doctor_id, payload);
          notify('Doctor profile updated', 'success');
        } else {
          const created = await apiClient.createDoctor({
            ...payload,
            ...(loginEmail.trim() ? { login_email: loginEmail.trim().toLowerCase() } : {}),
            ...(initialPassword.trim() ? { initial_password: initialPassword.trim() } : {}),
          });
          notify(
            created.login_email
              ? `Doctor registered! Portal login email: ${created.login_email}`
              : 'Doctor added successfully',
            'success',
          );
        }
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save doctor', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    if (
      !canAdminMutateBranch({
        actorRole: user?.role,
        actorBranchId: user?.branch_id,
        targetBranchId: deactivateTarget.branch_id,
      })
    ) {
      notify('You can only deactivate doctors within your own assigned branch.', 'error');
      return;
    }
    setDeactivating(true);
    try {
      if (deactivateTarget.source_scope === 'GLOBAL') {
        await globalApi.deactivateGlobalDoctor(
          deactivateTarget.doctor_id,
          deactivateTarget.branch_id,
        );
      } else {
        await apiClient.deactivateDoctor(deactivateTarget.doctor_id);
      }
      notify(
        `Dr. ${deactivateTarget.first_name} ${deactivateTarget.last_name} deactivated`,
        'success',
      );
      setDeactivateTarget(null);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to deactivate doctor', 'error');
    } finally {
      setDeactivating(false);
    }
  };

  const availableCountries = useMemo(
    () => Array.from(new Set(doctors.map((d) => d.country_name).filter(Boolean))).sort(),
    [doctors],
  );

  const availableBranchesForFilter = useMemo(() => {
    const map = new Map<number, { branch_id: number; branch_name: string; country_name: string }>();
    for (const d of doctors) {
      if (countryFilter !== 'ALL' && d.country_name !== countryFilter) continue;
      if (!map.has(d.branch_id)) {
        map.set(d.branch_id, {
          branch_id: d.branch_id,
          branch_name: d.branch_name,
          country_name: d.country_name,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.branch_name.localeCompare(b.branch_name));
  }, [doctors, countryFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return doctors.filter((doc) => {
      if (countryFilter !== 'ALL' && doc.country_name !== countryFilter) return false;
      if (branchFilter !== 'ALL' && String(doc.branch_id) !== branchFilter) return false;
      if (deptFilter !== 'ALL' && String(doc.department_id) !== deptFilter) return false;
      if (!q) return true;
      const fullName = `${doc.first_name} ${doc.last_name}`.toLowerCase();
      const deptName = (doc.department_name || deptMap.get(doc.department_id) || '').toLowerCase();
      return (
        fullName.includes(q) ||
        (doc.specialization || '').toLowerCase().includes(q) ||
        deptName.includes(q) ||
        doc.branch_name.toLowerCase().includes(q) ||
        doc.country_name.toLowerCase().includes(q)
      );
    });
  }, [doctors, countryFilter, branchFilter, deptFilter, search, deptMap]);

  const shiftByDoctorId = useMemo(
    () => new Map(shifts.map((s) => [s.doctor_id, s])),
    [shifts],
  );

  const apptBySlotId = useMemo(() => {
    const map = new Map<number, Appointment>();
    for (const a of appointments) {
      if (a.status !== 'CANCELLED') map.set(a.slot_id, a);
    }
    return map;
  }, [appointments]);

  const inspectDoctorSlots = useMemo(
    () =>
      inspectDoctor
        ? slots.filter((s) => {
            if (s.doctor_id !== inspectDoctor.doctor_id || s.status === 'CANCELLED') return false;
            if (
              user?.role === 'PATIENT' &&
              (s.status !== 'AVAILABLE' ||
                s.booked_patients >= s.max_patients_per_slot ||
                s.confirmed_by_doctor !== 'Y')
            ) {
              return false;
            }
            return !isSlotEndExpired(s.slot_date, s.start_time, s.end_time);
          })
        : [],
    [inspectDoctor, slots, user?.role],
  );

  const columns: DataColumn<DoctorDirectoryRow>[] = [
    {
      key: 'name',
      header: 'Doctor',
      render: (row) => {
        const docName = `Dr. ${row.first_name} ${row.last_name}`;
        return (
          <button
            type="button"
            onClick={() => setInspectDoctor(row)}
            className="flex items-center gap-2.5 text-left group"
          >
            <PersonAvatar name={docName} size="xs" />
            <div>
              <p className="font-medium text-slate-900 group-hover:text-teal-700 group-hover:underline">
                {docName}
              </p>
              <p className="text-xs text-slate-500">{row.specialization || 'General OPD'}</p>
            </div>
          </button>
        );
      },
    },
    {
      key: 'branch',
      header: 'Branch / Country',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-slate-800">{row.branch_name}</p>
          <p className="text-[11px] text-slate-500">
            {row.country_name}
            {row.source_scope === 'HQ' ? ' · Core HQ' : ' · Global Branch'}
          </p>
        </div>
      ),
    },
    {
      key: 'dept',
      header: 'Department',
      render: (row) => (
        <span className="text-slate-700">
          {row.department_name || deptMap.get(row.department_id) || `Dept #${row.department_id}`}
        </span>
      ),
    },
    {
      key: 'fee',
      header: 'Fee',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-slate-900 tabular-nums">
          {formatGlobalCurrency(row.consultation_fee, row.currency_code)}
        </span>
      ),
    },
    {
      key: 'rating',
      header: 'Rating',
      render: (row) => <DoctorRatingBadge rating={ratings[row.doctor_id]} />,
    },
    {
      key: 'tele',
      header: 'Tele-Consult',
      render: (row) => (
        <span className="text-xs text-slate-600">
          {row.tele_consult_flag === 'Y' ? 'Supported' : 'In-person only'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row: DoctorDirectoryRow) => {
        const canMutateRow = canAdminMutateBranch({
          actorRole: user?.role,
          actorBranchId: user?.branch_id,
          targetBranchId: row.branch_id,
        });
        return (
          <div className="inline-flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setInspectDoctor(row)}
              className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-white px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-50"
            >
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Slots</span>
            </button>
            {canEdit && canMutateRow && (
              <button
                type="button"
                onClick={() => openEdit(row)}
                aria-label={`Edit Dr. ${row.first_name} ${row.last_name}`}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
            {canDelete && canMutateRow && (
              <button
                type="button"
                onClick={() => setDeactivateTarget(row)}
                aria-label={`Deactivate Dr. ${row.first_name} ${row.last_name}`}
                className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Deactivate</span>
              </button>
            )}
            {(canEdit || canDelete) && !canMutateRow && (
              <span
                title="View only: Branch Admins can only modify doctors in their own branch"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-500"
              >
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>View Only</span>
              </span>
            )}
          </div>
        );
      },
    },
  ];

  const actorBranchName = useMemo(() => {
    if (!user?.branch_id) return null;
    return branches.find((b) => Number(b.branch_id) === Number(user.branch_id))?.branch_name || user.branch_name || null;
  }, [branches, user?.branch_id, user?.branch_name]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Global Medical Staff &amp; Doctors</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            All {doctors.length} CarePulse physicians across Headquarters and international hospital branches ({availableCountries.length} countries).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canExport && (
            <button
              type="button"
              onClick={() => {
                const csv = buildCsvString(
                  ['Doctor ID', 'Name', 'Country', 'Branch', 'Department', 'Specialization', 'Fee', 'Currency', 'Employment', 'Tele-Consult'],
                  filtered.map((d) => [
                    d.doctor_id,
                    `Dr. ${d.first_name} ${d.last_name}`,
                    d.country_name,
                    d.branch_name,
                    d.department_name || deptMap.get(d.department_id) || d.department_id,
                    d.specialization || '',
                    d.consultation_fee,
                    d.currency_code,
                    d.employment_type || 'FULL_TIME',
                    d.tele_consult_flag,
                  ]),
                );
                downloadCsvFile('carepulse-global-doctors.csv', csv);
                notify('Global doctors roster exported as CSV', 'success');
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Register Doctor</span>
            </button>
          )}
        </div>
      </div>

      {user?.role === 'ADMIN' && actorBranchName && (
        <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs text-teal-950">
          <Globe2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
          <span>
            Viewing all doctors across every CarePulse branch worldwide. Creating, editing, or deactivating is scoped to your branch: <strong>{actorBranchName}</strong>.
          </span>
        </div>
      )}

      <DataTable
        rows={filtered}
        columns={columns}
        getRowKey={(row) => `${row.source_scope}-${row.doctor_id}`}
        loading={loading}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search doctor name, branch, country, or specialization..."
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by country"
              value={countryFilter}
              onChange={(e) => {
                setCountryFilter(e.target.value);
                setBranchFilter('ALL');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="ALL">All Countries ({availableCountries.length})</option>
              {availableCountries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="ALL">All Branches ({availableBranchesForFilter.length})</option>
              {availableBranchesForFilter.map((b) => (
                <option key={b.branch_id} value={String(b.branch_id)}>
                  {b.branch_name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="ALL">All Departments</option>
              {allDepartments.map((d) => (
                <option key={d.department_id} value={String(d.department_id)}>
                  {d.department_name}
                </option>
              ))}
            </select>
          </div>
        }
        emptyTitle="No matching doctors"
        emptyDescription="Adjust filters or register a doctor to your branch."
      />

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Doctor Profile' : 'Register Doctor'}
        subtitle={
          modalIsHqBranch && (!editing || editing.source_scope === 'HQ')
            ? 'Updates GIRISH_DOCTORS at CarePulse HQ.'
            : `Updates GBR_GLOBAL_DOCTORS at ${modalBranchObj?.branch_name || 'selected branch'}.`
        }
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="doc-branch" className="block text-sm font-medium text-slate-700">
              Hospital Branch *
            </label>
            <select
              id="doc-branch"
              value={targetBranchId}
              disabled={!isSuperAdmin || Boolean(editing)}
              onChange={(e) => {
                const nextBid = Number(e.target.value);
                setTargetBranchId(e.target.value);
                if (nextBid === hqBranchId) {
                  setDepartmentId(departments[0] ? String(departments[0].department_id) : '');
                } else {
                  const bDepts = getBranchDepartments(globalDepartments, nextBid);
                  setDepartmentId(bDepts[0] ? String(bDepts[0].global_dept_id) : '');
                }
              }}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none disabled:bg-slate-100"
            >
              {branches.length === 0 ? (
                <option value={String(hqBranchId)}>CarePulse Bengaluru Headquarters</option>
              ) : (
                branches
                  .filter((b) => isSuperAdmin || !user?.branch_id || Number(b.branch_id) === Number(user.branch_id))
                  .map((b) => (
                    <option key={b.branch_id} value={String(b.branch_id)}>
                      {b.branch_name} ({b.country_name} · {b.currency_code})
                    </option>
                  ))
              )}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="doc-first" className="block text-sm font-medium text-slate-700">
                First name *
              </label>
              <input
                id="doc-first"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="doc-last" className="block text-sm font-medium text-slate-700">
                Last name *
              </label>
              <input
                id="doc-last"
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="doc-dept" className="block text-sm font-medium text-slate-700">
                Department *
              </label>
              <select
                id="doc-dept"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              >
                {modalDeptOptions.length === 0 ? (
                  <option value="">Add a department to this branch first</option>
                ) : (
                  modalDeptOptions.map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.name}
                    </option>
                  ))
                )}
                {editing &&
                  !modalDeptOptions.some((d) => d.id === editing.department_id) && (
                    <option value={String(editing.department_id)}>
                      {editing.department_name || deptMap.get(editing.department_id) || `Dept #${editing.department_id}`}
                    </option>
                  )}
              </select>
            </div>
            <div>
              <label htmlFor="doc-fee" className="block text-sm font-medium text-slate-700">
                Consultation fee ({modalBranchObj?.currency_code || 'INR'}) *
              </label>
              <input
                id="doc-fee"
                type="number"
                min="0"
                step="0.01"
                value={consultationFee}
                onChange={(e) => setConsultationFee(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="doc-spec" className="block text-sm font-medium text-slate-700">
              Specialization
            </label>
            <input
              id="doc-spec"
              type="text"
              value={specialization}
              onChange={(e) => setSpecialization(e.target.value)}
              placeholder="e.g., Interventional Cardiology"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="doc-emp" className="block text-sm font-medium text-slate-700">
                Employment type
              </label>
              <select
                id="doc-emp"
                value={employmentType}
                onChange={(e) => setEmploymentType(e.target.value as 'FULL_TIME' | 'PART_TIME')}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              >
                <option value="FULL_TIME">Full Time</option>
                <option value="PART_TIME">Part Time</option>
              </select>
            </div>
            <div>
              <label htmlFor="doc-tele" className="block text-sm font-medium text-slate-700">
                Tele-consultation
              </label>
              <select
                id="doc-tele"
                value={teleConsult}
                onChange={(e) => setTeleConsult(e.target.value as 'Y' | 'N')}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
              >
                <option value="N">In-person only (N)</option>
                <option value="Y">Tele-consult enabled (Y)</option>
              </select>
            </div>
          </div>

          {!editing && (
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="doc-login-email" className="block text-xs font-medium text-slate-700">
                  Portal Login Email (auto-generated if blank)
                </label>
                <input
                  id="doc-login-email"
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder={
                    firstName && lastName
                      ? `${firstName}.${lastName}`.toLowerCase().replace(/[^a-z0-9]+/g, '.') +
                        '@hospital.com'
                      : 'doctor@hospital.com'
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="doc-init-pass" className="block text-xs font-medium text-slate-700">
                  Initial Login Password
                </label>
                <input
                  id="doc-init-pass"
                  type="text"
                  value={initialPassword}
                  onChange={(e) => setInitialPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Register Doctor'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Inspect Doctor Shift Window & Open/Booked Slots Modal */}
      <Modal
        open={Boolean(inspectDoctor)}
        title={
          inspectDoctor
            ? `Dr. ${inspectDoctor.first_name} ${inspectDoctor.last_name} — Shift & Slots`
            : ''
        }
        subtitle={
          inspectDoctor
            ? `${inspectDoctor.branch_name} · ${inspectDoctor.department_name || deptMap.get(inspectDoctor.department_id) || 'OPD'}${inspectDoctor.specialization ? ` · ${inspectDoctor.specialization}` : ''}`
            : ''
        }
        onClose={() => setInspectDoctor(null)}
        maxWidth="xl"
      >
        {inspectDoctor && (() => {
          const docShift = shiftByDoctorId.get(inspectDoctor.doctor_id);
          const openCount = inspectDoctorSlots.filter(
            (s) =>
              s.status === 'AVAILABLE' &&
              s.booked_patients < s.max_patients_per_slot &&
              !isSlotEndExpired(s.slot_date, s.start_time, s.end_time),
          ).length;
          const bookedCount = inspectDoctorSlots.filter(
            (s) =>
              (s.booked_patients > 0 || s.status === 'SOLD_OUT') &&
              !isSlotEndExpired(s.slot_date, s.start_time, s.end_time),
          ).length;
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Registered Shift Window</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
                    {docShift
                      ? formatShiftSummary(docShift.sessions, docShift.slot_duration_mins)
                      : 'Not registered yet'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Open Slots</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-emerald-700">
                    {openCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Booked Slots</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-amber-800">
                    {bookedCount}
                  </p>
                </div>
              </div>

              {inspectDoctorSlots.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  No open or booked slots found for this doctor yet.
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Window</th>
                        <th className="px-3 py-2">Patient / Note</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inspectDoctorSlots.map((slot) => {
                        const isBooked = slot.booked_patients > 0 || slot.status === 'SOLD_OUT';
                        const appt = apptBySlotId.get(slot.slot_id);
                        return (
                          <tr key={slot.slot_id}>
                            <td className="px-3 py-2 font-mono text-slate-800 whitespace-nowrap">
                              {formatDisplayDate(slot.slot_date)}
                            </td>
                            <td className="px-3 py-2 font-mono font-medium text-slate-900 whitespace-nowrap">
                              {slot.start_time} – {slot.end_time}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {appt
                                ? `${appt.patient_name} (${appt.appointment_ref})`
                                : isBooked
                                  ? 'Booked'
                                  : 'Open for booking'}
                            </td>
                            <td className="px-3 py-2">
                              <StatusIndicator status={isBooked ? 'BOOKED' : slot.status} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate doctor profile?"
        description={
          deactivateTarget
            ? `Dr. ${deactivateTarget.first_name} ${deactivateTarget.last_name} (${deactivateTarget.branch_name}) will be marked inactive (IS_ACTIVE = 'N').`
            : ''
        }
        confirmLabel="Deactivate"
        tone="danger"
        busy={deactivating}
        onConfirm={handleDeactivate}
        onCancel={() => setDeactivateTarget(null)}
      />
    </div>
  );
}
