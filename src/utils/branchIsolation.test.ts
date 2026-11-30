import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_CANONICAL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSION_MATRIX,
  canActorModifyTargetUser,
  canAdminMutateBranch,
} from './rbac.ts';
import {
  reconcileBranchAdminsWithBranches,
  reconcileConsultationTypesWithBranches,
} from './globalBranch.ts';
import type {
  BranchAdminRecord,
  GlobalBranch,
  GlobalConsultationType,
} from '../types/opd.ts';

const SAMPLE_BRANCHES: GlobalBranch[] = [
  {
    branch_id: 2,
    country_id: 1,
    country_code: 'IN',
    country_name: 'India',
    state_id: 1,
    city_id: 1,
    branch_code: 'IN-BLR-HQ',
    branch_name: 'CarePulse Bengaluru Headquarters',
    city: 'Bengaluru',
    timezone_iana: 'Asia/Kolkata',
    currency_code: 'INR',
    is_headquarters: 'Y',
    is_active: 'Y',
  },
  {
    branch_id: 36,
    country_id: 1,
    country_code: 'IN',
    country_name: 'India',
    state_id: 1,
    city_id: 1,
    branch_code: 'IN-BLR-WF',
    branch_name: 'CarePulse Bengaluru Whitefield',
    city: 'Bengaluru',
    timezone_iana: 'Asia/Kolkata',
    currency_code: 'INR',
    is_headquarters: 'N',
    is_active: 'Y',
  },
  {
    branch_id: 30,
    country_id: 1,
    country_code: 'IN',
    country_name: 'India',
    state_id: 1,
    city_id: 2,
    branch_code: 'IN-MYS-01',
    branch_name: 'CarePulse Mysuru Heritage Clinic',
    city: 'Mysuru',
    timezone_iana: 'Asia/Kolkata',
    currency_code: 'INR',
    is_headquarters: 'N',
    is_active: 'Y',
  },
  {
    branch_id: 28,
    country_id: 1,
    country_code: 'IN',
    country_name: 'India',
    state_id: 2,
    city_id: 3,
    branch_code: 'IN-BOM-BKC',
    branch_name: 'CarePulse Mumbai Bandra Kurla',
    city: 'Mumbai',
    timezone_iana: 'Asia/Kolkata',
    currency_code: 'INR',
    is_headquarters: 'N',
    is_active: 'Y',
  },
  {
    branch_id: 3,
    country_id: 2,
    country_code: 'AE',
    country_name: 'United Arab Emirates',
    state_id: 10,
    city_id: 10,
    branch_code: 'AE-DXB-01',
    branch_name: 'CarePulse Dubai Healthcare City',
    city: 'Dubai',
    timezone_iana: 'Asia/Dubai',
    currency_code: 'AED',
    is_headquarters: 'N',
    is_active: 'Y',
  },
];

test('Same-city, same-state, same-country, and international branches are strictly isolated for ADMIN', () => {
  // Bengaluru Whitefield Admin (36) vs Bengaluru Whitefield (36) -> allowed
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: 36, targetBranchId: 36 }),
    true,
  );
  // Same city: Bengaluru Whitefield Admin (36) vs Bengaluru HQ (2) -> denied
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: 36, targetBranchId: 2 }),
    false,
  );
  // Same state: Bengaluru Whitefield Admin (36) vs Mysuru (30) -> denied
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: 36, targetBranchId: 30 }),
    false,
  );
  // Same country: Bengaluru Whitefield Admin (36) vs Mumbai BKC (28) -> denied
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: 36, targetBranchId: 28 }),
    false,
  );
  // International: Bengaluru Whitefield Admin (36) vs Dubai (3) -> denied
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: 36, targetBranchId: 3 }),
    false,
  );
  // Unassigned admin cannot mutate any branch
  assert.equal(
    canAdminMutateBranch({ actorRole: 'ADMIN', actorBranchId: null, targetBranchId: 2 }),
    false,
  );
});

test('SUPER_ADMIN can add and manage departments, doctors, and consultation types in any branch', () => {
  for (const b of SAMPLE_BRANCHES) {
    assert.equal(
      canAdminMutateBranch({
        actorRole: 'SUPER_ADMIN',
        actorBranchId: null,
        targetBranchId: b.branch_id,
      }),
      true,
    );
  }
});

