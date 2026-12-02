import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  Globe2,
  Hospital,
  Link2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import type {
  BranchAdminRecord,
  Department,
  Doctor,
  GlobalBranch,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
  GlobalCity,
  GlobalConsultationType,
  GlobalCountry,
  GlobalNetworkPayload,
  GlobalState,
  RouteKey,
} from '../../types/opd';
import { apiClient } from '../../services/apiClient';
import { globalApi } from '../../services/globalApi';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { canAdminMutateBranch } from '../../utils/rbac';
import {
  BRANCH_TIER_LABELS,
  filterBranchesByHierarchy,
  filterCitiesByStateOrCountry,
  filterGlobalConsultationTypes,
  filterStatesByCountry,
  formatGlobalCurrency,
  getBranchDepartments,
  validateBranchAdminPayload,
  validateCreateBranchPayload,
  validateCreateCityPayload,
  validateCreateCountryPayload,
  validateCreateGlobalDepartmentPayload,
  validateCreateGlobalDoctorPayload,
  validateCreateStatePayload,
  validateGlobalConsultationTypePayload,
} from '../../utils/globalBranch';
import { getCountryVisual } from '../../utils/globalBranchMedia';
import { Modal } from '../../components/common/Modal';
import { ConfirmDialog } from '../../components/layout/ConfirmDialog';
import { StatusIndicator } from '../../components/layout/StatusIndicator';
import { PersonAvatar } from '../../components/common/PersonAvatar';
import { DashboardSkeleton } from '../../components/layout/SkeletonBlock';

type ManagementTab =
  | 'countries'
  | 'states'
  | 'cities'
  | 'branches'
  | 'departments'
  | 'consultation-types'
  | 'doctors'
  | 'branch-admins';

interface GlobalManagementPageProps {
  onNavigate: (route: RouteKey) => void;
}

