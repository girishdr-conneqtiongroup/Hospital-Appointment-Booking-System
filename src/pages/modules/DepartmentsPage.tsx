import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Globe2, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Department, GlobalBranch } from '../../types/opd';
import { apiClient } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { hasModulePermission } from '../../utils/permissions';
import { canAdminMutateBranch } from '../../utils/rbac';
import { formatGlobalCurrency, resolveHeadquartersBranch } from '../../utils/globalBranch';
import { buildCsvString, downloadCsvFile } from '../../utils/csv';
import { DataTable, type DataColumn } from '../../components/common/DataTable';
import { Modal } from '../../components/common/Modal';
import { ConfirmDialog } from '../../components/layout/ConfirmDialog';
import { StatusIndicator } from '../../components/layout/StatusIndicator';

interface DepartmentRow extends Department {
  branch_id: number;
  branch_name: string;
  country_name: string;
  currency_code: string;
  department_code?: string;
  local_consultation_fee?: number | null;
  source_scope: 'HQ' | 'GLOBAL';
}

export function DepartmentsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const canCreate = hasModulePermission(user, 'DEPARTMENTS', 'CREATE');
  const canEdit = hasModulePermission(user, 'DEPARTMENTS', 'UPDATE');
  const canDelete = hasModulePermission(user, 'DEPARTMENTS', 'DELETE');
  const canExport = hasModulePermission(user, 'DEPARTMENTS', 'EXPORT');
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [branches, setBranches] = useState<GlobalBranch[]>([]);
  const [hqBranchId, setHqBranchId] = useState<number>(2);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const didInitBranchFilter = useRef(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentRow | null>(null);
  const [targetBranchId, setTargetBranchId] = useState<string>('2');
  const [deptCode, setDeptCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [localFee, setLocalFee] = useState('500');
  const [saving, setSaving] = useState(false);

  const [deactivateTarget, setDeactivateTarget] = useState<DepartmentRow | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [hqList, net] = await Promise.all([
        apiClient.getDepartments(),
        globalApi.getNetwork().catch(() => null),
      ]);
      const branchList = net?.branches || [];
      const hq = resolveHeadquartersBranch(branchList);
      const resolvedHqId = hq?.branch_id ?? 2;
      const branchMap = new Map(branchList.map((b) => [Number(b.branch_id), b]));

      const unified: DepartmentRow[] = hqList.map((d) => ({
        ...d,
        branch_id: resolvedHqId,
        branch_name: hq?.branch_name || 'CarePulse Bengaluru Headquarters',
        country_name: hq?.country_name || 'India',
        currency_code: hq?.currency_code || 'INR',
        source_scope: 'HQ',
      }));

      for (const gd of net?.global_departments || []) {
        if (gd.is_active === 'N') continue;
        const br = branchMap.get(Number(gd.branch_id));
        unified.push({
          department_id: gd.global_dept_id,
          department_name: gd.department_name,
          description: gd.description || '',
          is_active: gd.is_active || 'Y',
          branch_id: Number(gd.branch_id),
          branch_name: gd.branch_name || br?.branch_name || `Branch #${gd.branch_id}`,
          country_name: br?.country_name || 'Global',
          currency_code: gd.currency_code || br?.currency_code || 'INR',
          department_code: gd.department_code,
          local_consultation_fee: gd.local_consultation_fee ?? null,
          source_scope: 'GLOBAL',
        });
      }

      setDepartments(unified);
      setBranches(branchList);
      setHqBranchId(resolvedHqId);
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

  const modalBranchIdNum = Number(targetBranchId || hqBranchId);
  const modalIsHqBranch = modalBranchIdNum === hqBranchId;
  const modalBranchObj = useMemo(
    () => branches.find((b) => Number(b.branch_id) === modalBranchIdNum) || null,
    [branches, modalBranchIdNum],
  );

  const openCreate = () => {
    const defaultBranchId =
      user?.role === 'ADMIN' && user?.branch_id ? Number(user.branch_id) : hqBranchId;
    setEditing(null);
    setTargetBranchId(String(defaultBranchId));
    setDeptCode('');
    setName('');
    setDescription('');
    setLocalFee('500');
    setModalOpen(true);
  };

  const openEdit = async (dept: DepartmentRow) => {
    setEditing(dept);
    setTargetBranchId(String(dept.branch_id));
    setDeptCode(dept.department_code || '');
    setName(dept.department_name);
    setDescription(dept.description || '');
    setLocalFee(
      dept.local_consultation_fee !== null && dept.local_consultation_fee !== undefined
        ? String(dept.local_consultation_fee)
        : '500',
    );
    setModalOpen(true);
    if (dept.source_scope === 'HQ') {
      try {
        const detail = await apiClient.getDepartmentById(dept.department_id);
        if (detail) {
          setDescription(detail.description || '');
        }
      } catch {
        // Keep base fields if detail lookup fails
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('Department name is required', 'error');
      return;
    }
    if (
      !canAdminMutateBranch({
        actorRole: user?.role,
        actorBranchId: user?.branch_id,
        targetBranchId: modalBranchIdNum,
      })
    ) {
      notify('You can only add or update departments in your assigned branch.', 'error');
      return;
    }
    setSaving(true);
    try {
      const isGlobalWrite = editing ? editing.source_scope === 'GLOBAL' : !modalIsHqBranch;
      if (isGlobalWrite) {
        const resolvedCode =
          deptCode.trim().toUpperCase() ||
          name
            .trim()
            .replace(/[^A-Za-z0-9]/g, '')
            .slice(0, 6)
            .toUpperCase() ||
          'DEPT';
        if (editing) {
          await globalApi.updateGlobalDepartment(editing.department_id, {
            branch_id: modalBranchIdNum,
            department_code: resolvedCode,
            department_name: name.trim(),
            description: description.trim(),
            is_specialized: 'Y',
            local_consultation_fee: localFee ? Number(localFee) : null,
          });
          notify('Branch department updated', 'success');
        } else {
          await globalApi.createGlobalDepartment({
            branch_id: modalBranchIdNum,
            department_code: resolvedCode,
            department_name: name.trim(),
            description: description.trim(),
            is_specialized: 'Y',
            local_consultation_fee: localFee ? Number(localFee) : null,
          });
          notify('Branch department created', 'success');
        }
      } else if (editing) {
        await apiClient.updateDepartment(editing.department_id, {
          department_name: name.trim(),
          description: description.trim(),
        });
        notify('Department updated', 'success');
      } else {
        await apiClient.createDepartment({
          department_name: name.trim(),
          description: description.trim(),
        });
        notify('Department created', 'success');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save department', 'error');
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
      notify('You can only deactivate departments within your own assigned branch.', 'error');
      return;
    }
    setDeactivating(true);
    try {
      if (deactivateTarget.source_scope === 'GLOBAL') {
        await globalApi.deactivateGlobalDepartment(
          deactivateTarget.department_id,
          deactivateTarget.branch_id,
        );
      } else {
        await apiClient.deactivateDepartment(deactivateTarget.department_id);
      }
      notify(`Department "${deactivateTarget.department_name}" deactivated`, 'success');
      setDeactivateTarget(null);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to deactivate department', 'error');
    } finally {
      setDeactivating(false);
    }
  };

  const availableCountries = useMemo(
    () => Array.from(new Set(departments.map((d) => d.country_name).filter(Boolean))).sort(),
    [departments],
  );

  const availableBranchesForFilter = useMemo(() => {
    const map = new Map<number, { branch_id: number; branch_name: string }>();
    for (const d of departments) {
      if (countryFilter !== 'ALL' && d.country_name !== countryFilter) continue;
      if (!map.has(d.branch_id)) {
        map.set(d.branch_id, { branch_id: d.branch_id, branch_name: d.branch_name });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.branch_name.localeCompare(b.branch_name));
  }, [departments, countryFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return departments.filter((d) => {
      if (countryFilter !== 'ALL' && d.country_name !== countryFilter) return false;
      if (branchFilter !== 'ALL' && String(d.branch_id) !== branchFilter) return false;
      if (!q) return true;
      return (
        d.department_name.toLowerCase().includes(q) ||
        (d.department_code || '').toLowerCase().includes(q) ||
        d.branch_name.toLowerCase().includes(q) ||
        d.country_name.toLowerCase().includes(q) ||
        String(d.department_id).includes(q)
      );
    });
  }, [departments, countryFilter, branchFilter, search]);

  const columns: DataColumn<DepartmentRow>[] = [
    {
      key: 'id',
      header: 'ID / Code',
      render: (row) => (
        <span className="font-mono text-xs text-slate-500 tabular-nums">
          {row.department_code ? row.department_code : `#${row.department_id}`}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Department Name',
      render: (row) => (
        <div>
          <span className="font-medium text-slate-900">{row.department_name}</span>
          {row.local_consultation_fee != null && (
            <p className="font-mono text-[11px] text-teal-800">
              Std fee: {formatGlobalCurrency(row.local_consultation_fee, row.currency_code)}
            </p>
          )}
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
            render: (row: DepartmentRow) => {
              const canMutateRow = canAdminMutateBranch({
                actorRole: user?.role,
                actorBranchId: user?.branch_id,
                targetBranchId: row.branch_id,
              });
              if (!canMutateRow) {
                return (
                  <span
                    title="View only: Branch Admins can only modify departments in their own branch"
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
                      aria-label={`Edit ${row.department_name}`}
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
                      aria-label={`Deactivate ${row.department_name}`}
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
          <h2 className="text-xl font-semibold text-slate-900">Hospital Departments</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Clinical departments across CarePulse HQ and all international branches.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canExport && (
            <button
              type="button"
              onClick={() => {
                const csv = buildCsvString(
                  ['Department ID', 'Name', 'Country', 'Branch', 'Description'],
                  filtered.map((d) => [
                    d.department_id,
                    d.department_name,
                    d.country_name,
                    d.branch_name,
                    d.description || '',
                  ]),
                );
                downloadCsvFile('carepulse-departments.csv', csv);
                notify('Departments exported as CSV', 'success');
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
              <span>Add Department</span>
            </button>
          )}
        </div>
      </div>

      {user?.role === 'ADMIN' && actorBranchName && (
        <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs text-teal-950">
          <Globe2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
          <span>
            Branch Governance Active: You can add, edit, or deactivate departments only within <strong>{actorBranchName}</strong>. Other branches are read-only.
          </span>
        </div>
      )}

      <DataTable
        rows={filtered}
        columns={columns}
        getRowKey={(row) => `${row.source_scope}-${row.department_id}`}
        loading={loading}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search departments, branches, or countries..."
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
        emptyTitle="No departments found"
        emptyDescription="Create an active clinical department for your assigned CarePulse branch."
        emptyAction={
          canCreate ? (
            <button
              type="button"
              onClick={openCreate}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              Add First Department
            </button>
          ) : undefined
        }
      />

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Department' : 'Create Department'}
        subtitle={
          modalIsHqBranch && (!editing || editing.source_scope === 'HQ')
            ? 'Persists directly to Oracle GIRISH_DEPARTMENTS via ORDS.'
            : `Persists to GBR_BRANCH_DEPARTMENTS for ${modalBranchObj?.branch_name || 'selected branch'}.`
        }
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="dept-branch" className="block text-sm font-medium text-slate-700">
              Hospital Branch *
            </label>
            <select
              id="dept-branch"
              value={targetBranchId}
              disabled={!isSuperAdmin || Boolean(editing)}
              onChange={(e) => setTargetBranchId(e.target.value)}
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

          {(!modalIsHqBranch || editing?.source_scope === 'GLOBAL') && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="dept-code" className="block text-sm font-medium text-slate-700">
                  Department Code
                </label>
                <input
                  id="dept-code"
                  type="text"
                  value={deptCode}
                  onChange={(e) => setDeptCode(e.target.value)}
                  placeholder="e.g., CARD, NEUR"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="dept-fee" className="block text-sm font-medium text-slate-700">
                  Local Fee ({modalBranchObj?.currency_code || 'INR'})
                </label>
                <input
                  id="dept-fee"
                  type="number"
                  min="0"
                  step="0.01"
                  value={localFee}
                  onChange={(e) => setLocalFee(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="dept-name" className="block text-sm font-medium text-slate-700">
              Department name *
            </label>
            <input
              id="dept-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Cardiology"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
            />
          </div>
          <div>
            <label htmlFor="dept-desc" className="block text-sm font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="dept-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Clinical focus and OPD scope"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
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
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Department'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate department?"
        description={
          deactivateTarget
            ? `"${deactivateTarget.department_name}" (${deactivateTarget.branch_name}) will be marked inactive (IS_ACTIVE = 'N').`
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
