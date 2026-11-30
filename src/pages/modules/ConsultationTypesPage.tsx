import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe2, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import type {
  ConsultationType,
  Department,
  GlobalBranch,
  GlobalBranchDepartment,
} from '../../types/opd';
import { apiClient, isEndpointNotDeployedError } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { hasModulePermission } from '../../utils/permissions';
import { canAdminMutateBranch } from '../../utils/rbac';
import {
  formatGlobalCurrency,
  getBranchDepartments,
  resolveHeadquartersBranch,
} from '../../utils/globalBranch';
import { DataTable, type DataColumn } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import { ConfirmDialog } from '../../components/layout/ConfirmDialog';
import { MissingEndpointBanner } from '../../components/common/MissingEndpointBanner';
import { StatusIndicator } from '../../components/layout/StatusIndicator';

interface ConsultationTypeRow extends ConsultationType {
  rowKey: string;
  branch_id: number;
  branch_name: string;
  country_name: string;
  currency_code: string;
  source_scope: 'HQ' | 'GLOBAL';
}

export function ConsultationTypesPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const canCreate = hasModulePermission(user, 'DEPARTMENTS', 'CREATE');
  const canEdit = hasModulePermission(user, 'DEPARTMENTS', 'UPDATE');
  const canDelete = hasModulePermission(user, 'DEPARTMENTS', 'DELETE');
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const [types, setTypes] = useState<ConsultationTypeRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [allDepartments, setAllDepartments] = useState<Department[]>([]);
  const [branches, setBranches] = useState<GlobalBranch[]>([]);
  const [globalDepartments, setGlobalDepartments] = useState<GlobalBranchDepartment[]>([]);
  const [hqBranchId, setHqBranchId] = useState<number>(2);
  const [loading, setLoading] = useState(true);
  const [missingGetEndpoint, setMissingGetEndpoint] = useState(false);

  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const didInitBranchFilter = useRef(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ConsultationTypeRow | null>(null);
  const [targetBranchId, setTargetBranchId] = useState<string>('2');
  const [departmentId, setDepartmentId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [durationMins, setDurationMins] = useState('20');
  const [fee, setFee] = useState('500');
  const [saving, setSaving] = useState(false);

  const [deactivateTarget, setDeactivateTarget] = useState<ConsultationTypeRow | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setMissingGetEndpoint(false);
    try {
      const [depts, net, globalCtypes] = await Promise.all([
        apiClient.getDepartments(),
        globalApi.getNetwork().catch(() => null),
        globalApi.getGlobalConsultationTypes().catch(() => []),
      ]);
      const branchList = net?.branches || [];
      const hq = resolveHeadquartersBranch(branchList);
      const resolvedHqId = hq?.branch_id ?? 2;
      const branchMap = new Map(branchList.map((b) => [Number(b.branch_id), b]));

      setDepartments(depts);
      setBranches(branchList);
      setGlobalDepartments(net?.global_departments || []);
      setHqBranchId(resolvedHqId);

      let hqTypes: ConsultationType[] = [];
      try {
        hqTypes = await apiClient.getConsultationTypes();
      } catch (err) {
        if (isEndpointNotDeployedError(err)) {
          setMissingGetEndpoint(true);
        } else {
          notify(err instanceof Error ? err.message : 'Failed to load consultation types', 'error');
        }
      }

      const resolved = await apiClient.resolveDepartmentsForIds(
        hqTypes.map((t) => t.department_id),
        depts,
      );
      setAllDepartments(resolved);

      const unified: ConsultationTypeRow[] = [
        ...hqTypes.map((t) => ({
          ...t,
          rowKey: `HQ-${t.consultation_type_id}`,
          branch_id: resolvedHqId,
          branch_name: hq?.branch_name || 'CarePulse Bengaluru Headquarters',
          country_name: hq?.country_name || 'India',
          currency_code: hq?.currency_code || 'INR',
          source_scope: 'HQ' as const,
        })),
        ...globalCtypes.map((gt) => {
          const br = branchMap.get(Number(gt.branch_id));
          return {
            rowKey: `GLOBAL-${gt.global_ctype_id}`,
            consultation_type_id: gt.global_ctype_id,
            department_id: Number(gt.global_dept_id || 0),
            department_name: gt.department_name || undefined,
            consultation_type_name: gt.consultation_type_name,
            description: gt.description,
            duration_mins: gt.duration_mins,
            consultation_fee: gt.local_consultation_fee ?? null,
            is_active: gt.is_active || 'Y',
            branch_id: Number(gt.branch_id),
            branch_name: gt.branch_name || br?.branch_name || `Branch #${gt.branch_id}`,
            country_name: br?.country_name || 'Global',
            currency_code: gt.currency_code || br?.currency_code || 'INR',
            source_scope: 'GLOBAL' as const,
          };
        }),
      ];
      setTypes(unified);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load departments', 'error');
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

  const deptMap = useMemo(() => {
    const map = new Map(allDepartments.map((d) => [d.department_id, d.department_name]));
    for (const gd of globalDepartments) {
      map.set(gd.global_dept_id, gd.department_name);
    }
    return map;
  }, [allDepartments, globalDepartments]);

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
    setName('');
    setDescription('');
    setDurationMins('20');
    setFee('500');
    setModalOpen(true);
  };

  const openEdit = (item: ConsultationTypeRow) => {
    setEditing(item);
    setTargetBranchId(String(item.branch_id));
    setDepartmentId(String(item.department_id));
    setName(item.consultation_type_name);
    setDescription(item.description || '');
    setDurationMins(String(item.duration_mins));
    setFee(
      item.consultation_fee !== null && item.consultation_fee !== undefined
        ? String(item.consultation_fee)
        : '',
    );
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!departmentId || !name.trim() || !durationMins) {
      notify('Department, consultation type name, and duration are required', 'error');
      return;
    }
    const mins = Number(durationMins);
    if (Number.isNaN(mins) || mins <= 0) {
      notify('Duration must be greater than 0 minutes', 'error');
      return;
    }
    if (
      !canAdminMutateBranch({
        actorRole: user?.role,
        actorBranchId: user?.branch_id,
        targetBranchId: modalBranchIdNum,
      })
    ) {
      notify('You can only add or update consultation types in your assigned CarePulse branch.', 'error');
      return;
    }

    setSaving(true);
    try {
      const isGlobalWrite = editing ? editing.source_scope === 'GLOBAL' : !modalIsHqBranch;
      if (isGlobalWrite) {
        if (editing) {
          await globalApi.updateGlobalConsultationType(editing.consultation_type_id, {
            branch_id: modalBranchIdNum,
            global_dept_id: Number(departmentId),
            consultation_type_name: name.trim(),
            description: description.trim() || undefined,
            duration_mins: mins,
            local_consultation_fee: fee ? Number(fee) : null,
          });
          notify('Branch consultation type updated', 'success');
        } else {
          await globalApi.createGlobalConsultationType({
            branch_id: modalBranchIdNum,
            global_dept_id: Number(departmentId),
            consultation_type_name: name.trim(),
            description: description.trim() || undefined,
            duration_mins: mins,
            local_consultation_fee: fee ? Number(fee) : null,
            currency_code: modalBranchObj?.currency_code,
          });
          notify('Branch consultation type created', 'success');
        }
      } else {
        const payload = {
          department_id: Number(departmentId),
          consultation_type_name: name.trim(),
          description: description.trim() || undefined,
          duration_mins: mins,
          consultation_fee: fee ? Number(fee) : null,
        };
        if (editing) {
          await apiClient.updateConsultationType(editing.consultation_type_id, payload);
          notify('Consultation type updated in Oracle', 'success');
        } else {
          await apiClient.createConsultationType(payload);
          notify('Consultation type created in Oracle', 'success');
        }
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save consultation type', 'error');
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
      notify('You can only deactivate consultation types within your own assigned branch.', 'error');
      return;
    }
    setDeactivating(true);
    try {
      if (deactivateTarget.source_scope === 'GLOBAL') {
        await globalApi.deactivateGlobalConsultationType(
          deactivateTarget.consultation_type_id,
          deactivateTarget.branch_id,
        );
      } else {
        await apiClient.deactivateConsultationType(deactivateTarget.consultation_type_id);
      }
      notify(
        `Consultation type "${deactivateTarget.consultation_type_name}" deactivated`,
        'success',
      );
      setDeactivateTarget(null);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to deactivate consultation type', 'error');
    } finally {
      setDeactivating(false);
    }
  };

  const availableCountries = useMemo(
    () => Array.from(new Set(types.map((t) => t.country_name).filter(Boolean))).sort(),
    [types],
  );

  const availableBranchesForFilter = useMemo(() => {
    const map = new Map<number, { branch_id: number; branch_name: string }>();
    for (const t of types) {
      if (countryFilter !== 'ALL' && t.country_name !== countryFilter) continue;
      if (!map.has(t.branch_id)) {
        map.set(t.branch_id, { branch_id: t.branch_id, branch_name: t.branch_name });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.branch_name.localeCompare(b.branch_name));
  }, [types, countryFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return types.filter((t) => {
      if (countryFilter !== 'ALL' && t.country_name !== countryFilter) return false;
      if (branchFilter !== 'ALL' && String(t.branch_id) !== branchFilter) return false;
      if (!q) return true;
      return (
        t.consultation_type_name.toLowerCase().includes(q) ||
        (t.department_name || deptMap.get(t.department_id) || '').toLowerCase().includes(q) ||
        t.branch_name.toLowerCase().includes(q) ||
        t.country_name.toLowerCase().includes(q)
      );
    });
  }, [types, countryFilter, branchFilter, search, deptMap]);

  const columns: DataColumn<ConsultationTypeRow>[] = [
    {
      key: 'name',
      header: 'Consultation Type',
      render: (row) => (
        <div>
          <p className="font-medium text-slate-900">{row.consultation_type_name}</p>
          {row.description && <p className="text-xs text-slate-500">{row.description}</p>}
        </div>
      ),
    },
    {
      key: 'branch',
      header: 'Hospital Branch',
      render: (row) => (
        <div>
          <p className="text-xs font-medium text-slate-800">{row.branch_name}</p>
          <p className="text-[11px] text-slate-500">
            {row.country_name} · {row.source_scope === 'HQ' ? 'Core HQ' : 'Global Branch'}
          </p>
        </div>
      ),
    },
    {
      key: 'department',
      header: 'Department',
      render: (row) => (
        <span className="text-slate-700">
          {row.department_name || deptMap.get(row.department_id) || `Dept #${row.department_id}`}
        </span>
      ),
    },
    {
      key: 'duration',
      header: 'Duration',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-700 tabular-nums">
          {row.duration_mins} min
        </span>
      ),
    },
    {
      key: 'fee',
      header: 'Fee',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-slate-900 tabular-nums">
          {row.consultation_fee !== null && row.consultation_fee !== undefined
            ? formatGlobalCurrency(row.consultation_fee, row.currency_code)
            : 'Doctor default'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusIndicator status={row.is_active === 'N' ? 'INACTIVE' : 'ACTIVE'} />,
    },
    ...(canEdit || canDelete
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (row: ConsultationTypeRow) => {
              const canMutateRow = canAdminMutateBranch({
                actorRole: user?.role,
                actorBranchId: user?.branch_id,
                targetBranchId: row.branch_id,
              });
              if (!canMutateRow) {
                return (
                  <span
                    title="View only: Branch Admins can only modify consultation types in their own branch"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-500"
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>View Only</span>
                  </span>
                );
              }
              return (
                <div className="inline-flex items-center justify-end gap-2">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEdit(row)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeactivateTarget(row)}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Deactivate</span>
                    </button>
                  )}
                </div>
              );
            },
          },
        ]
      : []),
  ];

  const actorBranchName = useMemo(() => {
    if (!user?.branch_id) return null;
    return branches.find((b) => Number(b.branch_id) === Number(user.branch_id))?.branch_name || user.branch_name || null;
  }, [branches, user?.branch_id, user?.branch_name]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Consultation Types</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Configure outpatient visit durations and local currency fees per department and branch.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Consultation Type</span>
          </button>
        )}
      </div>

      {user?.role === 'ADMIN' && actorBranchName && (
        <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs text-teal-950">
          <Globe2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
          <span>
            Branch Governance Active: Consultation types can only be created or modified inside your branch (<strong>{actorBranchName}</strong>).
          </span>
        </div>
      )}

      {missingGetEndpoint && (
        <MissingEndpointBanner
          endpoint="GET /consultation-types/"
          description="Unable to reach the consultation types ORDS endpoint. Verify module girish_opd_api is published."
        />
      )}

      <DataTable
        rows={filtered}
        columns={columns}
        getRowKey={(row) => row.rowKey}
        loading={loading}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search consultation types, departments, or branches..."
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
              <option value="ALL">All Countries</option>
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
              <option value="ALL">All Branches</option>
              {availableBranchesForFilter.map((b) => (
                <option key={b.branch_id} value={String(b.branch_id)}>
                  {b.branch_name}
                </option>
              ))}
            </select>
          </div>
        }
        emptyTitle="No consultation types listed"
        emptyDescription="You can create a consultation type right now using the Add Consultation Type button."
      />

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Consultation Type' : 'Add Consultation Type'}
        subtitle={
          modalIsHqBranch && (!editing || editing.source_scope === 'HQ')
            ? 'Persists to Oracle GIRISH_CONSULTATION_TYPES.'
            : `Persists to GBR_CONSULTATION_TYPES for ${modalBranchObj?.branch_name || 'selected branch'}.`
        }
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="ct-branch" className="block text-sm font-medium text-slate-700">
              Hospital Branch *
            </label>
            <select
              id="ct-branch"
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
          <div>
            <label htmlFor="ct-dept" className="block text-sm font-medium text-slate-700">
              Department *
            </label>
            <select
              id="ct-dept"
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
            </select>
          </div>
          <div>
            <label htmlFor="ct-name" className="block text-sm font-medium text-slate-700">
              Consultation type name *
            </label>
            <input
              id="ct-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., First Visit Assessment"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ct-duration" className="block text-sm font-medium text-slate-700">
                Duration (minutes) *
              </label>
              <input
                id="ct-duration"
                type="number"
                min="5"
                value={durationMins}
                onChange={(e) => setDurationMins(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="ct-fee" className="block text-sm font-medium text-slate-700">
                Fee ({modalBranchObj?.currency_code || 'INR'})
              </label>
              <input
                id="ct-fee"
                type="number"
                min="0"
                step="0.01"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="ct-desc" className="block text-sm font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="ct-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
          </div>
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
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Consultation Type'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate consultation type?"
        description={
          deactivateTarget
            ? `"${deactivateTarget.consultation_type_name}" (${deactivateTarget.branch_name}) will be marked inactive.`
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