export function GlobalManagementPage({ onNavigate }: GlobalManagementPageProps) {
  const { user } = useAuth();
  const { notify } = useToast();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const isBranchAdmin = user?.role === 'ADMIN' && Boolean(user?.branch_id);
  const hasManagementAccess = isSuperAdmin || isBranchAdmin;
  const assignedBranchIdStr = isBranchAdmin && user?.branch_id ? String(user.branch_id) : '';

  const [network, setNetwork] = useState<GlobalNetworkPayload | null>(null);
  const [coreDepts, setCoreDepts] = useState<Department[]>([]);
  const [coreDoctors, setCoreDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ManagementTab>(
    user?.role === 'ADMIN' ? 'departments' : 'branches',
  );
  const [search, setSearch] = useState('');
  const [filterCountryId, setFilterCountryId] = useState('ALL');
  const [filterStateId, setFilterStateId] = useState('ALL');
  const [filterBranchId, setFilterBranchId] = useState(
    user?.role === 'ADMIN' && user?.branch_id ? String(user.branch_id) : 'ALL',
  );

  // Active create/edit modal
  const [createModal, setCreateModal] = useState<
    | null
    | 'country'
    | 'state'
    | 'city'
    | 'branch'
    | 'department'
    | 'consultation-type'
    | 'doctor'
    | 'branch-admin'
    | 'assign-hq-dept'
    | 'assign-hq-doc'
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const [editingCountry, setEditingCountry] = useState<GlobalCountry | null>(null);
  const [editingState, setEditingState] = useState<GlobalState | null>(null);
  const [editingCity, setEditingCity] = useState<GlobalCity | null>(null);
  const [editingBranch, setEditingBranch] = useState<GlobalBranch | null>(null);
  const [editingDept, setEditingDept] = useState<GlobalBranchDepartment | null>(null);
  const [editingCtype, setEditingCtype] = useState<GlobalConsultationType | null>(null);
  const [editingDoc, setEditingDoc] = useState<GlobalBranchDoctor | null>(null);
  const [editingAdmin, setEditingAdmin] = useState<BranchAdminRecord | null>(null);
  const [deactivateRequest, setDeactivateRequest] = useState<
    | null
    | { kind: 'country'; item: GlobalCountry }
    | { kind: 'state'; item: GlobalState }
    | { kind: 'city'; item: GlobalCity }
    | { kind: 'branch'; item: GlobalBranch }
    | { kind: 'department'; item: GlobalBranchDepartment }
    | { kind: 'consultation-type'; item: GlobalConsultationType }
    | { kind: 'doctor'; item: GlobalBranchDoctor }
    | { kind: 'branch-admin'; item: BranchAdminRecord }
  >(null);
  const [deactivating, setDeactivating] = useState(false);

  // Country form
  const [countryCode, setCountryCode] = useState('');
  const [countryName, setCountryName] = useState('');
  const [currencyCode, setCurrencyCode] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('');
  const [dialCode, setDialCode] = useState('+');
  const [defaultTz, setDefaultTz] = useState('UTC');
  const [fxRate, setFxRate] = useState('1');

  // State form
  const [stCountryId, setStCountryId] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [stateName, setStateName] = useState('');

  // City form
  const [ctCountryId, setCtCountryId] = useState('');
  const [ctStateId, setCtStateId] = useState('');
  const [cityCode, setCityCode] = useState('');
  const [cityName, setCityName] = useState('');
  const [cityTz, setCityTz] = useState('Asia/Kolkata');

  // Branch form
  const [brCountryId, setBrCountryId] = useState('');
  const [brStateId, setBrStateId] = useState('');
  const [brCityId, setBrCityId] = useState('');
  const [brCode, setBrCode] = useState('');
  const [brName, setBrName] = useState('');
  const [brAddress, setBrAddress] = useState('');
  const [brPostal, setBrPostal] = useState('');
  const [brPhone, setBrPhone] = useState('');
  const [brEmail, setBrEmail] = useState('');
  const [brTz, setBrTz] = useState('Asia/Kolkata');
  const [brCurrency, setBrCurrency] = useState('INR');
  const [brTier, setBrTier] = useState<'FLAGSHIP_HQ' | 'REGIONAL_HUB' | 'CITY_CLINIC'>('CITY_CLINIC');
  const [brBeds, setBrBeds] = useState('60');
  const [brEmergency, setBrEmergency] = useState<'Y' | 'N'>('Y');
  const [brTelehealth, setBrTelehealth] = useState<'Y' | 'N'>('Y');

  // Global Department form
  const [deptBranchId, setDeptBranchId] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');
  const [deptFee, setDeptFee] = useState('500');
  const [deptSpecialized, setDeptSpecialized] = useState<'Y' | 'N'>('Y');

  // Global Doctor form
  const [docBranchId, setDocBranchId] = useState('');
  const [docDeptId, setDocDeptId] = useState('');
  const [docFirstName, setDocFirstName] = useState('');
  const [docLastName, setDocLastName] = useState('');
  const [docSpec, setDocSpec] = useState('');
  const [docFee, setDocFee] = useState('600');
  const [docTele, setDocTele] = useState<'Y' | 'N'>('Y');
  const [docEmployment, setDocEmployment] = useState('FULL_TIME');
  const [docLoginEmail, setDocLoginEmail] = useState('');
  const [docInitPassword, setDocInitPassword] = useState('Doctor@123');

  // Global Consultation Type form
  const [ctypeBranchId, setCtypeBranchId] = useState('');
  const [ctypeDeptId, setCtypeDeptId] = useState('');
  const [ctypeName, setCtypeName] = useState('');
  const [ctypeDesc, setCtypeDesc] = useState('');
  const [ctypeDuration, setCtypeDuration] = useState('25');
  const [ctypeFee, setCtypeFee] = useState('500');

  // Branch Admin form (SUPER_ADMIN only)
  const [adminBranchId, setAdminBranchId] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPassword, setAdminPassword] = useState('Admin@123');
  const [adminStatus, setAdminStatus] = useState<'ACTIVE' | 'INACTIVE' | 'SUSPENDED'>('ACTIVE');

  // Assign HQ dept/doc forms
  const [assignBranchId, setAssignBranchId] = useState('');
  const [assignHqDeptId, setAssignHqDeptId] = useState('');
  const [assignHqDocId, setAssignHqDocId] = useState('');
  const [assignLocalFee, setAssignLocalFee] = useState('500');
  const [assignPrimary, setAssignPrimary] = useState<'Y' | 'N'>('N');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [net, depts, docs] = await Promise.all([
        globalApi.getNetwork(),
        apiClient.getDepartments().catch(() => [] as Department[]),
        apiClient.getDoctors().catch(() => [] as Doctor[]),
      ]);
      setNetwork(net);
      setCoreDepts(depts);
      setCoreDoctors(docs);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load Global Management console', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isBranchAdmin || !assignedBranchIdStr) return;
    setFilterBranchId(assignedBranchIdStr);
    if (
      activeTab === 'countries' ||
      activeTab === 'states' ||
      activeTab === 'cities' ||
      activeTab === 'branches' ||
      activeTab === 'branch-admins'
    ) {
      setActiveTab('departments');
    }
  }, [isBranchAdmin, assignedBranchIdStr, activeTab]);

  const countries = network?.countries ?? [];
  const states = network?.states ?? [];
  const cities = network?.cities ?? [];
  const branches = network?.branches ?? [];
  const globalDepartments = network?.global_departments ?? [];
  const globalDoctors = network?.global_doctors ?? [];
  const globalConsultationTypes = network?.global_consultation_types ?? [];
  const branchAdmins = network?.branch_admins ?? [];
  const manageableBranches = useMemo(
    () =>
      isBranchAdmin && user?.branch_id
        ? branches.filter((b) => Number(b.branch_id) === Number(user.branch_id))
        : branches,
    [branches, isBranchAdmin, user?.branch_id],
  );
  const assignedBranchObj = useMemo(
    () =>
      user?.branch_id
        ? branches.find((b) => Number(b.branch_id) === Number(user.branch_id)) || null
        : null,
    [branches, user?.branch_id],
  );

  const openModalWithDefaults = (modal: NonNullable<typeof createModal>) => {
    if (
      isBranchAdmin &&
      (modal === 'country' ||
        modal === 'state' ||
        modal === 'city' ||
        modal === 'branch' ||
        modal === 'branch-admin' ||
        modal === 'assign-hq-dept' ||
        modal === 'assign-hq-doc')
    ) {
      notify('Only the Super Admin can manage global geography, Branch Admins, or cross-branch assignments.', 'error');
      return;
    }
    setEditingCountry(null);
    setEditingState(null);
    setEditingCity(null);
    setEditingBranch(null);
    setEditingDept(null);
    setEditingCtype(null);
    setEditingDoc(null);
    setEditingAdmin(null);

    const firstCountry = countries[0];
    const firstCountryId = firstCountry ? String(firstCountry.country_id) : '';
    const firstState = filterStatesByCountry(states, firstCountryId)[0];
    const firstStateId = firstState ? String(firstState.state_id) : '';
    const firstCity = filterCitiesByStateOrCountry(cities, {
      countryId: firstCountryId,
      stateId: firstStateId,
    })[0];
    const firstBranch = manageableBranches[0] || branches[0];

    if (modal === 'country') {
      setCountryCode('');
      setCountryName('');
      setCurrencyCode('');
      setCurrencySymbol('');
      setDialCode('+');
      setDefaultTz('UTC');
      setFxRate('1');
    } else if (modal === 'state') {
      setStCountryId(firstCountryId);
      setStateCode('');
      setStateName('');
    } else if (modal === 'city') {
      setCtCountryId(firstCountryId);
      setCtStateId(firstStateId);
      setCityCode('');
      setCityName('');
      setCityTz(firstCountry?.default_timezone || 'UTC');
    } else if (modal === 'branch') {
      setBrCountryId(firstCountryId);
      setBrStateId(firstStateId);
      setBrCityId(firstCity ? String(firstCity.city_id) : '');
      setBrCode('');
      setBrName('');
      setBrAddress('');
      setBrPostal('');
      setBrPhone('');
      setBrEmail('');
      setBrTz(firstCity?.timezone_iana || firstCountry?.default_timezone || 'UTC');
      setBrCurrency(firstCountry?.currency_code || 'USD');
      setBrTier('CITY_CLINIC');
      setBrBeds('60');
      setBrEmergency('Y');
      setBrTelehealth('Y');
    } else if (modal === 'department') {
      setDeptBranchId(assignedBranchIdStr || (firstBranch ? String(firstBranch.branch_id) : ''));
      setDeptCode('');
      setDeptName('');
      setDeptDesc('');
      setDeptFee('500');
      setDeptSpecialized('Y');
    } else if (modal === 'consultation-type') {
      const branchPool = manageableBranches.length > 0 ? manageableBranches : branches;
      const preferred =
        (filterBranchId !== 'ALL' && branchPool.find((b) => String(b.branch_id) === filterBranchId)) ||
        branchPool.find((b) => getBranchDepartments(globalDepartments, b.branch_id).length > 0) ||
        firstBranch;
      const bid = assignedBranchIdStr || (preferred ? String(preferred.branch_id) : '');
      setCtypeBranchId(bid);
      const bDepts = getBranchDepartments(globalDepartments, Number(bid));
      setCtypeDeptId(bDepts[0] ? String(bDepts[0].global_dept_id) : '');
      setCtypeName('');
      setCtypeDesc('');
      setCtypeDuration('25');
      setCtypeFee('500');
    } else if (modal === 'doctor') {
      const branchPool = manageableBranches.length > 0 ? manageableBranches : branches;
      const branchWithDepts =
        (filterBranchId !== 'ALL' && branchPool.find((b) => String(b.branch_id) === filterBranchId)) ||
        branchPool.find((b) => getBranchDepartments(globalDepartments, b.branch_id).length > 0) ||
        firstBranch;
      const bid = assignedBranchIdStr || (branchWithDepts ? String(branchWithDepts.branch_id) : '');
      setDocBranchId(bid);
      const bDepts = getBranchDepartments(globalDepartments, Number(bid));
      setDocDeptId(bDepts[0] ? String(bDepts[0].global_dept_id) : '');
      setDocFirstName('');
      setDocLastName('');
      setDocSpec('');
      setDocFee('600');
      setDocTele('Y');
      setDocEmployment('FULL_TIME');
      setDocLoginEmail('');
      setDocInitPassword('Doctor@123');
    } else if (modal === 'branch-admin') {
      setAdminBranchId(firstBranch ? String(firstBranch.branch_id) : '');
      setAdminFullName('');
      setAdminEmail('');
      setAdminPhone('');
      setAdminPassword('Admin@123');
      setAdminStatus('ACTIVE');
    } else if (modal === 'assign-hq-dept') {
      setAssignBranchId(firstBranch ? String(firstBranch.branch_id) : '');
      setAssignHqDeptId(coreDepts[0] ? String(coreDepts[0].department_id) : '');
      setAssignLocalFee('500');
    } else if (modal === 'assign-hq-doc') {
      setAssignBranchId(firstBranch ? String(firstBranch.branch_id) : '');
      setAssignHqDocId(coreDoctors[0] ? String(coreDoctors[0].doctor_id) : '');
      setAssignLocalFee('500');
      setAssignPrimary('N');
    }
    setCreateModal(modal);
  };

  const openEditCountry = (country: GlobalCountry) => {
    setEditingCountry(country);
    setCountryCode(country.country_code);
    setCountryName(country.country_name);
    setCurrencyCode(country.currency_code);
    setCurrencySymbol(country.currency_symbol || country.currency_code);
    setDialCode(country.phone_dial_code || '+1');
    setDefaultTz(country.default_timezone || 'UTC');
    setFxRate(String(country.fx_rate_to_inr ?? 1));
    setCreateModal('country');
  };

  const openEditState = (state: GlobalState) => {
    setEditingState(state);
    setStCountryId(String(state.country_id));
    setStateCode(state.state_code);
    setStateName(state.state_name);
    setCreateModal('state');
  };

  const openEditCity = (city: GlobalCity) => {
    setEditingCity(city);
    setCtCountryId(String(city.country_id));
    setCtStateId(String(city.state_id));
    setCityCode(city.city_code);
    setCityName(city.city_name);
    setCityTz(city.timezone_iana || 'UTC');
    setCreateModal('city');
  };

  const openEditBranch = (branch: GlobalBranch) => {
    setEditingBranch(branch);
    setBrCountryId(String(branch.country_id));
    setBrStateId(branch.state_id ? String(branch.state_id) : '');
    setBrCityId(branch.city_id ? String(branch.city_id) : '');
    setBrCode(branch.branch_code);
    setBrName(branch.branch_name);
    setBrAddress(branch.address_line || '');
    setBrPostal(branch.postal_code || '');
    setBrPhone(branch.phone || '');
    setBrEmail(branch.email || '');
    setBrTz(branch.timezone_iana || 'UTC');
    setBrCurrency(branch.currency_code || 'INR');
    setBrTier(branch.branch_tier || 'CITY_CLINIC');
    setBrBeds(String(branch.bed_capacity ?? 40));
    setBrEmergency(branch.emergency_24x7 === 'Y' ? 'Y' : 'N');
    setBrTelehealth(branch.telehealth_enabled === 'N' ? 'N' : 'Y');
    setCreateModal('branch');
  };

  const openEditDepartment = (dept: GlobalBranchDepartment) => {
    setEditingDept(dept);
    setDeptBranchId(String(dept.branch_id));
    setDeptCode(dept.department_code);
    setDeptName(dept.department_name);
    setDeptDesc(dept.description || '');
    setDeptFee(dept.local_consultation_fee != null ? String(dept.local_consultation_fee) : '');
    setDeptSpecialized(dept.is_specialized === 'N' ? 'N' : 'Y');
    setCreateModal('department');
  };

  const openEditConsultationType = (ct: GlobalConsultationType) => {
    setEditingCtype(ct);
    setCtypeBranchId(String(ct.branch_id));
    setCtypeDeptId(ct.global_dept_id ? String(ct.global_dept_id) : '');
    setCtypeName(ct.consultation_type_name);
    setCtypeDesc(ct.description || '');
    setCtypeDuration(String(ct.duration_mins || 25));
    setCtypeFee(ct.local_consultation_fee != null ? String(ct.local_consultation_fee) : '0');
    setCreateModal('consultation-type');
  };

  const openEditDoctor = (doc: GlobalBranchDoctor) => {
    setEditingDoc(doc);
    setDocBranchId(String(doc.branch_id));
    setDocDeptId(String(doc.global_dept_id || ''));
    setDocFirstName(doc.first_name);
    setDocLastName(doc.last_name);
    setDocSpec(doc.specialization || '');
    setDocFee(String(doc.local_consultation_fee || 500));
    setDocTele(doc.tele_consult_flag === 'N' ? 'N' : 'Y');
    setDocEmployment(doc.employment_type || 'FULL_TIME');
    setCreateModal('doctor');
  };

  const openEditBranchAdmin = (adm: BranchAdminRecord) => {
    setEditingAdmin(adm);
    setAdminBranchId(String(adm.branch_id));
    setAdminFullName(adm.full_name);
    setAdminEmail(adm.portal_email);
    setAdminPhone(adm.phone_number || '');
    setAdminStatus(adm.portal_status || 'ACTIVE');
    setCreateModal('branch-admin');
  };

  const handleSubmitCountry = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateCreateCountryPayload({
      country_code: countryCode,
      country_name: countryName,
      currency_code: currencyCode,
      fx_rate_to_inr: fxRate,
    });
    if (err) {
      notify(err, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingCountry) {
        await globalApi.updateCountry(editingCountry.country_id, {
          country_name: countryName.trim(),
          currency_code: currencyCode.trim().toUpperCase(),
          currency_symbol: (currencySymbol || currencyCode).trim(),
          phone_dial_code: dialCode.trim() || '+1',
          default_timezone: defaultTz.trim() || 'UTC',
          fx_rate_to_inr: Number(fxRate),
        });
        notify(`Updated country ${countryName.trim()}`, 'success');
      } else {
        await globalApi.createCountry({
          country_code: countryCode.trim().toUpperCase(),
          country_name: countryName.trim(),
          currency_code: currencyCode.trim().toUpperCase(),
          currency_symbol: (currencySymbol || currencyCode).trim(),
          phone_dial_code: dialCode.trim() || '+1',
          default_timezone: defaultTz.trim() || 'UTC',
          fx_rate_to_inr: Number(fxRate),
        });
        notify(`Added country ${countryName.trim()}`, 'success');
      }
      setCreateModal(null);
      setEditingCountry(null);
      setActiveTab('countries');
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to save country', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitState = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateCreateStatePayload({
      country_id: stCountryId,
      state_code: stateCode,
      state_name: stateName,
    });
    if (err) {
      notify(err, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingState) {
        await globalApi.updateState(editingState.state_id, {
          state_name: stateName.trim(),
        });
        notify(`Updated state ${stateName.trim()}`, 'success');
      } else {
        await globalApi.createState({
          country_id: Number(stCountryId),
          state_code: stateCode.trim().toUpperCase(),
          state_name: stateName.trim(),
        });
        notify(`Added state ${stateName.trim()}`, 'success');
      }
      setCreateModal(null);
      setEditingState(null);
      setActiveTab('states');
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to save state', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitCity = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateCreateCityPayload({
      country_id: ctCountryId,
      state_id: ctStateId,
      city_code: cityCode,
      city_name: cityName,
    });
    if (err) {
      notify(err, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingCity) {
        await globalApi.updateCity(editingCity.city_id, {
          city_name: cityName.trim(),
          timezone_iana: cityTz.trim() || 'UTC',
        });
        notify(`Updated city ${cityName.trim()}`, 'success');
      } else {
        await globalApi.createCity({
          country_id: Number(ctCountryId),
          state_id: Number(ctStateId),
          city_code: cityCode.trim().toUpperCase(),
          city_name: cityName.trim(),
          timezone_iana: cityTz.trim() || 'UTC',
        });
        notify(`Added city ${cityName.trim()}`, 'success');
      }
      setCreateModal(null);
      setEditingCity(null);
      setActiveTab('cities');
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to save city', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedCityObj = cities.find((c) => String(c.city_id) === brCityId);
    const cityText = selectedCityObj?.city_name || editingBranch?.city || '';
    if (editingBranch) {
      if (!brName.trim()) {
        notify('Branch name is required.', 'error');
        return;
      }
    } else {
      const err = validateCreateBranchPayload({
        country_id: brCountryId,
        state_id: brStateId,
        city_id: brCityId,
        branch_code: brCode,
        branch_name: brName,
        city: cityText,
      });
      if (err) {
        notify(err, 'error');
        return;
      }
    }
    setSubmitting(true);
    try {
      if (editingBranch) {
        await globalApi.updateBranch(editingBranch.branch_id, {
          branch_name: brName.trim(),
          ...(brStateId ? { state_id: Number(brStateId) } : {}),
          ...(brCityId ? { city_id: Number(brCityId) } : {}),
          city: cityText,
          address_line: brAddress.trim(),
          postal_code: brPostal.trim(),
          phone: brPhone.trim(),
          email: brEmail.trim(),
          timezone_iana: brTz.trim() || selectedCityObj?.timezone_iana || 'UTC',
          currency_code: brCurrency.trim().toUpperCase() || 'USD',
          branch_tier: brTier,
          bed_capacity: Number(brBeds) || 40,
          emergency_24x7: brEmergency,
          telehealth_enabled: brTelehealth,
        });
        notify(`Updated branch ${brName.trim()}`, 'success');
      } else {
        await globalApi.createBranch({
          country_id: Number(brCountryId),
          state_id: Number(brStateId),
          city_id: Number(brCityId),
          branch_code: brCode.trim().toUpperCase(),
          branch_name: brName.trim(),
          city: cityText,
          address_line: brAddress.trim(),
          postal_code: brPostal.trim(),
          phone: brPhone.trim(),
          email: brEmail.trim(),
          timezone_iana: brTz.trim() || selectedCityObj?.timezone_iana || 'UTC',
          currency_code: brCurrency.trim().toUpperCase() || 'USD',
          branch_tier: brTier,
          bed_capacity: Number(brBeds) || 40,
          emergency_24x7: brEmergency,
          telehealth_enabled: brTelehealth,
        });
        notify(`Commissioned branch ${brName.trim()}`, 'success');
      }
      setCreateModal(null);
      setEditingBranch(null);
      setActiveTab('branches');
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to save branch', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitDept = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateCreateGlobalDepartmentPayload({
      branch_id: deptBranchId,
      department_code: deptCode,
      department_name: deptName,
      local_consultation_fee: deptFee,
    });
    if (err) {
      notify(err, 'error');
      return;
    }
    if (
      !canAdminMutateBranch({
        actorRole: user?.role,
        actorBranchId: user?.branch_id,
        targetBranchId: Number(deptBranchId),
      })
    ) {
      notify('Branch Administrators can only modify departments in their assigned branch.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingDept) {
        await globalApi.updateGlobalDepartment(editingDept.global_dept_id, {
          branch_id: Number(deptBranchId),
          department_code: deptCode.trim().toUpperCase(),
          department_name: deptName.trim(),
          description: deptDesc.trim(),
          is_specialized: deptSpecialized,
          local_consultation_fee: deptFee ? Number(deptFee) : null,
        });
        notify(`Updated department ${deptName.trim()}`, 'success');
      } else {
        await globalApi.createGlobalDepartment({
          branch_id: Number(deptBranchId),
          department_code: deptCode.trim().toUpperCase(),
          department_name: deptName.trim(),
          description: deptDesc.trim(),
          is_specialized: deptSpecialized,
          local_consultation_fee: deptFee ? Number(deptFee) : null,
        });
        notify(`Added department ${deptName.trim()}`, 'success');
      }
      setCreateModal(null);
      setEditingDept(null);
      setActiveTab('departments');
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to save branch department', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitConsultationType = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateGlobalConsultationTypePayload({
      branch_id: ctypeBranchId,
      consultation_type_name: ctypeName,
      duration_mins: ctypeDuration,
      local_consultation_fee: ctypeFee,
    });
    if (err) {
      notify(err, 'error');
      return;
    }
    if (!ctypeDeptId) {
      notify('Select a branch department for this consultation type.', 'error');
      return;
    }
    if (
      !canAdminMutateBranch({
        actorRole: user?.role,
        actorBranchId: user?.branch_id,
        targetBranchId: Number(ctypeBranchId),
      })
    ) {
      notify('Branch Administrators can only manage consultation types in their assigned branch.', 'error');
      return;
    }
    const targetBranch = branches.find((b) => String(b.branch_id) === ctypeBranchId);
    setSubmitting(true);
    try {
      if (editingCtype) {
        await globalApi.updateGlobalConsultationType(editingCtype.global_ctype_id, {
          branch_id: Number(ctypeBranchId),
          global_dept_id: Number(ctypeDeptId),
          consultation_type_name: ctypeName.trim(),
          description: ctypeDesc.trim() || undefined,
          duration_mins: Number(ctypeDuration),
          local_consultation_fee: ctypeFee !== '' ? Number(ctypeFee) : null,
        });
        notify(`Updated consultation type ${ctypeName.trim()}`, 'success');
      } else {
        await globalApi.createGlobalConsultationType({
          branch_id: Number(ctypeBranchId),
          global_dept_id: Number(ctypeDeptId),
          consultation_type_name: ctypeName.trim(),
          description: ctypeDesc.trim() || undefined,
          duration_mins: Number(ctypeDuration),
          local_consultation_fee: ctypeFee !== '' ? Number(ctypeFee) : null,
          currency_code: targetBranch?.currency_code,
        });
        notify(`Added consultation type ${ctypeName.trim()}`, 'success');
      }
      setCreateModal(null);
      setEditingCtype(null);
      setActiveTab('consultation-types');
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to save consultation type', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateCreateGlobalDoctorPayload({
      branch_id: docBranchId,
      global_dept_id: docDeptId,
      first_name: docFirstName,
      last_name: docLastName,
      local_consultation_fee: docFee,
    });
    if (err) {
      notify(err, 'error');
      return;
    }
    if (
      !canAdminMutateBranch({
        actorRole: user?.role,
        actorBranchId: user?.branch_id,
        targetBranchId: Number(docBranchId),
      })
    ) {
      notify('Branch Administrators can only manage doctors in their assigned branch.', 'error');
      return;
    }
    const targetBranch = branches.find((b) => String(b.branch_id) === docBranchId);
    setSubmitting(true);
    try {
      if (editingDoc) {
        await globalApi.updateGlobalDoctor(editingDoc.global_doctor_id, {
          branch_id: Number(docBranchId),
          global_dept_id: Number(docDeptId),
          first_name: docFirstName.trim(),
          last_name: docLastName.trim(),
          specialization: docSpec.trim(),
          local_consultation_fee: Number(docFee),
          currency_code: targetBranch?.currency_code,
          tele_consult_flag: docTele,
          employment_type: docEmployment,
        });
        notify(`Updated Dr. ${docFirstName.trim()} ${docLastName.trim()}`, 'success');
      } else {
        const created = await globalApi.createGlobalDoctor({
          branch_id: Number(docBranchId),
          global_dept_id: Number(docDeptId),
          first_name: docFirstName.trim(),
          last_name: docLastName.trim(),
          specialization: docSpec.trim(),
          local_consultation_fee: Number(docFee),
          currency_code: targetBranch?.currency_code,
          tele_consult_flag: docTele,
          employment_type: docEmployment,
          login_email: docLoginEmail.trim() || undefined,
          initial_password: docInitPassword.trim() || undefined,
        });
        notify(
          `Added Dr. ${docFirstName.trim()} ${docLastName.trim()}${
            created.login_email ? ` · Portal login: ${created.login_email}` : ''
          }`,
          'success',
        );
      }
      setCreateModal(null);
      setEditingDoc(null);
      setActiveTab('doctors');
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to save branch doctor', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitBranchAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      notify('Only the Super Admin can assign or edit Branch Administrators.', 'error');
      return;
    }
    const err = validateBranchAdminPayload({
      branch_id: adminBranchId,
      full_name: adminFullName,
      portal_email: adminEmail,
    });
    if (err) {
      notify(err, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingAdmin) {
        await globalApi.updateBranchAdmin(editingAdmin.branch_admin_id, {
          branch_id: Number(adminBranchId),
          full_name: adminFullName.trim(),
          phone_number: adminPhone.trim() || null,
          portal_status: adminStatus,
        });
        notify(`Updated Branch Admin ${adminFullName.trim()}`, 'success');
      } else {
        await globalApi.assignBranchAdmin({
          branch_id: Number(adminBranchId),
          full_name: adminFullName.trim(),
          portal_email: adminEmail.trim().toLowerCase(),
          phone_number: adminPhone.trim() || undefined,
          password: adminPassword.trim() || 'Admin@123',
        });
        notify(`Assigned Branch Admin ${adminFullName.trim()}`, 'success');
      }
      setCreateModal(null);
      setEditingAdmin(null);
      setActiveTab('branch-admins');
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to save Branch Administrator', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateRequest) return;
    setDeactivating(true);
    try {
      if (deactivateRequest.kind === 'country') {
        await globalApi.deactivateCountry(deactivateRequest.item.country_id);
        notify(`Deactivated country ${deactivateRequest.item.country_name}`, 'success');
      } else if (deactivateRequest.kind === 'state') {
        await globalApi.deactivateState(deactivateRequest.item.state_id);
        notify(`Deactivated state ${deactivateRequest.item.state_name}`, 'success');
      } else if (deactivateRequest.kind === 'city') {
        await globalApi.deactivateCity(deactivateRequest.item.city_id);
        notify(`Deactivated city ${deactivateRequest.item.city_name}`, 'success');
      } else if (deactivateRequest.kind === 'branch') {
        await globalApi.deactivateBranch(deactivateRequest.item.branch_id);
        notify(`Deactivated branch ${deactivateRequest.item.branch_name}`, 'success');
      } else if (deactivateRequest.kind === 'department') {
        await globalApi.deactivateGlobalDepartment(
          deactivateRequest.item.global_dept_id,
          deactivateRequest.item.branch_id,
        );
        notify(`Deactivated department ${deactivateRequest.item.department_name}`, 'success');
      } else if (deactivateRequest.kind === 'consultation-type') {
        await globalApi.deactivateGlobalConsultationType(
          deactivateRequest.item.global_ctype_id,
          deactivateRequest.item.branch_id,
        );
        notify(
          `Deactivated consultation type ${deactivateRequest.item.consultation_type_name}`,
          'success',
        );
      } else if (deactivateRequest.kind === 'doctor') {
        await globalApi.deactivateGlobalDoctor(
          deactivateRequest.item.global_doctor_id,
          deactivateRequest.item.branch_id,
        );
        notify(
          `Deactivated Dr. ${deactivateRequest.item.first_name} ${deactivateRequest.item.last_name}`,
          'success',
        );
      } else if (deactivateRequest.kind === 'branch-admin') {
        await globalApi.deactivateBranchAdmin(deactivateRequest.item.branch_admin_id);
        notify(`Deactivated Branch Admin ${deactivateRequest.item.full_name}`, 'success');
      }
      setDeactivateRequest(null);
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to deactivate record', 'error');
    } finally {
      setDeactivating(false);
    }
  };

  const handleAssignHqDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignBranchId || !assignHqDeptId) return;
    setSubmitting(true);
    try {
      await globalApi.assignHqDepartmentToBranch({
        branch_id: Number(assignBranchId),
        department_id: Number(assignHqDeptId),
        local_consultation_fee: Number(assignLocalFee) || 500,
        is_specialized: 'Y',
        is_active: 'Y',
      });
      notify('Assigned core department to branch', 'success');
      setCreateModal(null);
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to assign department', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignHqDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignBranchId || !assignHqDocId) return;
    setSubmitting(true);
    try {
      await globalApi.assignHqDoctorToBranch({
        branch_id: Number(assignBranchId),
        doctor_id: Number(assignHqDocId),
        local_consultation_fee: Number(assignLocalFee) || 500,
        is_primary_branch: assignPrimary,
        is_active: 'Y',
      });
      notify('Assigned core doctor to branch', 'success');
      setCreateModal(null);
      await loadData();
    } catch (e2) {
      notify(e2 instanceof Error ? e2.message : 'Unable to assign doctor', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredCountries = useMemo(
    () =>
      countries.filter(
        (c) =>
          !q ||
          c.country_name.toLowerCase().includes(q) ||
          c.country_code.toLowerCase().includes(q) ||
          c.currency_code.toLowerCase().includes(q),
      ),
    [countries, q],
  );
  const filteredStates = useMemo(
    () =>
      filterStatesByCountry(states, filterCountryId).filter(
        (s) =>
          !q ||
          s.state_name.toLowerCase().includes(q) ||
          s.state_code.toLowerCase().includes(q) ||
          (s.country_name || '').toLowerCase().includes(q),
      ),
    [states, filterCountryId, q],
  );
  const filteredCities = useMemo(
    () =>
      filterCitiesByStateOrCountry(cities, {
        countryId: filterCountryId,
        stateId: filterStateId,
      }).filter(
        (ct) =>
          !q ||
          ct.city_name.toLowerCase().includes(q) ||
          ct.city_code.toLowerCase().includes(q) ||
          (ct.state_name || '').toLowerCase().includes(q),
      ),
    [cities, filterCountryId, filterStateId, q],
  );
  const filteredBranches = useMemo(
    () =>
      filterBranchesByHierarchy(branches, {
        countryId: filterCountryId,
        stateId: filterStateId,
        search: q,
      }),
    [branches, filterCountryId, filterStateId, q],
  );
  const filteredGlobalDepts = useMemo(
    () =>
      globalDepartments.filter((d) => {
        if (d.is_active === 'N') return false;
        if (filterBranchId !== 'ALL' && String(d.branch_id) !== filterBranchId) return false;
        if (!q) return true;
        return (
          d.department_name.toLowerCase().includes(q) ||
          d.department_code.toLowerCase().includes(q) ||
          (d.branch_name || '').toLowerCase().includes(q)
        );
      }),
    [globalDepartments, filterBranchId, q],
  );
  const filteredGlobalCtypes = useMemo(
    () =>
      filterGlobalConsultationTypes(globalConsultationTypes, {
        branchId: filterBranchId,
        search: q,
      }),
    [globalConsultationTypes, filterBranchId, q],
  );
  const filteredGlobalDocs = useMemo(
    () =>
      globalDoctors.filter((doc) => {
        if (doc.is_active === 'N') return false;
        if (filterBranchId !== 'ALL' && String(doc.branch_id) !== filterBranchId) return false;
        if (!q) return true;
        return (
          `${doc.first_name} ${doc.last_name}`.toLowerCase().includes(q) ||
          (doc.department_name || '').toLowerCase().includes(q) ||
          (doc.specialization || '').toLowerCase().includes(q) ||
          (doc.branch_name || '').toLowerCase().includes(q)
        );
      }),
    [globalDoctors, filterBranchId, q],
  );
  const filteredBranchAdmins = useMemo(
    () =>
      branchAdmins.filter((adm) => {
        if (filterBranchId !== 'ALL' && String(adm.branch_id) !== filterBranchId) return false;
        if (!q) return true;
        return (
          adm.full_name.toLowerCase().includes(q) ||
          adm.portal_email.toLowerCase().includes(q) ||
          (adm.branch_name || '').toLowerCase().includes(q) ||
          (adm.branch_code || '').toLowerCase().includes(q)
        );
      }),
    [branchAdmins, filterBranchId, q],
  );

  if (!hasManagementAccess) {
    return (
      <div className="rounded-xl border border-amber-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">Branch Governance Access Required</h2>
        <p className="mt-1 text-sm text-slate-600">
          Global expansion is managed by the Super Admin, and branch-level setup is limited to assigned Branch Administrators.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('global-network')}
          className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
        >
          Open Global Network Explorer
        </button>
      </div>
    );
  }

  if (loading && !network) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="space-y-6">
      {/* Super Admin Global Expansion Header */}
      <section className="relative overflow-hidden rounded-2xl border border-teal-200/80 bg-gradient-to-r from-teal-50 via-teal-50/40 to-white p-5 shadow-[0_4px_20px_-6px_rgba(13,148,136,0.12)] sm:p-6">
        <Globe2
          className="pointer-events-none absolute -bottom-5 -right-3 h-36 w-36 text-teal-700/[0.06]"
          aria-hidden="true"
        />
        <div
          className={`relative flex flex-col gap-4 ${
            isSuperAdmin ? '' : 'lg:flex-row lg:items-center lg:justify-between'
          }`}
        >
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              {isSuperAdmin
                ? 'Global Expansion & Branch Governance'
                : `Branch Clinical Setup — ${assignedBranchObj?.branch_name || user?.branch_name || 'Assigned Branch'}`}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {isSuperAdmin
                ? 'Provision new countries, states, cities, hospital branches, branch-distinct clinical departments, and specialist doctors inside the isolated GBR sidecar layer.'
                : 'Manage clinical departments and specialist doctors exclusively within your assigned CarePulse hospital branch. Cross-branch and geography mutations require Super Admin.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => openModalWithDefaults('country')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>Add Country</span>
                </button>
                <button
                  type="button"
                  onClick={() => openModalWithDefaults('state')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>Add State</span>
                </button>
                <button
                  type="button"
                  onClick={() => openModalWithDefaults('city')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>Add City</span>
                </button>
                <button
                  type="button"
                  onClick={() => openModalWithDefaults('branch')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Branch</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => openModalWithDefaults('department')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Department</span>
            </button>
            <button
              type="button"
              onClick={() => openModalWithDefaults('consultation-type')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Consultation Type</span>
            </button>
            <button
              type="button"
              onClick={() => openModalWithDefaults('doctor')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Doctor</span>
            </button>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => openModalWithDefaults('branch-admin')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                <span>Assign Branch Admin</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Entity Count Cards */}
      <div
        className={`grid grid-cols-2 gap-3 ${
          isSuperAdmin ? 'sm:grid-cols-4 lg:grid-cols-8' : 'sm:grid-cols-3'
        }`}
      >
        {[
          ...(isSuperAdmin
            ? [
                { tab: 'countries' as const, label: 'Countries', count: countries.length, icon: Globe2 },
                { tab: 'states' as const, label: 'States / Regions', count: states.length, icon: MapPin },
                { tab: 'cities' as const, label: 'Cities', count: cities.length, icon: Building2 },
                { tab: 'branches' as const, label: 'Hospital Branches', count: branches.length, icon: Hospital },
              ]
            : []),
          { tab: 'departments' as const, label: 'Branch Depts', count: filteredGlobalDepts.length, icon: Building2 },
          { tab: 'consultation-types' as const, label: 'Consultation Types', count: filteredGlobalCtypes.length, icon: Activity },
          { tab: 'doctors' as const, label: 'Branch Doctors', count: filteredGlobalDocs.length, icon: Stethoscope },
          ...(isSuperAdmin
            ? [{ tab: 'branch-admins' as const, label: 'Branch Admins', count: filteredBranchAdmins.length, icon: ShieldCheck }]
            : []),
        ].map((item) => {
          const Icon = item.icon;
          const isCurrent = activeTab === item.tab;
          return (
            <button
              key={item.tab}
              type="button"
              onClick={() => setActiveTab(item.tab)}
              className={`rounded-xl border p-4 text-left transition-all ${
                isCurrent
                  ? 'border-teal-700 bg-teal-50/50 ring-1 ring-teal-700/20'
                  : 'border-slate-200 bg-white hover:border-teal-300'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>{item.label}</span>
                <Icon className="h-4 w-4 text-teal-700" aria-hidden="true" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {item.count}
              </p>
            </button>
          );
        })}
      </div>

      {/* Tabs + Search / Filter Toolbar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              (isSuperAdmin
                ? [
                    ['countries', 'Countries'],
                    ['states', 'States'],
                    ['cities', 'Cities'],
                    ['branches', 'Branches'],
                    ['departments', 'Branch Depts'],
                    ['consultation-types', 'Consultation Types'],
                    ['doctors', 'Branch Doctors'],
                    ['branch-admins', 'Branch Admins'],
                  ]
                : [
                    ['departments', 'Branch Depts'],
                    ['consultation-types', 'Consultation Types'],
                    ['doctors', 'Branch Doctors'],
                  ]) as Array<[ManagementTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === key
                    ? 'bg-white text-teal-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && (activeTab === 'states' || activeTab === 'cities' || activeTab === 'branches') && (
              <select
                aria-label="Filter by country"
                value={filterCountryId}
                onChange={(e) => {
                  setFilterCountryId(e.target.value);
                  setFilterStateId('ALL');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="ALL">All Countries</option>
                {countries.map((c) => (
                  <option key={c.country_id} value={String(c.country_id)}>
                    {c.country_name}
                  </option>
                ))}
              </select>
            )}
            {isSuperAdmin && (activeTab === 'cities' || activeTab === 'branches') && (
              <select
                aria-label="Filter by state"
                value={filterStateId}
                onChange={(e) => setFilterStateId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="ALL">All States</option>
                {filterStatesByCountry(states, filterCountryId).map((s) => (
                  <option key={s.state_id} value={String(s.state_id)}>
                    {s.state_name}
                  </option>
                ))}
              </select>
            )}
            {(activeTab === 'departments' ||
              activeTab === 'consultation-types' ||
              activeTab === 'doctors' ||
              activeTab === 'branch-admins') && (
              <select
                aria-label="Filter by branch"
                value={filterBranchId}
                disabled={isBranchAdmin}
                onChange={(e) => setFilterBranchId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-700"
              >
                {isSuperAdmin && <option value="ALL">All Branches</option>}
                {manageableBranches.map((b) => (
                  <option key={b.branch_id} value={String(b.branch_id)}>
                    {b.branch_name} ({b.branch_code})
                  </option>
                ))}
              </select>
            )}
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter list..."
                className="rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </section>

      {/* Active Tab Content */}
      {activeTab === 'countries' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Countries ({filteredCountries.length})
            </h3>
            <button
              type="button"
              onClick={() => openModalWithDefaults('country')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Country</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Country</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Currency</th>
                  <th className="px-4 py-3">Dial Code</th>
                  <th className="px-4 py-3">Default Timezone</th>
                  <th className="px-4 py-3 text-right">FX Rate to INR</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredCountries.map((c) => (
                  <tr key={c.country_id} className="hover:bg-teal-50/35">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={getCountryVisual(c.country_code).src}
                          alt={c.country_name}
                          referrerPolicy="no-referrer"
                          className="h-9 w-12 rounded-md object-cover border border-slate-200"
                        />
                        <span className="font-semibold text-slate-900">{c.country_name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700">
                      {c.country_code}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-800">
                      {c.currency_code} ({c.currency_symbol})
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {c.phone_dial_code}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {c.default_timezone}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-teal-800">
                      {c.fx_rate_to_inr}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditCountry(c)}
                          aria-label={`Edit ${c.country_name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeactivateRequest({ kind: 'country', item: c })}
                          aria-label={`Deactivate ${c.country_name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Deactivate</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'states' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              States &amp; Regions ({filteredStates.length})
            </h3>
            <button
              type="button"
              onClick={() => openModalWithDefaults('state')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add State</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">State / Region</th>
                  <th className="px-4 py-3">State Code</th>
                  <th className="px-4 py-3">Country</th>
                  <th className="px-4 py-3 text-right">Cities</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredStates.map((s) => (
                  <tr key={s.state_id} className="hover:bg-teal-50/35">
                    <td className="px-4 py-3 font-semibold text-slate-900">{s.state_name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{s.state_code}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {s.country_name} ({s.country_code})
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700">
                      {cities.filter((ct) => Number(ct.state_id) === Number(s.state_id)).length}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditState(s)}
                          aria-label={`Edit ${s.state_name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeactivateRequest({ kind: 'state', item: s })}
                          aria-label={`Deactivate ${s.state_name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Deactivate</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'cities' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Cities ({filteredCities.length})
            </h3>
            <button
              type="button"
              onClick={() => openModalWithDefaults('city')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add City</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">City</th>
                  <th className="px-4 py-3">City Code</th>
                  <th className="px-4 py-3">State / Region</th>
                  <th className="px-4 py-3">Country</th>
                  <th className="px-4 py-3">Timezone</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCities.map((ct) => (
                  <tr key={ct.city_id} className="hover:bg-teal-50/35">
                    <td className="px-4 py-3 font-semibold text-slate-900">{ct.city_name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{ct.city_code}</td>
                    <td className="px-4 py-3 text-slate-700">{ct.state_name}</td>
                    <td className="px-4 py-3 text-slate-700">{ct.country_code}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {ct.timezone_iana}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditCity(ct)}
                          aria-label={`Edit ${ct.city_name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeactivateRequest({ kind: 'city', item: ct })}
                          aria-label={`Deactivate ${ct.city_name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Deactivate</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'branches' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Hospital Branches ({filteredBranches.length})
            </h3>
            <button
              type="button"
              onClick={() => openModalWithDefaults('branch')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Branch</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Hospital Branch</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Tier &amp; Capacity</th>
                  <th className="px-4 py-3">Currency / TZ</th>
                  <th className="px-4 py-3 text-right">Depts / Doctors</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredBranches.map((b) => {
                  const globalDeptCnt = globalDepartments.filter(
                    (d) => d.branch_id === b.branch_id,
                  ).length;
                  const globalDocCnt = globalDoctors.filter((d) => d.branch_id === b.branch_id).length;
                  const deptCnt =
                    globalDeptCnt > 0
                      ? globalDeptCnt
                      : b.is_headquarters === 'Y'
                        ? coreDepts.length
                        : 0;
                  const docCnt =
                    globalDocCnt > 0
                      ? globalDocCnt
                      : b.is_headquarters === 'Y'
                        ? coreDoctors.length
                        : 0;
                  return (
                    <tr key={b.branch_id} className="hover:bg-teal-50/35">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={getCountryVisual(b.country_code).src}
                            alt={b.branch_name}
                            referrerPolicy="no-referrer"
                            className="h-10 w-14 rounded-md object-cover border border-slate-200"
                          />
                          <div>
                            <p className="font-semibold text-slate-900">{b.branch_name}</p>
                            <p className="font-mono text-xs text-slate-500">{b.branch_code}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {b.city}
                        {b.state_name ? `, ${b.state_name}` : ''} · {b.country_name}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {BRANCH_TIER_LABELS[b.branch_tier || 'CITY_CLINIC']} ·{' '}
                        <span className="font-mono">{b.bed_capacity ?? 40} beds</span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {b.currency_code} · {b.timezone_iana}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-teal-800 whitespace-nowrap">
                        {deptCnt} depts · {docCnt} docs
                        {b.is_headquarters === 'Y' && globalDeptCnt === 0 ? ' (HQ)' : ''}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditBranch(b)}
                            aria-label={`Edit ${b.branch_name}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          {b.is_headquarters !== 'Y' && (
                            <button
                              type="button"
                              onClick={() => setDeactivateRequest({ kind: 'branch', item: b })}
                              aria-label={`Deactivate ${b.branch_name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>Deactivate</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'departments' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Branch-Distinct Departments ({filteredGlobalDepts.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => openModalWithDefaults('assign-hq-dept')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Link2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>Assign HQ Dept</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openModalWithDefaults('department')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Branch Department</span>
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Hospital Branch</th>
                  <th className="px-4 py-3 text-right">Local Fee</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredGlobalDepts.map((d) => {
                  const canMutateRow = canAdminMutateBranch({
                    actorRole: user?.role,
                    actorBranchId: user?.branch_id,
                    targetBranchId: d.branch_id,
                  });
                  return (
                    <tr key={d.global_dept_id} className="hover:bg-teal-50/35">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{d.department_name}</p>
                        {d.description && (
                          <p className="text-xs text-slate-500 line-clamp-1">{d.description}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {d.department_code}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {d.branch_name} ({d.city})
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-teal-800">
                        {d.local_consultation_fee != null
                          ? formatGlobalCurrency(d.local_consultation_fee, d.currency_code || 'INR')
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canMutateRow ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditDepartment(d)}
                              aria-label={`Edit ${d.department_name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeactivateRequest({ kind: 'department', item: d })}
                              aria-label={`Deactivate ${d.department_name}`}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>Deactivate</span>
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-500">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            <span>View Only</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'consultation-types' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Branch Consultation Types ({filteredGlobalCtypes.length})
            </h3>
            <button
              type="button"
              onClick={() => openModalWithDefaults('consultation-type')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Consultation Type</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Consultation Type</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Hospital Branch</th>
                  <th className="px-4 py-3 text-right">Duration</th>
                  <th className="px-4 py-3 text-right">Local Fee</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredGlobalCtypes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                      No active consultation types match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredGlobalCtypes.map((ct) => {
                    const canMutateRow = canAdminMutateBranch({
                      actorRole: user?.role,
                      actorBranchId: user?.branch_id,
                      targetBranchId: ct.branch_id,
                    });
                    return (
                      <tr key={ct.global_ctype_id} className="hover:bg-teal-50/35">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{ct.consultation_type_name}</p>
                          {ct.description && (
                            <p className="text-xs text-slate-500 line-clamp-1">{ct.description}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {ct.department_name || `Dept #${ct.global_dept_id || '—'}`}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {ct.branch_name || `Branch #${ct.branch_id}`}{' '}
                          {ct.branch_code ? `(${ct.branch_code})` : ''}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-700">
                          {ct.duration_mins} min
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-teal-800">
                          {formatGlobalCurrency(ct.local_consultation_fee, ct.currency_code || 'INR')}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {canMutateRow ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditConsultationType(ct)}
                                aria-label={`Edit ${ct.consultation_type_name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3 w-3" aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeactivateRequest({ kind: 'consultation-type', item: ct })
                                }
                                aria-label={`Deactivate ${ct.consultation_type_name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                                <span>Deactivate</span>
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-500">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              <span>View Only</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'doctors' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Branch-Distinct Specialists ({filteredGlobalDocs.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => openModalWithDefaults('assign-hq-doc')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Link2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span>Assign HQ Doctor</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openModalWithDefaults('doctor')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Branch Doctor</span>
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Doctor</th>
                  <th className="px-4 py-3">Department &amp; Specialization</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Telehealth</th>
                  <th className="px-4 py-3 text-right">Local Fee</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredGlobalDocs.map((doc) => {
                  const fullName = `Dr. ${doc.first_name} ${doc.last_name}`;
                  const emailSlug = [
                    String(doc.first_name || '').replace(/^dr\.?\s*/i, '').trim(),
                    String(doc.last_name || '').trim(),
                  ]
                    .filter(Boolean)
                    .join('.')
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '.')
                    .replace(/^\.+|\.+$/g, '');
                  const portalEmail = `${emailSlug || 'doctor'}@hospital.com`;
                  const canMutateRow = canAdminMutateBranch({
                    actorRole: user?.role,
                    actorBranchId: user?.branch_id,
                    targetBranchId: doc.branch_id,
                  });
                  return (
                    <tr key={doc.global_doctor_id} className="hover:bg-teal-50/35">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <PersonAvatar name={fullName} size="xs" />
                          <div>
                            <p className="font-semibold text-slate-900">{fullName}</p>
                            <p className="font-mono text-[11px] text-slate-500">{portalEmail}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <p className="font-medium text-slate-900">{doc.department_name}</p>
                        <p className="text-slate-500">{doc.specialization || 'Consultant'}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {doc.branch_name} ({doc.city})
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {doc.tele_consult_flag === 'Y' ? 'Video & In-Person' : 'In-Person Only'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-teal-800">
                        {formatGlobalCurrency(doc.local_consultation_fee, doc.currency_code)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canMutateRow ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditDoctor(doc)}
                              aria-label={`Edit ${fullName}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeactivateRequest({ kind: 'doctor', item: doc })}
                              aria-label={`Deactivate ${fullName}`}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>Deactivate</span>
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-500">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            <span>View Only</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {isSuperAdmin && activeTab === 'branch-admins' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Branch Administrators Directory ({filteredBranchAdmins.length})
              </h3>
              <p className="text-xs text-slate-500">
                Each Branch Admin is strictly scoped to adding departments, consultation types, and doctors in their assigned branch only.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openModalWithDefaults('branch-admin')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Assign Branch Admin</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Administrator</th>
                  <th className="px-4 py-3">Assigned Branch</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBranchAdmins.map((adm) => (
                  <tr
                    key={`${adm.branch_admin_id}-${adm.portal_email}`}
                    className="hover:bg-teal-50/35"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <PersonAvatar name={adm.full_name} size="xs" />
                        <div>
                          <p className="font-semibold text-slate-900">{adm.full_name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{adm.portal_email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <p className="font-medium text-slate-900">
                        {adm.branch_name || `Branch #${adm.branch_id}`}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {adm.branch_code || `BR-${adm.branch_id}`} · {adm.country_name || adm.city || 'Global'}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {adm.phone_number || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusIndicator status={adm.portal_status || 'ACTIVE'} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditBranchAdmin(adm)}
                          aria-label={`Edit ${adm.full_name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        {adm.portal_status !== 'INACTIVE' && (
                          <button
                            type="button"
                            onClick={() => setDeactivateRequest({ kind: 'branch-admin', item: adm })}
                            aria-label={`Deactivate ${adm.full_name}`}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>Deactivate</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal: Add / Edit Country */}
      <Modal
        open={createModal === 'country'}
        onClose={() => {
          setCreateModal(null);
          setEditingCountry(null);
        }}
        title={editingCountry ? 'Edit Country Configuration' : 'Add Country to Global CarePulse'}
      >
        <form onSubmit={handleSubmitCountry} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Country Code</label>
              <input
                required
                disabled={Boolean(editingCountry)}
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                placeholder="JP, DE, AU"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Country Name</label>
              <input
                required
                value={countryName}
                onChange={(e) => setCountryName(e.target.value)}
                placeholder="Japan"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Currency Code</label>
              <input
                required
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value)}
                placeholder="JPY"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Symbol</label>
              <input
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                placeholder="¥"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Dial Code</label>
              <input
                value={dialCode}
                onChange={(e) => setDialCode(e.target.value)}
                placeholder="+81"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Default Timezone</label>
              <input
                value={defaultTz}
                onChange={(e) => setDefaultTz(e.target.value)}
                placeholder="Asia/Tokyo"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">FX Rate to INR</label>
              <input
                type="number"
                step="0.0001"
                required
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateModal(null);
                setEditingCountry(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingCountry ? 'Update Country' : 'Save Country'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Add / Edit State */}
      <Modal
        open={createModal === 'state'}
        onClose={() => {
          setCreateModal(null);
          setEditingState(null);
        }}
        title={editingState ? 'Edit State / Region' : 'Add State / Region'}
      >
        <form onSubmit={handleSubmitState} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Country</label>
            <select
              value={stCountryId}
              disabled={Boolean(editingState)}
              onChange={(e) => setStCountryId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-600"
            >
              {countries.map((c) => (
                <option key={c.country_id} value={String(c.country_id)}>
                  {c.country_name} ({c.country_code})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">State Code</label>
              <input
                required
                disabled={Boolean(editingState)}
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
                placeholder="TG, KL, TX"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">State / Region Name</label>
              <input
                required
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="Telangana"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateModal(null);
                setEditingState(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingState ? 'Update State' : 'Save State'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Add / Edit City */}
      <Modal
        open={createModal === 'city'}
        onClose={() => {
          setCreateModal(null);
          setEditingCity(null);
        }}
        title={editingCity ? 'Edit City' : 'Add City'}
      >
        <form onSubmit={handleSubmitCity} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Country</label>
              <select
                value={ctCountryId}
                disabled={Boolean(editingCity)}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCtCountryId(cid);
                  const firstSt = filterStatesByCountry(states, cid)[0];
                  setCtStateId(firstSt ? String(firstSt.state_id) : '');
                  const cObj = countries.find((c) => String(c.country_id) === cid);
                  if (cObj) setCityTz(cObj.default_timezone);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-600"
              >
                {countries.map((c) => (
                  <option key={c.country_id} value={String(c.country_id)}>
                    {c.country_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">State / Region</label>
              <select
                value={ctStateId}
                disabled={Boolean(editingCity)}
                onChange={(e) => setCtStateId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-600"
              >
                {filterStatesByCountry(states, ctCountryId).map((s) => (
                  <option key={s.state_id} value={String(s.state_id)}>
                    {s.state_name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">City Code</label>
              <input
                required
                disabled={Boolean(editingCity)}
                value={cityCode}
                onChange={(e) => setCityCode(e.target.value)}
                placeholder="HYD"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">City Name</label>
              <input
                required
                value={cityName}
                onChange={(e) => setCityName(e.target.value)}
                placeholder="Hyderabad"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">IANA Timezone</label>
              <input
                value={cityTz}
                onChange={(e) => setCityTz(e.target.value)}
                placeholder="Asia/Kolkata"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateModal(null);
                setEditingCity(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingCity ? 'Update City' : 'Save City'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Add / Edit Hospital Branch */}
      <Modal
        open={createModal === 'branch'}
        onClose={() => {
          setCreateModal(null);
          setEditingBranch(null);
        }}
        title={editingBranch ? 'Edit Hospital Branch' : 'Commission New Hospital Branch'}
        maxWidth="xl"
      >
        <form onSubmit={handleSubmitBranch} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Country</label>
              <select
                value={brCountryId}
                disabled={Boolean(editingBranch)}
                onChange={(e) => {
                  const cid = e.target.value;
                  setBrCountryId(cid);
                  const nextStates = filterStatesByCountry(states, cid);
                  const sid = nextStates[0] ? String(nextStates[0].state_id) : '';
                  setBrStateId(sid);
                  const nextCities = filterCitiesByStateOrCountry(cities, { countryId: cid, stateId: sid });
                  const ctid = nextCities[0] ? String(nextCities[0].city_id) : '';
                  setBrCityId(ctid);
                  const cObj = countries.find((c) => String(c.country_id) === cid);
                  if (cObj) {
                    setBrCurrency(cObj.currency_code);
                    setBrTz(nextCities[0]?.timezone_iana || cObj.default_timezone);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-600"
              >
                {countries.map((c) => (
                  <option key={c.country_id} value={String(c.country_id)}>
                    {c.country_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">State / Region</label>
              <select
                value={brStateId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setBrStateId(sid);
                  const nextCities = filterCitiesByStateOrCountry(cities, {
                    countryId: brCountryId,
                    stateId: sid,
                  });
                  setBrCityId(nextCities[0] ? String(nextCities[0].city_id) : '');
                  if (nextCities[0]) setBrTz(nextCities[0].timezone_iana);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {filterStatesByCountry(states, brCountryId).map((s) => (
                  <option key={s.state_id} value={String(s.state_id)}>
                    {s.state_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">City</label>
              <select
                value={brCityId}
                onChange={(e) => {
                  const ctid = e.target.value;
                  setBrCityId(ctid);
                  const ctObj = cities.find((c) => String(c.city_id) === ctid);
                  if (ctObj) setBrTz(ctObj.timezone_iana);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {filterCitiesByStateOrCountry(cities, {
                  countryId: brCountryId,
                  stateId: brStateId,
                }).map((ct) => (
                  <option key={ct.city_id} value={String(ct.city_id)}>
                    {ct.city_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Branch Code</label>
              <input
                required
                disabled={Boolean(editingBranch)}
                value={brCode}
                onChange={(e) => setBrCode(e.target.value)}
                placeholder="IN-BLR-JAY"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">Branch Name</label>
              <input
                required
                value={brName}
                onChange={(e) => setBrName(e.target.value)}
                placeholder="CarePulse Bengaluru Jayanagar"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">Street Address</label>
              <input
                value={brAddress}
                onChange={(e) => setBrAddress(e.target.value)}
                placeholder="11th Main Road, 4th Block"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Postal Code</label>
              <input
                value={brPostal}
                onChange={(e) => setBrPostal(e.target.value)}
                placeholder="560011"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Tier</label>
              <select
                value={brTier}
                onChange={(e) =>
                  setBrTier(e.target.value as 'FLAGSHIP_HQ' | 'REGIONAL_HUB' | 'CITY_CLINIC')
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="CITY_CLINIC">City Clinic</option>
                <option value="REGIONAL_HUB">Regional Hub</option>
                <option value="FLAGSHIP_HQ">Flagship HQ</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Bed Capacity</label>
              <input
                type="number"
                value={brBeds}
                onChange={(e) => setBrBeds(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Currency</label>
              <input
                value={brCurrency}
                onChange={(e) => setBrCurrency(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Timezone</label>
              <input
                value={brTz}
                onChange={(e) => setBrTz(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Phone</label>
              <input
                value={brPhone}
                onChange={(e) => setBrPhone(e.target.value)}
                placeholder="+91-80-4000-1500"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Branch Email</label>
              <input
                type="email"
                value={brEmail}
                onChange={(e) => setBrEmail(e.target.value)}
                placeholder="branch@carepulse.global"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={brEmergency === 'Y'}
                onChange={(e) => setBrEmergency(e.target.checked ? 'Y' : 'N')}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>24x7 Emergency Unit</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={brTelehealth === 'Y'}
                onChange={(e) => setBrTelehealth(e.target.checked ? 'Y' : 'N')}
                className="h-4 w-4 rounded border-slate-300 text-teal-700"
              />
              <span>Telehealth Enabled</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateModal(null);
                setEditingBranch(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting
                ? 'Saving...'
                : editingBranch
                  ? 'Save Branch'
                  : 'Create Branch'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Add / Edit Branch Department */}
      <Modal
        open={createModal === 'department'}
        onClose={() => {
          setCreateModal(null);
          setEditingDept(null);
        }}
        title={editingDept ? 'Edit Branch Department' : 'Add Branch-Distinct Department'}
      >
        <form onSubmit={handleSubmitDept} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Hospital Branch</label>
            <select
              value={deptBranchId}
              disabled={isBranchAdmin || Boolean(editingDept)}
              onChange={(e) => setDeptBranchId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-700"
            >
              {manageableBranches.map((b) => (
                <option key={b.branch_id} value={String(b.branch_id)}>
                  {b.branch_name} ({b.currency_code})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Dept Code</label>
              <input
                required
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value)}
                placeholder="NEUR"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-700">Department Name</label>
              <input
                required
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="Interventional Neurology"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Local Consultation Fee
              </label>
              <input
                type="number"
                step="0.01"
                value={deptFee}
                onChange={(e) => setDeptFee(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={deptSpecialized === 'Y'}
                  onChange={(e) => setDeptSpecialized(e.target.checked ? 'Y' : 'N')}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>Specialized Center</span>
              </label>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Description</label>
            <textarea
              rows={2}
              value={deptDesc}
              onChange={(e) => setDeptDesc(e.target.value)}
              placeholder="Clinical focus & diagnostic services"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateModal(null);
                setEditingDept(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingDept ? 'Save Department' : 'Add Department'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Add / Edit Branch Consultation Type */}
      <Modal
        open={createModal === 'consultation-type'}
        onClose={() => {
          setCreateModal(null);
          setEditingCtype(null);
        }}
        title={editingCtype ? 'Edit Consultation Type' : 'Add Branch Consultation Type'}
      >
        <form onSubmit={handleSubmitConsultationType} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Hospital Branch</label>
              <select
                value={ctypeBranchId}
                disabled={isBranchAdmin || Boolean(editingCtype)}
                onChange={(e) => {
                  const bid = e.target.value;
                  setCtypeBranchId(bid);
                  const bDepts = getBranchDepartments(globalDepartments, Number(bid));
                  setCtypeDeptId(bDepts[0] ? String(bDepts[0].global_dept_id) : '');
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-700"
              >
                {manageableBranches.map((b) => (
                  <option key={b.branch_id} value={String(b.branch_id)}>
                    {b.branch_name} ({b.currency_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Branch Department
              </label>
              <select
                value={ctypeDeptId}
                onChange={(e) => setCtypeDeptId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {getBranchDepartments(globalDepartments, Number(ctypeBranchId)).length === 0 ? (
                  <option value="">Add a department to this branch first</option>
                ) : (
                  getBranchDepartments(globalDepartments, Number(ctypeBranchId)).map((d) => (
                    <option key={d.global_dept_id} value={String(d.global_dept_id)}>
                      {d.department_name} ({d.department_code})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Consultation Type Name
            </label>
            <input
              required
              value={ctypeName}
              onChange={(e) => setCtypeName(e.target.value)}
              placeholder="e.g., Executive Cardiac Screening"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Duration (mins)</label>
              <input
                type="number"
                min="5"
                max="240"
                required
                value={ctypeDuration}
                onChange={(e) => setCtypeDuration(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Local Fee</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={ctypeFee}
                onChange={(e) => setCtypeFee(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Description</label>
            <textarea
              rows={2}
              value={ctypeDesc}
              onChange={(e) => setCtypeDesc(e.target.value)}
              placeholder="Visit scope, follow-up eligibility, or diagnostic inclusion"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateModal(null);
                setEditingCtype(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting
                ? 'Saving...'
                : editingCtype
                  ? 'Save Consultation Type'
                  : 'Add Consultation Type'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Add / Edit Branch Doctor */}
      <Modal
        open={createModal === 'doctor'}
        onClose={() => {
          setCreateModal(null);
          setEditingDoc(null);
        }}
        title={editingDoc ? 'Edit Branch Specialist Doctor' : 'Add Branch Specialist Doctor'}
      >
        <form onSubmit={handleSubmitDoctor} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Hospital Branch</label>
              <select
                value={docBranchId}
                disabled={isBranchAdmin || Boolean(editingDoc)}
                onChange={(e) => {
                  const bid = e.target.value;
                  setDocBranchId(bid);
                  const bDepts = getBranchDepartments(globalDepartments, Number(bid));
                  setDocDeptId(bDepts[0] ? String(bDepts[0].global_dept_id) : '');
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-700"
              >
                {manageableBranches.map((b) => (
                  <option key={b.branch_id} value={String(b.branch_id)}>
                    {b.branch_name} ({b.currency_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Branch Department
              </label>
              <select
                value={docDeptId}
                onChange={(e) => setDocDeptId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {getBranchDepartments(globalDepartments, Number(docBranchId)).length === 0 ? (
                  <option value="">Add a department to this branch first</option>
                ) : (
                  getBranchDepartments(globalDepartments, Number(docBranchId)).map((d) => (
                    <option key={d.global_dept_id} value={String(d.global_dept_id)}>
                      {d.department_name} ({d.department_code})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">First Name</label>
              <input
                required
                value={docFirstName}
                onChange={(e) => setDocFirstName(e.target.value)}
                placeholder="Arjun"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Last Name</label>
              <input
                required
                value={docLastName}
                onChange={(e) => setDocLastName(e.target.value)}
                placeholder="Nair"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Specialization</label>
              <input
                value={docSpec}
                onChange={(e) => setDocSpec(e.target.value)}
                placeholder="Interventional Cardiology"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Local Consultation Fee
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={docFee}
                onChange={(e) => setDocFee(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Employment Type</label>
              <select
                value={docEmployment}
                onChange={(e) => setDocEmployment(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="FULL_TIME">FULL_TIME</option>
                <option value="PART_TIME">PART_TIME</option>
                <option value="VISITING">VISITING</option>
              </select>
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={docTele === 'Y'}
                  onChange={(e) => setDocTele(e.target.checked ? 'Y' : 'N')}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>Supports Tele-Consultation</span>
              </label>
            </div>
          </div>

          {!editingDoc && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Portal Login Email (auto-generated if blank)
                </label>
                <input
                  type="email"
                  value={docLoginEmail}
                  onChange={(e) => setDocLoginEmail(e.target.value)}
                  placeholder="doctor.name@hospital.com"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Initial Portal Password
                </label>
                <input
                  type="password"
                  value={docInitPassword}
                  onChange={(e) => setDocInitPassword(e.target.value)}
                  placeholder="Doctor@123"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateModal(null);
                setEditingDoc(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : editingDoc ? 'Save Doctor' : 'Add Branch Doctor'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Assign / Edit Branch Administrator (SUPER_ADMIN only) */}
      <Modal
        open={createModal === 'branch-admin'}
        onClose={() => {
          setCreateModal(null);
          setEditingAdmin(null);
        }}
        title={editingAdmin ? 'Edit / Reassign Branch Administrator' : 'Assign Branch Administrator'}
      >
        <form onSubmit={handleSubmitBranchAdmin} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Assigned Hospital Branch</label>
            <select
              value={adminBranchId}
              onChange={(e) => setAdminBranchId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {branches.map((b) => (
                <option key={b.branch_id} value={String(b.branch_id)}>
                  {b.branch_name} ({b.branch_code} · {b.country_name})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Administrator Full Name</label>
              <input
                required
                value={adminFullName}
                onChange={(e) => setAdminFullName(e.target.value)}
                placeholder="e.g., Meera Krishnan"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Portal Email ID</label>
              <input
                type="email"
                required
                disabled={Boolean(editingAdmin)}
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin.branch@hospital.com"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Phone Number</label>
              <input
                value={adminPhone}
                onChange={(e) => setAdminPhone(e.target.value)}
                placeholder="+91-80-4100-2200"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {editingAdmin ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700">Portal Status</label>
                <select
                  value={adminStatus}
                  onChange={(e) =>
                    setAdminStatus(e.target.value as 'ACTIVE' | 'INACTIVE' | 'SUSPENDED')
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="INACTIVE">INACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700">Initial Password</label>
                <input
                  type="password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateModal(null);
                setEditingAdmin(null);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting
                ? 'Saving...'
                : editingAdmin
                  ? 'Save Assignment'
                  : 'Assign Branch Admin'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Assign HQ Department to Branch */}
      <Modal
        open={createModal === 'assign-hq-dept'}
        onClose={() => setCreateModal(null)}
        title="Assign Core HQ Department to Branch"
      >
        <form onSubmit={handleAssignHqDept} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Branch</label>
            <select
              value={assignBranchId}
              onChange={(e) => setAssignBranchId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {branches.map((b) => (
                <option key={b.branch_id} value={String(b.branch_id)}>
                  {b.branch_name} ({b.currency_code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Core Department</label>
            <select
              value={assignHqDeptId}
              onChange={(e) => setAssignHqDeptId(e.target.value)}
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
            <label className="block text-xs font-semibold text-slate-700">Local Fee Override</label>
            <input
              type="number"
              step="0.01"
              value={assignLocalFee}
              onChange={(e) => setAssignLocalFee(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateModal(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Assigning...' : 'Assign Department'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Assign HQ Doctor to Branch */}
      <Modal
        open={createModal === 'assign-hq-doc'}
        onClose={() => setCreateModal(null)}
        title="Assign Core HQ Doctor to Branch"
      >
        <form onSubmit={handleAssignHqDoc} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Branch</label>
            <select
              value={assignBranchId}
              onChange={(e) => setAssignBranchId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {branches.map((b) => (
                <option key={b.branch_id} value={String(b.branch_id)}>
                  {b.branch_name} ({b.currency_code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Core Doctor</label>
            <select
              value={assignHqDocId}
              onChange={(e) => setAssignHqDocId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {coreDoctors.map((d) => (
                <option key={d.doctor_id} value={String(d.doctor_id)}>
                  Dr. {d.first_name} {d.last_name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Local Fee</label>
              <input
                type="number"
                step="0.01"
                value={assignLocalFee}
                onChange={(e) => setAssignLocalFee(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={assignPrimary === 'Y'}
                  onChange={(e) => setAssignPrimary(e.target.checked ? 'Y' : 'N')}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>Set as Primary Branch</span>
              </label>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateModal(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Assigning...' : 'Assign Doctor'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivateRequest)}
        title="Confirm Deactivation"
        description={
          deactivateRequest
            ? deactivateRequest.kind === 'country'
              ? `Deactivate country "${deactivateRequest.item.country_name}" (${deactivateRequest.item.country_code})?`
              : deactivateRequest.kind === 'state'
                ? `Deactivate state "${deactivateRequest.item.state_name}" (${deactivateRequest.item.state_code})?`
                : deactivateRequest.kind === 'city'
                  ? `Deactivate city "${deactivateRequest.item.city_name}" (${deactivateRequest.item.city_code})?`
                  : deactivateRequest.kind === 'branch'
                    ? `Deactivate hospital branch "${deactivateRequest.item.branch_name}" (${deactivateRequest.item.branch_code})?`
                    : deactivateRequest.kind === 'department'
                      ? `Deactivate department "${deactivateRequest.item.department_name}" in ${deactivateRequest.item.branch_name}?`
                      : deactivateRequest.kind === 'consultation-type'
                        ? `Deactivate consultation type "${deactivateRequest.item.consultation_type_name}" in ${deactivateRequest.item.branch_name}?`
                        : deactivateRequest.kind === 'doctor'
                          ? `Deactivate Dr. ${deactivateRequest.item.first_name} ${deactivateRequest.item.last_name} in ${deactivateRequest.item.branch_name}?`
                          : `Deactivate Branch Administrator ${deactivateRequest.item.full_name} (${deactivateRequest.item.portal_email})?`
            : ''
        }
        confirmLabel="Deactivate"
        tone="danger"
        busy={deactivating}
        onConfirm={handleConfirmDeactivate}
        onCancel={() => setDeactivateRequest(null)}
      />
    </div>
  );
}