test('reconcileBranchAdminsWithBranches fixes stale local branch_id values using live branch_code', () => {
  const staleAdmins: BranchAdminRecord[] = [
    {
      branch_admin_id: 5002,
      branch_id: 3, // stale wrong ID (which is Dubai in live Oracle!)
      branch_code: 'IN-BLR-WF',
      branch_name: 'CarePulse Bengaluru Whitefield',
      city: 'Bengaluru',
      currency_code: 'INR',
      full_name: 'Neha Subramanian',
      portal_email: 'admin.blr.wf@hospital.com',
      portal_status: 'ACTIVE',
    },
    {
      branch_admin_id: 5009,
      branch_id: 10, // stale wrong ID
      branch_code: 'AE-DXB-01',
      branch_name: 'CarePulse Dubai Healthcare City',
      city: 'Dubai',
      currency_code: 'AED',
      full_name: 'Tariq Al Hashimi',
      portal_email: 'admin.dubai@hospital.com',
      portal_status: 'ACTIVE',
    },
  ];
  const reconciled = reconcileBranchAdminsWithBranches(staleAdmins, SAMPLE_BRANCHES);
  assert.equal(reconciled[0].branch_id, 36);
  assert.equal(reconciled[0].branch_code, 'IN-BLR-WF');
  assert.equal(reconciled[1].branch_id, 3);
  assert.equal(reconciled[1].currency_code, 'AED');
});

test('reconcileConsultationTypesWithBranches prevents stale branch_id collision', () => {
  const staleTypes: GlobalConsultationType[] = [
    {
      global_ctype_id: 3501,
      branch_id: 3,
      branch_code: 'IN-BLR-WF',
      branch_name: 'CarePulse Bengaluru Whitefield',
      consultation_type_name: 'Whitefield Orthopedic Evaluation',
      duration_mins: 30,
      local_consultation_fee: 800,
      currency_code: 'INR',
      is_active: 'Y',
    },
  ];
  const reconciled = reconcileConsultationTypesWithBranches(staleTypes, SAMPLE_BRANCHES);
  assert.equal(reconciled[0].branch_id, 36);
  assert.equal(reconciled[0].country_code, 'IN');
});

test('canActorModifyTargetUser enforces same-branch staff isolation for ADMIN and preserves single SUPER_ADMIN protection', () => {
  const wfAdmin = {
    user_id: 5002,
    email: 'admin.blr.wf@hospital.com',
    role: 'ADMIN' as const,
    permissions: [...DEFAULT_ROLE_PERMISSION_MATRIX.ADMIN],
    branch_id: 36,
    portal_scope: 'GLOBAL_BRANCH' as const,
  };
  const hqAdmin = {
    user_id: 2,
    email: 'girishramachandra12dr@gmail.com',
    role: 'ADMIN' as const,
    permissions: [...DEFAULT_ROLE_PERMISSION_MATRIX.ADMIN],
    branch_id: 2,
    portal_scope: 'HQ' as const,
  };
  const superAdmin = {
    user_id: 1,
    email: 'karan.tulsani@hospital.com',
    role: 'SUPER_ADMIN' as const,
    permissions: [...ALL_CANONICAL_PERMISSIONS],
  };

  // Same branch doctor -> allowed
  assert.equal(
    canActorModifyTargetUser(
      wfAdmin,
      { user_id: 102003, email: 'doc.wf@hospital.com', role: 'DOCTOR', branch_id: 36, portal_scope: 'GLOBAL_BRANCH' },
      'STATUS',
    ).allowed,
    true,
  );
  // Different branch doctor (same city HQ) -> denied
  assert.equal(
    canActorModifyTargetUser(
      wfAdmin,
      { user_id: 3001, email: 'rohit@hospital.com', role: 'DOCTOR', branch_id: 2, portal_scope: 'HQ' },
      'STATUS',
    ).allowed,
    false,
  );
  // HQ admin modifying Whitefield doctor -> denied
  assert.equal(
    canActorModifyTargetUser(
      hqAdmin,
      { user_id: 102003, email: 'doc.wf@hospital.com', role: 'DOCTOR', branch_id: 36, portal_scope: 'GLOBAL_BRANCH' },
      'RESET_PASSWORD',
    ).allowed,
    false,
  );
  // ADMIN modifying another ADMIN -> denied
  assert.equal(
    canActorModifyTargetUser(
      wfAdmin,
      { user_id: 2, email: 'girishramachandra12dr@gmail.com', role: 'ADMIN', branch_id: 2, portal_scope: 'HQ' },
      'STATUS',
    ).allowed,
    false,
  );
  // SUPER_ADMIN modifying any branch doctor or branch admin -> allowed, but cannot assign SUPER_ADMIN
  assert.equal(
    canActorModifyTargetUser(
      superAdmin,
      { user_id: 5002, email: 'admin.blr.wf@hospital.com', role: 'ADMIN', branch_id: 36, portal_scope: 'GLOBAL_BRANCH' },
      'STATUS',
    ).allowed,
    true,
  );
  assert.equal(
    canActorModifyTargetUser(
      superAdmin,
      { user_id: 5002, email: 'admin.blr.wf@hospital.com', role: 'ADMIN', branch_id: 36 },
      'ROLE',
      'SUPER_ADMIN',
    ).allowed,
    false,
  );
  // ADMIN cannot reset password for HQ/cross-branch staff, but CAN reset own branch RECEPTIONIST
  assert.equal(
    canActorModifyTargetUser(
      wfAdmin,
      { user_id: 5050, email: 'rec.wf@hospital.com', role: 'RECEPTIONIST', branch_id: 36, portal_scope: 'GLOBAL_BRANCH' },
      'RESET_PASSWORD',
    ).allowed,
    true,
  );
  assert.equal(
    canActorModifyTargetUser(
      wfAdmin,
      { user_id: 4001, email: 'rec@hospital.com', role: 'RECEPTIONIST', branch_id: 2, portal_scope: 'HQ' },
      'RESET_PASSWORD',
    ).allowed,
    false,
  );
});

