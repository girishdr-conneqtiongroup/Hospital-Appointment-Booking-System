import type {
  AnalyticsVisitRecord,
  ConsultationMode,
  Department,
  Doctor,
  GlobalBranch,
  GlobalBranchDepartment,
  GlobalBranchDoctor,
} from '../types/opd.ts';

export interface GlobalAnalyticsSeedContext {
  branches?: GlobalBranch[];
  globalDepartments?: GlobalBranchDepartment[];
  globalDoctors?: GlobalBranchDoctor[];
}

export function deriveDeterministicConsultationMode(
  recordId: string,
  teleConsultFlag?: 'Y' | 'N',
): ConsultationMode {
  let hash = 2166136261;
  for (let i = 0; i < recordId.length; i++) {
    hash ^= recordId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bucket = (hash >>> 0) % 100;
  const onlineThreshold = teleConsultFlag === 'N' ? 18 : 38;
  return bucket < onlineThreshold ? 'ONLINE' : 'FACE_TO_FACE';
}

interface HistoricalPatientTemplate {
  patient_id: number;
  name: string;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  age_group: '0-18' | '19-35' | '36-55' | '56+';
  city: string;
  locality: string;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted<T>(rng: () => number, items: Array<{ item: T; weight: number }>): T {
  const total = items.reduce((sum, entry) => sum + entry.weight, 0);
  let threshold = rng() * total;
  for (const entry of items) {
    threshold -= entry.weight;
    if (threshold <= 0) return entry.item;
  }
  return items[items.length - 1].item;
}

const FIRST_NAMES_MALE = [
  'Aarav', 'Rohan', 'Karthik', 'Siddharth', 'Vivek', 'Aditya', 'Pranav', 'Nikhil',
  'Manoj', 'Suresh', 'Deepak', 'Varun', 'Harish', 'Gaurav', 'Chetan', 'Rakesh',
  'Tejas', 'Naveen', 'Santosh', 'Abhishek', 'Tarun', 'Kiran', 'Ashwin', 'Yash',
];

const FIRST_NAMES_FEMALE = [
  'Ananya', 'Divya', 'Kavya', 'Megha', 'Nandini', 'Pooja', 'Shruti', 'Swathi',
  'Rashmi', 'Lakshmi', 'Bhavana', 'Deepika', 'Aishwarya', 'Pavithra', 'Spoorthi',
  'Keerthi', 'Pallavi', 'Vaishnavi', 'Archana', 'Rekha', 'Neha', 'Sindhu',
];

const LAST_NAMES = [
  'Sharma', 'Rao', 'Nair', 'Kulkarni', 'Reddy', 'Patel', 'Deshpande', 'Joshi',
  'Hegde', 'Bhat', 'Shetty', 'Gowda', 'Menon', 'Iyer', 'Verma', 'Gupta',
  'Murthy', 'Kamath', 'Prasad', 'Chaudhary', 'Agarwal', 'Krishnan',
];

const REGIONAL_WEIGHTS: Array<{ city: string; weight: number; localities: Array<{ name: string; weight: number }> }> = [
  {
    city: 'Bengaluru',
    weight: 56,
    localities: [
      { name: 'Indiranagar', weight: 18 },
      { name: 'Koramangala', weight: 16 },
      { name: 'Whitefield', weight: 15 },
      { name: 'Jayanagar', weight: 13 },
      { name: 'HSR Layout', weight: 12 },
      { name: 'Malleshwaram', weight: 9 },
      { name: 'JP Nagar', weight: 7 },
      { name: 'Hebbal', weight: 6 },
      { name: 'Electronic City', weight: 4 },
    ],
  },
  {
    city: 'Mysuru',
    weight: 14,
    localities: [
      { name: 'Vijayanagar', weight: 34 },
      { name: 'Kuvempunagar', weight: 28 },
      { name: 'Gokulam', weight: 22 },
      { name: 'Saraswathipuram', weight: 16 },
    ],
  },
  {
    city: 'Hyderabad',
    weight: 10,
    localities: [
      { name: 'Gachibowli', weight: 35 },
      { name: 'Madhapur', weight: 28 },
      { name: 'Banjara Hills', weight: 20 },
      { name: 'Kondapur', weight: 17 },
    ],
  },
  {
    city: 'Mumbai',
    weight: 8,
    localities: [
      { name: 'Bandra', weight: 30 },
      { name: 'Andheri', weight: 28 },
      { name: 'Powai', weight: 24 },
      { name: 'Dadar', weight: 18 },
    ],
  },
  {
    city: 'Pune',
    weight: 7,
    localities: [
      { name: 'Koregaon Park', weight: 32 },
      { name: 'Kothrud', weight: 28 },
      { name: 'Baner', weight: 22 },
      { name: 'Viman Nagar', weight: 18 },
    ],
  },
  {
    city: 'Chennai',
    weight: 5,
    localities: [
      { name: 'Adyar', weight: 34 },
      { name: 'Anna Nagar', weight: 30 },
      { name: 'Velachery', weight: 20 },
      { name: 'Mylapore', weight: 16 },
    ],
  },
];

// Monthly volume multiplier from 2025-11 through 2026-11 (seasonal clinical curve)
const MONTHLY_TARGET_COUNTS: Array<{ month: string; days: number; targetVisits: number }> = [
  { month: '2025-11', days: 30, targetVisits: 92 },
  { month: '2025-12', days: 31, targetVisits: 108 },
  { month: '2026-01', days: 31, targetVisits: 118 },
  { month: '2026-02', days: 28, targetVisits: 96 },
  { month: '2026-03', days: 31, targetVisits: 106 },
  { month: '2026-04', days: 30, targetVisits: 102 },
  { month: '2026-05', days: 31, targetVisits: 112 },
  { month: '2026-06', days: 30, targetVisits: 120 },
  { month: '2026-07', days: 31, targetVisits: 134 },
  { month: '2026-08', days: 31, targetVisits: 138 },
  { month: '2026-09', days: 30, targetVisits: 126 },
  { month: '2026-10', days: 31, targetVisits: 132 },
  { month: '2026-11', days: 15, targetVisits: 68 },
];

const FALLBACK_DOCTORS: Doctor[] = [
  { doctor_id: 2, department_id: 21, first_name: 'Priya', last_name: 'Sharma', specialization: 'Electrophysiology', consultation_fee: 600, tele_consult_flag: 'Y', is_active: 'Y' },
  { doctor_id: 3, department_id: 2, first_name: 'Anil', last_name: 'Mehta', specialization: 'Joint Replacement', consultation_fee: 450, tele_consult_flag: 'Y', is_active: 'Y' },
  { doctor_id: 4, department_id: 3, first_name: 'Sneha', last_name: 'Patel', specialization: 'Cosmetic Dermatology', consultation_fee: 400, tele_consult_flag: 'Y', is_active: 'Y' },
  { doctor_id: 5, department_id: 4, first_name: 'Vikram', last_name: 'Rao', specialization: 'Internal Medicine', consultation_fee: 300, tele_consult_flag: 'Y', is_active: 'Y' },
  { doctor_id: 21, department_id: 21, first_name: 'Arjun', last_name: 'Nair', specialization: 'Neurology', consultation_fee: 800, tele_consult_flag: 'N', is_active: 'Y' },
  { doctor_id: 46, department_id: 3, first_name: 'Rohit', last_name: 'Ramachandra', specialization: 'Dermatology', consultation_fee: 800, tele_consult_flag: 'Y', is_active: 'Y' },
  { doctor_id: 61, department_id: 5, first_name: 'Suhas', last_name: 'G', specialization: 'General Pediatrics', consultation_fee: 500, tele_consult_flag: 'Y', is_active: 'Y' },
];

const TIME_SLOTS_WEIGHTED = [
  { item: '09:00', weight: 14 },
  { item: '09:30', weight: 15 },
  { item: '10:00', weight: 17 },
  { item: '10:30', weight: 16 },
  { item: '11:00', weight: 13 },
  { item: '11:30', weight: 9 },
  { item: '14:00', weight: 6 },
  { item: '15:00', weight: 5 },
  { item: '16:00', weight: 5 },
];

interface GlobalBranchSeedSpec {
  branch_id: number;
  branch_name: string;
  city: string;
  country_code: string;
  country_name: string;
  currency_code: string;
  fx_rate_to_inr: number;
  weight: number;
  localities: string[];
  fallbackDoctor: {
    global_doctor_id: number;
    first_name: string;
    last_name: string;
    department_id: number;
    department_name: string;
    specialization: string;
    local_fee: number;
    tele_consult_flag: 'Y' | 'N';
  };
}

const DEFAULT_GLOBAL_BRANCH_SPECS: GlobalBranchSeedSpec[] = [
  {
    branch_id: 2,
    branch_name: 'CarePulse Bengaluru Headquarters',
    city: 'Bengaluru',
    country_code: 'IN',
    country_name: 'India',
    currency_code: 'INR',
    fx_rate_to_inr: 1,
    weight: 30,
    localities: ['Indiranagar', 'Koramangala', 'Jayanagar', 'HSR Layout'],
    fallbackDoctor: {
      global_doctor_id: 2,
      first_name: 'Priya',
      last_name: 'Sharma',
      department_id: 21,
      department_name: 'Neurology',
      specialization: 'Electrophysiology',
      local_fee: 600,
      tele_consult_flag: 'Y',
    },
  },
  {
    branch_id: 3,
    branch_name: 'CarePulse Bengaluru Whitefield',
    city: 'Bengaluru',
    country_code: 'IN',
    country_name: 'India',
    currency_code: 'INR',
    fx_rate_to_inr: 1,
    weight: 10,
    localities: ['Whitefield', 'Brookefield', 'Marathahalli'],
    fallbackDoctor: {
      global_doctor_id: 2001,
      first_name: 'Kavitha',
      last_name: 'Krishnamurthy',
      department_id: 1001,
      department_name: 'Cardiology & Heart Rhythm',
      specialization: 'Interventional Cardiology',
      local_fee: 950,
      tele_consult_flag: 'Y',
    },
  },
  {
    branch_id: 5,
    branch_name: 'CarePulse Mumbai Bandra Kurla',
    city: 'Mumbai',
    country_code: 'IN',
    country_name: 'India',
    currency_code: 'INR',
    fx_rate_to_inr: 1,
    weight: 9,
    localities: ['Bandra West', 'BKC', 'Dadar'],
    fallbackDoctor: {
      global_doctor_id: 2006,
      first_name: 'Siddharth',
      last_name: 'Deshmukh',
      department_id: 1006,
      department_name: 'Medical Oncology',
      specialization: 'Precision Medical Oncology',
      local_fee: 1500,
      tele_consult_flag: 'Y',
    },
  },
  {
    branch_id: 8,
    branch_name: 'CarePulse Chennai Adyar',
    city: 'Chennai',
    country_code: 'IN',
    country_name: 'India',
    currency_code: 'INR',
    fx_rate_to_inr: 1,
    weight: 6,
    localities: ['Adyar', 'Mylapore', 'Velachery'],
    fallbackDoctor: {
      global_doctor_id: 2013,
      first_name: 'Senthil',
      last_name: 'Natarajan',
      department_id: 1013,
      department_name: 'Cardiothoracic Vascular Hub',
      specialization: 'Cardiothoracic Surgery',
      local_fee: 1250,
      tele_consult_flag: 'Y',
    },
  },
  {
    branch_id: 9,
    branch_name: 'CarePulse New Delhi Saket',
    city: 'New Delhi',
    country_code: 'IN',
    country_name: 'India',
    currency_code: 'INR',
    fx_rate_to_inr: 1,
    weight: 7,
    localities: ['Saket', 'Hauz Khas', 'Greater Kailash'],
    fallbackDoctor: {
      global_doctor_id: 2015,
      first_name: 'Rajeev',
      last_name: 'Malhotra',
      department_id: 1015,
      department_name: 'Hematology & BMT Clinic',
      specialization: 'Clinical Hematology',
      local_fee: 1300,
      tele_consult_flag: 'Y',
    },
  },
  {
    branch_id: 1,
    branch_name: 'CarePulse Singapore Orchard',
    city: 'Singapore',
    country_code: 'SG',
    country_name: 'Singapore',
    currency_code: 'SGD',
    fx_rate_to_inr: 62.5,
    weight: 11,
    localities: ['Orchard', 'Novena', 'River Valley'],
    fallbackDoctor: {
      global_doctor_id: 2023,
      first_name: 'Wei Ming',
      last_name: 'Tan',
      department_id: 1023,
      department_name: 'Genomic Oncology & Screening',
      specialization: 'Medical Genetics & Oncology',
      local_fee: 195,
      tele_consult_flag: 'Y',
    },
  },
  {
    branch_id: 10,
    branch_name: 'CarePulse Dubai Healthcare City',
    city: 'Dubai',
    country_code: 'AE',
    country_name: 'United Arab Emirates',
    currency_code: 'AED',
    fx_rate_to_inr: 22.85,
    weight: 10,
    localities: ['Healthcare City', 'Downtown Dubai', 'Jumeirah'],
    fallbackDoctor: {
      global_doctor_id: 2017,
      first_name: 'Tariq',
      last_name: 'Al Mansoor',
      department_id: 1017,
      department_name: 'Executive Preventive Cardiology',
      specialization: 'Preventive & Aviation Cardiology',
      local_fee: 360,
      tele_consult_flag: 'Y',
    },
  },
  {
    branch_id: 11,
    branch_name: 'CarePulse London Harley Street',
    city: 'London',
    country_code: 'GB',
    country_name: 'United Kingdom',
    currency_code: 'GBP',
    fx_rate_to_inr: 106.4,
    weight: 9,
    localities: ['Marylebone', 'Mayfair', 'Canary Wharf'],
    fallbackDoctor: {
      global_doctor_id: 2029,
      first_name: 'Oliver',
      last_name: 'Whitaker',
      department_id: 1029,
      department_name: 'Cardiac Electrophysiology',
      specialization: 'Cardiac Electrophysiology',
      local_fee: 225,
      tele_consult_flag: 'Y',
    },
  },
  {
    branch_id: 12,
    branch_name: 'CarePulse New York Midtown',
    city: 'New York',
    country_code: 'US',
    country_name: 'United States',
    currency_code: 'USD',
    fx_rate_to_inr: 84.1,
    weight: 8,
    localities: ['Midtown East', 'Upper East Side', 'Tribeca'],
    fallbackDoctor: {
      global_doctor_id: 2037,
      first_name: 'Elena',
      last_name: 'Vance',
      department_id: 1037,
      department_name: 'Structural Heart & Valve Lab',
      specialization: 'Structural Heart Disease',
      local_fee: 295,
      tele_consult_flag: 'Y',
    },
  },
];

const FX_BY_CURRENCY: Record<string, number> = {
  INR: 1,
  AED: 22.85,
  SGD: 62.5,
  GBP: 106.4,
  USD: 84.1,
};

export function generateHistoricalAnalyticsSeed(
  doctorsInput: Doctor[],
  departmentsInput: Department[],
  globalContext?: GlobalAnalyticsSeedContext,
): AnalyticsVisitRecord[] {
  const rng = createMulberry32(20251101);
  const doctors = (doctorsInput.length > 0 ? doctorsInput : FALLBACK_DOCTORS).filter(
    (d) => d.is_active !== 'N',
  );
  const deptNameMap = new Map<number, string>(
    departmentsInput.map((d) => [d.department_id, d.department_name]),
  );
  for (const gd of globalContext?.globalDepartments || []) {
    deptNameMap.set(gd.global_dept_id, gd.department_name);
  }
  const fallbackDeptNames: Record<number, string> = {
    1: 'Neuroscience',
    2: 'Orthopedics',
    3: 'Dermatology',
    4: 'General Medicine',
    5: 'Pediatrics',
    21: 'Neurology',
    81: 'Radiology',
  };

  // Build branch catalog merging live Oracle GBR_BRANCHES (if passed) + default flagship global branches
  const branchSpecsMap = new Map<string, GlobalBranchSeedSpec>();
  for (const spec of DEFAULT_GLOBAL_BRANCH_SPECS) {
    branchSpecsMap.set(spec.branch_name.toLowerCase(), spec);
  }
  if (globalContext?.branches && globalContext.branches.length > 0) {
    for (const b of globalContext.branches) {
      if (b.is_active === 'N') continue;
      const existing = branchSpecsMap.get(b.branch_name.toLowerCase());
      const fx = Number(b.fx_rate_to_inr || FX_BY_CURRENCY[b.currency_code] || 1);
      if (existing) {
        existing.branch_id = b.branch_id;
        existing.fx_rate_to_inr = fx;
      } else {
        branchSpecsMap.set(b.branch_name.toLowerCase(), {
          branch_id: b.branch_id,
          branch_name: b.branch_name,
          city: b.city,
          country_code: b.country_code,
          country_name: b.country_name,
          currency_code: b.currency_code || 'USD',
          fx_rate_to_inr: fx,
          weight: b.is_headquarters === 'Y' ? 30 : 5,
          localities: [`${b.city} Central`, `${b.city} Medical District`],
          fallbackDoctor: {
            global_doctor_id: 2100 + b.branch_id,
            first_name: 'CarePulse',
            last_name: `${b.city} Specialist`,
            department_id: 1100 + b.branch_id,
            department_name: 'General Medicine',
            specialization: 'Multi-Specialty OPD',
            local_fee: Math.max(80, Math.round(700 / fx)),
            tele_consult_flag: b.telehealth_enabled === 'N' ? 'N' : 'Y',
          },
        });
      }
    }
  }
  const branchSpecs = Array.from(branchSpecsMap.values());
  const branchById = new Map<number, GlobalBranchSeedSpec>(
    branchSpecs.map((b) => [b.branch_id, b]),
  );
  const hqSpec =
    branchSpecs.find((b) => b.branch_name.toLowerCase().includes('headquarters')) || branchSpecs[0];

  // Build weighted doctors roster spanning HQ doctors + global branch doctors
  interface SeedDoctorEntry {
    doctor_id: number;
    department_id: number;
    department_name: string;
    first_name: string;
    last_name: string;
    specialization: string;
    local_fee: number;
    fx_rate_to_inr: number;
    tele_consult_flag: 'Y' | 'N';
    branch: GlobalBranchSeedSpec;
    weight: number;
  }

  const hqDoctors = (doctorsInput.length > 0 ? doctorsInput : FALLBACK_DOCTORS).filter(
    (d) => d.is_active !== 'N',
  );
  const doctorEntries: SeedDoctorEntry[] = hqDoctors.map((doc) => {
    const fullName = `${doc.first_name} ${doc.last_name}`.toLowerCase();
    let weight = 10;
    if (fullName.includes('priya')) weight = 22;
    else if (fullName.includes('vikram')) weight = 19;
    else if (fullName.includes('sneha')) weight = 16;
    else if (fullName.includes('anil')) weight = 14;
    else if (fullName.includes('arjun nair')) weight = 12;
    else if (fullName.includes('rohit')) weight = 10;
    return {
      doctor_id: doc.doctor_id,
      department_id: doc.department_id,
      department_name:
        deptNameMap.get(doc.department_id) ||
        fallbackDeptNames[doc.department_id] ||
        `Department #${doc.department_id}`,
      first_name: doc.first_name,
      last_name: doc.last_name,
      specialization: doc.specialization || 'General OPD',
      local_fee: Number(doc.consultation_fee || 500),
      fx_rate_to_inr: 1,
      tele_consult_flag: doc.tele_consult_flag || 'Y',
      branch: hqSpec,
      weight,
    };
  });

  const activeGlobalDocs = (globalContext?.globalDoctors || []).filter((gd) => gd.is_active !== 'N');
  const coveredBranchIds = new Set<number>();
  for (const gd of activeGlobalDocs) {
    const br = branchById.get(gd.branch_id) || hqSpec;
    coveredBranchIds.add(br.branch_id);
    doctorEntries.push({
      doctor_id: gd.global_doctor_id,
      department_id: gd.global_dept_id,
      department_name:
        gd.department_name ||
        deptNameMap.get(gd.global_dept_id) ||
        'Specialty OPD',
      first_name: gd.first_name,
      last_name: gd.last_name,
      specialization: gd.specialization || 'Global Specialty Care',
      local_fee: Number(gd.local_consultation_fee || 150),
      fx_rate_to_inr: br.fx_rate_to_inr || FX_BY_CURRENCY[gd.currency_code || 'INR'] || 1,
      tele_consult_flag: gd.tele_consult_flag || 'Y',
      branch: br,
      weight: br.country_code === 'IN' ? 7 : 8,
    });
  }
  for (const br of branchSpecs) {
    if (br.branch_id === hqSpec.branch_id || coveredBranchIds.has(br.branch_id)) continue;
    doctorEntries.push({
      doctor_id: br.fallbackDoctor.global_doctor_id,
      department_id: br.fallbackDoctor.department_id,
      department_name: br.fallbackDoctor.department_name,
      first_name: br.fallbackDoctor.first_name,
      last_name: br.fallbackDoctor.last_name,
      specialization: br.fallbackDoctor.specialization,
      local_fee: br.fallbackDoctor.local_fee,
      fx_rate_to_inr: br.fx_rate_to_inr,
      tele_consult_flag: br.fallbackDoctor.tele_consult_flag,
      branch: br,
      weight: br.weight,
    });
  }

  // Build 260 recurring historical patients
  const patientPool: HistoricalPatientTemplate[] = [];
  for (let i = 1; i <= 260; i++) {
    const gender = pickWeighted<'MALE' | 'FEMALE' | 'OTHER'>(rng, [
      { item: 'FEMALE', weight: 49 },
      { item: 'MALE', weight: 48 },
      { item: 'OTHER', weight: 3 },
    ]);
    const age_group = pickWeighted<'0-18' | '19-35' | '36-55' | '56+'>(rng, [
      { item: '0-18', weight: 16 },
      { item: '19-35', weight: 35 },
      { item: '36-55', weight: 31 },
      { item: '56+', weight: 18 },
    ]);
    const firstPool = gender === 'FEMALE' ? FIRST_NAMES_FEMALE : FIRST_NAMES_MALE;
    const first = firstPool[Math.floor(rng() * firstPool.length)];
    const last = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
    const region = pickWeighted(
      rng,
      REGIONAL_WEIGHTS.map((r) => ({ item: r, weight: r.weight })),
    );
    const locality = pickWeighted(
      rng,
      region.localities.map((l) => ({ item: l.name, weight: l.weight })),
    );

    patientPool.push({
      patient_id: 9000 + i,
      name: `${first} ${last}`,
      gender,
      age_group,
      city: region.city,
      locality,
    });
  }

  const doctorWeights = doctorEntries.map((doc) => ({ item: doc, weight: doc.weight }));

  const records: AnalyticsVisitRecord[] = [];
  let seq = 1;

  for (const monthSpec of MONTHLY_TARGET_COUNTS) {
    for (let k = 0; k < monthSpec.targetVisits; k++) {
      let dayNum = 1 + Math.floor(rng() * monthSpec.days);
      const candidateIso = `${monthSpec.month}-${String(dayNum).padStart(2, '0')}`;
      const dow = new Date(`${candidateIso}T00:00:00Z`).getUTCDay();
      if (dow === 0 && rng() < 0.72) {
        dayNum = dayNum < monthSpec.days ? dayNum + 1 : Math.max(1, dayNum - 1);
      }
      const visit_date = `${monthSpec.month}-${String(dayNum).padStart(2, '0')}`;

      const doctor = pickWeighted(rng, doctorWeights);
      let patient = patientPool[Math.floor(rng() * patientPool.length)];
      if (doctor.department_id === 5 && rng() < 0.65) {
        const young = patientPool.filter((p) => p.age_group === '0-18');
        if (young.length > 0) patient = young[Math.floor(rng() * young.length)];
      }

      const booking_source = pickWeighted<'ONLINE' | 'WALK_IN'>(rng, [
        { item: 'ONLINE', weight: 64 },
        { item: 'WALK_IN', weight: 36 },
      ]);

      const status =
        monthSpec.month === '2026-11' && dayNum >= 14
          ? pickWeighted<AnalyticsVisitRecord['status']>(rng, [
              { item: 'COMPLETED', weight: 58 },
              { item: 'CONFIRMED', weight: 26 },
              { item: 'CANCELLED', weight: 10 },
              { item: 'NO_SHOW', weight: 6 },
            ])
          : pickWeighted<AnalyticsVisitRecord['status']>(rng, [
              { item: 'COMPLETED', weight: booking_source === 'WALK_IN' ? 84 : 76 },
              { item: 'CANCELLED', weight: 12 },
              { item: 'NO_SHOW', weight: booking_source === 'WALK_IN' ? 4 : 12 },
            ]);

      const localFee = Number(doctor.local_fee || 500);
      const inrEquivalent = Math.round(localFee * (doctor.fx_rate_to_inr || 1));
      const isPaid = status === 'COMPLETED' || status === 'CONFIRMED';
      const payment_method = isPaid
        ? pickWeighted<AnalyticsVisitRecord['payment_method']>(rng, [
            { item: 'UPI', weight: doctor.branch.country_code === 'IN' ? 54 : 12 },
            { item: 'CARD', weight: doctor.branch.country_code === 'IN' ? 22 : 56 },
            { item: 'CASH', weight: booking_source === 'WALK_IN' ? 28 : 10 },
            { item: 'NETBANKING', weight: 12 },
          ])
        : 'UNPAID';

      const consultation_mode: ConsultationMode =
        doctor.tele_consult_flag === 'N'
          ? rng() < 0.16
            ? 'ONLINE'
            : 'FACE_TO_FACE'
          : rng() < 0.38
            ? 'ONLINE'
            : 'FACE_TO_FACE';

      const visitCity =
        doctor.branch.branch_id === hqSpec.branch_id ? patient.city : doctor.branch.city;
      const branchLocs = doctor.branch.localities;
      const visitLocality =
        doctor.branch.branch_id === hqSpec.branch_id
          ? patient.locality
          : branchLocs[Math.floor(rng() * branchLocs.length)] || doctor.branch.city;

      records.push({
        id: `HIST-${monthSpec.month}-${String(seq++).padStart(4, '0')}`,
        source: 'HISTORICAL',
        visit_date,
        visit_month: monthSpec.month,
        start_time: pickWeighted(rng, TIME_SLOTS_WEIGHTED),
        doctor_id: doctor.doctor_id,
        doctor_name: `Dr. ${doctor.first_name} ${doctor.last_name}`,
        department_id: doctor.department_id,
        department_name: doctor.department_name,
        specialization: doctor.specialization || 'General OPD',
        patient_id: patient.patient_id,
        patient_name: patient.name,
        patient_gender: patient.gender,
        patient_age_group: patient.age_group,
        city: visitCity,
        locality: visitLocality,
        status,
        booking_source,
        consultation_mode,
        payment_method,
        amount: isPaid ? inrEquivalent : 0,
        branch_id: doctor.branch.branch_id,
        branch_name: doctor.branch.branch_name,
        country_code: doctor.branch.country_code,
        country_name: doctor.branch.country_name,
        currency_code: doctor.branch.currency_code,
        local_amount: isPaid ? localFee : 0,
      });
    }
  }

  return records.sort((a, b) => b.visit_date.localeCompare(a.visit_date));
}