test('applyConsultationTypeOverlaysPure edits and deactivates Oracle-seeded consultation types cleanly', async () => {
  const {
    applyConsultationTypeOverlaysPure,
    validateBranchAdminPayload,
    validateGlobalConsultationTypePayload,
  } = await import('./globalBranch.ts');

  const oracleTypes: GlobalConsultationType[] = [
    {
      global_ctype_id: 3101,
      branch_id: 36,
      branch_code: 'IN-BLR-WF',
      branch_name: 'CarePulse Bengaluru Whitefield',
      consultation_type_name: 'Cardiology OPD',
      duration_mins: 25,
      local_consultation_fee: 900,
      currency_code: 'INR',
      is_active: 'Y',
    },
    {
      global_ctype_id: 3102,
      branch_id: 3,
      branch_code: 'AE-DXB-01',
      branch_name: 'CarePulse Dubai Healthcare City',
      consultation_type_name: 'Executive Checkup',
      duration_mins: 45,
      local_consultation_fee: 350,
      currency_code: 'AED',
      is_active: 'Y',
    },
  ];
  const sidecarTypes: GlobalConsultationType[] = [
    {
      global_ctype_id: 3505,
      branch_id: 999, // stale branch_id, should reconcile via branch_code IN-BLR-WF
      branch_code: 'IN-BLR-WF',
      branch_name: 'Old Name',
      consultation_type_name: 'Pulmonology Review',
      duration_mins: 30,
      local_consultation_fee: 1100,
      currency_code: 'INR',
      is_active: 'Y',
    },
  ];

  const result = applyConsultationTypeOverlaysPure(
    oracleTypes,
    sidecarTypes,
    { 3101: { local_consultation_fee: 1050, duration_mins: 35 } },
    [3102],
    SAMPLE_BRANCHES,
  );

  assert.equal(result.length, 2);
  const edited = result.find((x) => x.global_ctype_id === 3101);
  assert.equal(edited?.local_consultation_fee, 1050);
  assert.equal(edited?.duration_mins, 35);
  const reconciled = result.find((x) => x.global_ctype_id === 3505);
  assert.equal(reconciled?.branch_id, 36);
  assert.equal(result.some((x) => x.global_ctype_id === 3102), false);

  assert.equal(
    validateGlobalConsultationTypePayload({
      branch_id: 36,
      consultation_type_name: 'Neuro Follow-Up',
      duration_mins: 20,
      local_consultation_fee: 700,
    }),
    null,
  );
  assert.ok(
    validateBranchAdminPayload({ branch_id: 36, full_name: '', portal_email: 'bad' }) !== null,
  );
  assert.equal(
    validateBranchAdminPayload({ branch_id: 36, full_name: 'Meera Nair', portal_email: 'meera@hospital.com' }),
    null,
  );
});

