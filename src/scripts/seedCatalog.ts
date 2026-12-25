import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { loadEnv } from '../config/env.js';
import type { ClinicCategory, ConsultationMode } from '../constants/app.constants.js';
import { Clinic } from '../modules/clinics/clinic.model.js';
import { Department } from '../modules/departments/department.model.js';
import { DoctorProfile } from '../modules/operator/operator.model.js';
import {
  ACCOUNT_STATUS,
  DOCTOR_APPLICATION_STATUS,
  USER_ROLE,
} from '../modules/users/user.constants.js';
import { User } from '../modules/users/user.model.js';
import { logger, maskSensitiveText } from '../utils/logger.js';
import { hashPassword } from '../utils/password.js';

export interface SeedDepartmentItem {
  name: string;
  slug: string;
  description: string;
  icon: string;
  isActive: boolean;
}

export interface SeedClinicItem {
  name: string;
  slug: string;
  category: ClinicCategory;
  description: string;
  image: string | null;
  city: string;
  address: string;
  departmentSlugs: string[];
  availableServices: string[];
  consultationModes: ConsultationMode[];
  phone: string;
  email: string;
  openingHours: string;
  coordinates: { lat: number; lng: number };
  isActive: boolean;
}

export interface SeedSpecialistItem {
  name: string;
  email: string;
  professionalTitle: string;
  departmentSlug: string;
  departmentName: string;
  specialization: string;
  experience: number;
  registrationNumber: string;
  biography: string;
  medicalConditions: string[];
  qualifications: Array<{
    degree: string;
    specialization?: string;
    institution: string;
    year: number;
  }>;
  clinicSlug: string;
  clinicName: string;
  clinicAddress: string;
  city: string;
  consultationFee: number;
  consultationModes: ConsultationMode[];
  averageRating: number | null;
  totalReviews: number;
  isVerified: boolean;
}

export const INITIAL_DEPARTMENTS: readonly SeedDepartmentItem[] = [
  {
    name: 'Cardiology',
    slug: 'cardiology',
    description:
      'Comprehensive cardiovascular evaluation, hypertension management, ECG interpretation, and preventive heart care.',
    icon: 'heart-pulse',
    isActive: true,
  },
  {
    name: 'Neurology',
    slug: 'neurology',
    description:
      'Specialized diagnosis and longitudinal care for migraines, epilepsy, neuropathies, and post-stroke rehabilitation.',
    icon: 'brain',
    isActive: true,
  },
  {
    name: 'Pediatrics',
    slug: 'pediatrics',
    description:
      'Preventive child health, newborn follow-ups, immunization counseling, and pediatric acute care.',
    icon: 'baby',
    isActive: true,
  },
  {
    name: 'Dermatology',
    slug: 'dermatology',
    description:
      'Clinical dermatology for eczema, acne, allergy rashes, scalp disorders, and teledermatology follow-ups.',
    icon: 'sparkles',
    isActive: true,
  },
  {
    name: 'Orthopedics',
    slug: 'orthopedics',
    description:
      'Musculoskeletal care covering joint pain, sports injuries, spine health, and post-fracture rehabilitation.',
    icon: 'bone',
    isActive: true,
  },
  {
    name: 'General Medicine',
    slug: 'general-medicine',
    description:
      'Primary internal medicine consultations for fever, diabetes, thyroid care, and chronic lifestyle management.',
    icon: 'stethoscope',
    isActive: true,
  },
  {
    name: 'Ophthalmology',
    slug: 'ophthalmology',
    description:
      'Eye health assessments, vision correction counseling, diabetic eye screening, and cataract consultations.',
    icon: 'eye',
    isActive: true,
  },
  {
    name: 'Internal Medicine',
    slug: 'internal-medicine',
    description:
      'Complex multi-system adult medicine, metabolic screening, and evidence-based preventive diagnostics.',
    icon: 'activity',
    isActive: true,
  },
] as const;

export const INITIAL_CLINICS: readonly SeedClinicItem[] = [
  {
    name: 'United Heart & Vascular Care',
    slug: 'united-heart-vascular-care',
    category: 'Specialist Clinic',
    description:
      'Dedicated cardiac outpatient clinic offering non-invasive diagnostics, preventive cardiology, and telehealth follow-ups.',
    image: null,
    city: 'Dhaka',
    address: 'Plot 15, Road 71, Gulshan-2, Dhaka 1212',
    departmentSlugs: ['cardiology', 'internal-medicine'],
    availableServices: [
      '12-Lead ECG & Holter Monitoring',
      'Echocardiography & Color Doppler',
      'Hypertension & Lipid Clinic',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-5504-1201',
    email: 'care@unitedheart-demo.caresync.health',
    openingHours: 'Sat - Thu: 8:30 AM - 9:00 PM',
    coordinates: { lat: 23.7925, lng: 90.4078 },
    isActive: true,
  },
  {
    name: 'Dhaka Neuro & Spine Center',
    slug: 'dhaka-neuro-spine-center',
    category: 'Hospital',
    description:
      'Multidisciplinary neurology and orthopedic hospital equipped for migraine clinics, EEG diagnostics, and spine rehab.',
    image: null,
    city: 'Dhaka',
    address: 'House 28, Road 11, Dhanmondi, Dhaka 1209',
    departmentSlugs: ['neurology', 'orthopedics', 'general-medicine'],
    availableServices: [
      'Digital EEG & Nerve Conduction Study',
      'Spine & Joint Physiotherapy',
      'Post-Stroke Telehealth Care',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-5815-4410',
    email: 'desk@dhakaneuro-demo.caresync.health',
    openingHours: 'Daily: 8:00 AM - 10:00 PM',
    coordinates: { lat: 23.7465, lng: 90.376 },
    isActive: true,
  },
  {
    name: 'Chattogram Family & Child Care',
    slug: 'chattogram-family-child-care',
    category: 'Specialist Clinic',
    description:
      'Family-centered pediatric, dermatology, and general medicine outpatient hub serving Chattogram and remote patients.',
    image: null,
    city: 'Chattogram',
    address: '92 O.R. Nizam Road, GEC Circle, Chattogram 4000',
    departmentSlugs: ['pediatrics', 'dermatology', 'general-medicine'],
    availableServices: [
      'Child Growth & Immunization Clinic',
      'Clinical Dermatology & Allergy Testing',
      'Same-Day Video Consultations',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 31-285-3320',
    email: 'hello@ctgfamily-demo.caresync.health',
    openingHours: 'Sat - Thu: 9:00 AM - 8:30 PM',
    coordinates: { lat: 22.3596, lng: 91.8214 },
    isActive: true,
  },
  {
    name: 'Sylhet Modern Diagnostics & Care',
    slug: 'sylhet-modern-diagnostics-care',
    category: 'Diagnostic Center',
    description:
      'Integrated diagnostic laboratory and specialist consultation suite for eye, cardiac, and metabolic care.',
    image: null,
    city: 'Sylhet',
    address: '45 Zindabazar Main Road, Sylhet 3100',
    departmentSlugs: ['ophthalmology', 'cardiology', 'general-medicine'],
    availableServices: [
      'Automated Pathology & Metabolic Panels',
      'Retinal Screening & Optometry',
      'Digital Report Review',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 821-714-900',
    email: 'info@sylhetdiag-demo.caresync.health',
    openingHours: 'Sat - Fri: 7:30 AM - 9:30 PM',
    coordinates: { lat: 24.8949, lng: 91.8687 },
    isActive: true,
  },
  {
    name: 'CareSync National Telehealth Hub',
    slug: 'caresync-national-telehealth-hub',
    category: 'Telehealth Provider',
    description:
      'Virtual-first multidisciplinary medical practice connecting patients nationwide with verified Bangladeshi specialists.',
    image: null,
    city: 'Dhaka',
    address: 'Level 8, Banani Commercial Area, Dhaka 1213',
    departmentSlugs: ['general-medicine', 'dermatology', 'pediatrics', 'internal-medicine'],
    availableServices: [
      'HD Video Specialist Consultations',
      'Digital Prescriptions & Follow-up Notes',
      'Chronic Condition Monitoring',
    ],
    consultationModes: ['Online'],
    phone: '+880 9612-880099',
    email: 'telehealth@caresync.health',
    openingHours: 'Daily: 8:00 AM - 11:00 PM',
    coordinates: { lat: 23.7937, lng: 90.4066 },
    isActive: true,
  },
] as const;

export const INITIAL_SPECIALISTS: readonly SeedSpecialistItem[] = [
  {
    name: 'Dr. Farhana Rahman',
    email: 'dr.farhana.seed@caresync.health',
    professionalTitle: 'Senior Consultant Cardiologist',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    specialization: 'Preventive & Interventional Cardiology',
    experience: 14,
    registrationNumber: 'BMDC-A-54821',
    biography:
      'Senior cardiologist focused on hypertension management, non-invasive cardiac imaging, and preventive heart health.',
    medicalConditions: ['Hypertension', 'Chest Pain', 'Heart Rhythm', 'High Cholesterol'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2008 },
      {
        degree: 'MD (Cardiology)',
        specialization: 'Cardiology',
        institution: 'BSMMU',
        year: 2014,
      },
    ],
    clinicSlug: 'united-heart-vascular-care',
    clinicName: 'United Heart & Vascular Care',
    clinicAddress: 'Plot 15, Road 71, Gulshan-2, Dhaka 1212',
    city: 'Dhaka',
    consultationFee: 1500,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 128,
    isVerified: true,
  },
  {
    name: 'Dr. Tanvir Ahmed',
    email: 'dr.tanvir.seed@caresync.health',
    professionalTitle: 'Consultant Neurologist',
    departmentSlug: 'neurology',
    departmentName: 'Neurology',
    specialization: 'Headache & Stroke Medicine',
    experience: 11,
    registrationNumber: 'BMDC-A-61204',
    biography:
      'Clinical neurologist specializing in chronic migraine prevention, seizure disorders, and post-stroke care.',
    medicalConditions: ['Migraine', 'Epilepsy', 'Neuropathy', 'Vertigo'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2011 },
      { degree: 'FCPS (Neurology)', institution: 'BCPS', year: 2017 },
    ],
    clinicSlug: 'dhaka-neuro-spine-center',
    clinicName: 'Dhaka Neuro & Spine Center',
    clinicAddress: 'House 28, Road 11, Dhanmondi, Dhaka 1209',
    city: 'Dhaka',
    consultationFee: 1400,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 84,
    isVerified: true,
  },
  {
    name: 'Dr. Nusrat Chowdhury',
    email: 'dr.nusrat.seed@caresync.health',
    professionalTitle: 'Child Health & Pediatric Specialist',
    departmentSlug: 'pediatrics',
    departmentName: 'Pediatrics',
    specialization: 'General Pediatrics & Nutrition',
    experience: 9,
    registrationNumber: 'BMDC-A-68310',
    biography:
      'Compassionate pediatrician providing newborn guidance, childhood asthma care, and vaccination counseling.',
    medicalConditions: ['Childhood Fever', 'Pediatric Asthma', 'Nutrition', 'Allergies'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2013 },
      { degree: 'DCH', institution: 'BSMMU', year: 2018 },
    ],
    clinicSlug: 'chattogram-family-child-care',
    clinicName: 'Chattogram Family & Child Care',
    clinicAddress: '92 O.R. Nizam Road, GEC Circle, Chattogram 4000',
    city: 'Chattogram',
    consultationFee: 900,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 72,
    isVerified: true,
  },
  {
    name: 'Dr. Samira Karim',
    email: 'dr.samira.seed@caresync.health',
    professionalTitle: 'Clinical Dermatologist',
    departmentSlug: 'dermatology',
    departmentName: 'Dermatology',
    specialization: 'Medical & Teledermatology',
    experience: 8,
    registrationNumber: 'BMDC-A-70452',
    biography:
      'Board-certified dermatologist treating chronic eczema, acne, fungal infections, and hair loss via clinic and video visits.',
    medicalConditions: ['Acne', 'Eczema', 'Skin Allergy', 'Hair Fall'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2014 },
      { degree: 'DDV', institution: 'University of Dhaka', year: 2019 },
    ],
    clinicSlug: 'chattogram-family-child-care',
    clinicName: 'Chattogram Family & Child Care',
    clinicAddress: '92 O.R. Nizam Road, GEC Circle, Chattogram 4000',
    city: 'Chattogram',
    consultationFee: 1000,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.7,
    totalReviews: 53,
    isVerified: true,
  },
  {
    name: 'Dr. Mahmudul Islam',
    email: 'dr.mahmudul.seed@caresync.health',
    professionalTitle: 'Orthopedic & Spine Specialist',
    departmentSlug: 'orthopedics',
    departmentName: 'Orthopedics',
    specialization: 'Joint & Spine Orthopedics',
    experience: 13,
    registrationNumber: 'BMDC-A-58911',
    biography:
      'Experienced orthopedic specialist treating knee arthritis, lower back pain, and sports injuries.',
    medicalConditions: ['Back Pain', 'Joint Arthritis', 'Sports Injury', 'Neck Pain'],
    qualifications: [
      { degree: 'MBBS', institution: 'Mymensingh Medical College', year: 2009 },
      { degree: 'MS (Orthopedics)', institution: 'NITOR', year: 2015 },
    ],
    clinicSlug: 'dhaka-neuro-spine-center',
    clinicName: 'Dhaka Neuro & Spine Center',
    clinicAddress: 'House 28, Road 11, Dhanmondi, Dhaka 1209',
    city: 'Dhaka',
    consultationFee: 1300,
    consultationModes: ['In-Person'],
    averageRating: 4.6,
    totalReviews: 41,
    isVerified: true,
  },
  {
    name: 'Dr. Rafiqul Haque',
    email: 'dr.rafiqul.seed@caresync.health',
    professionalTitle: 'Family & General Medicine Physician',
    departmentSlug: 'general-medicine',
    departmentName: 'General Medicine',
    specialization: 'Primary Care & Chronic Disease',
    experience: 10,
    registrationNumber: 'BMDC-A-64129',
    biography:
      'Primary care physician managing diabetes, thyroid disorders, seasonal viral illnesses, and routine health checkups.',
    medicalConditions: ['Diabetes', 'Fever', 'Thyroid', 'Gastritis'],
    qualifications: [
      { degree: 'MBBS', institution: 'Rajshahi Medical College', year: 2012 },
      { degree: 'FCPS (Medicine)', institution: 'BCPS', year: 2018 },
    ],
    clinicSlug: 'caresync-national-telehealth-hub',
    clinicName: 'CareSync National Telehealth Hub',
    clinicAddress: 'Level 8, Banani Commercial Area, Dhaka 1213',
    city: 'Dhaka',
    consultationFee: 700,
    consultationModes: ['Online'],
    averageRating: 4.8,
    totalReviews: 95,
    isVerified: true,
  },
  {
    name: 'Dr. Shireen Akter',
    email: 'dr.shireen.seed@caresync.health',
    professionalTitle: 'Consultant Ophthalmologist',
    departmentSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    specialization: 'Retina & General Eye Care',
    experience: 12,
    registrationNumber: 'BMDC-A-59843',
    biography:
      'Eye specialist providing dry-eye management, diabetic retinopathy screening, and cataract pre-op evaluations.',
    medicalConditions: ['Blurred Vision', 'Dry Eyes', 'Cataract', 'Eye Strain'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sylhet MAG Osmani Medical College', year: 2010 },
      { degree: 'FCPS (Ophthalmology)', institution: 'BCPS', year: 2016 },
    ],
    clinicSlug: 'sylhet-modern-diagnostics-care',
    clinicName: 'Sylhet Modern Diagnostics & Care',
    clinicAddress: '45 Zindabazar Main Road, Sylhet 3100',
    city: 'Sylhet',
    consultationFee: 1100,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.7,
    totalReviews: 36,
    isVerified: true,
  },
] as const;

export interface CatalogSeedSummary {
  departmentsUpserted: number;
  clinicsUpserted: number;
  specialistsCreated: number;
  specialistsSkipped: number;
}

export async function runCatalogSeed(
  rawEnv: Record<string, string | undefined> = process.env,
): Promise<CatalogSeedSummary> {
  if (rawEnv.NODE_ENV === 'production' && rawEnv.DEMO_SEED_ENABLED !== 'true') {
    throw new Error(
      'Refusing to run catalog seed in production unless DEMO_SEED_ENABLED=true is explicitly set.',
    );
  }

  let departmentsUpserted = 0;
  const deptIdBySlug = new Map<string, string>();
  for (const dept of INITIAL_DEPARTMENTS) {
    const doc = await Department.findOneAndUpdate(
      { slug: dept.slug },
      { $setOnInsert: dept },
      { upsert: true, new: true },
    );
    deptIdBySlug.set(dept.slug, doc._id.toString());
    departmentsUpserted += 1;
  }

  let clinicsUpserted = 0;
  const clinicIdBySlug = new Map<string, string>();
  for (const clinic of INITIAL_CLINICS) {
    const doc = await Clinic.findOneAndUpdate(
      { slug: clinic.slug },
      { $setOnInsert: clinic },
      { upsert: true, new: true },
    );
    clinicIdBySlug.set(clinic.slug, doc._id.toString());
    clinicsUpserted += 1;
  }

  let specialistsCreated = 0;
  let specialistsSkipped = 0;

  // Random non-reusable password for seeded showcase doctors unless provided via env
  const seedPassword =
    rawEnv.DEMO_OPERATOR_PASSWORD?.trim() || `Seed-${crypto.randomBytes(12).toString('hex')}Aa1`;
  const passwordHash = await hashPassword(seedPassword);

  for (const spec of INITIAL_SPECIALISTS) {
    const existingProfile = await DoctorProfile.findOne({
      registrationNumber: spec.registrationNumber,
    }).lean();
    if (existingProfile) {
      specialistsSkipped += 1;
      continue;
    }

    let user = await User.findOne({ email: spec.email.toLowerCase() });
    if (!user) {
      user = await User.create({
        name: spec.name,
        email: spec.email.toLowerCase(),
        password: passwordHash,
        profileImage: null,
        role: USER_ROLE.OPERATOR,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        authProvider: 'local',
        googleId: null,
        isEmailVerified: true,
        professionalApplicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
        isVerified: spec.isVerified,
        tokenVersion: 0,
      });
    }

    await DoctorProfile.create({
      userId: user._id,
      professionalTitle: spec.professionalTitle,
      departmentId: deptIdBySlug.get(spec.departmentSlug) ?? spec.departmentSlug,
      departmentName: spec.departmentName,
      specialization: spec.specialization,
      qualifications: spec.qualifications,
      experience: spec.experience,
      registrationNumber: spec.registrationNumber,
      biography: spec.biography,
      clinicalInterests: spec.medicalConditions,
      medicalConditions: spec.medicalConditions,
      languages: ['English', 'Bengali'],
      clinicId: clinicIdBySlug.get(spec.clinicSlug) ?? spec.clinicSlug,
      clinicName: spec.clinicName,
      clinicAddress: spec.clinicAddress,
      city: spec.city,
      consultationFee: spec.consultationFee,
      feeVariesBySlot: false,
      consultationModes: spec.consultationModes,
      averageRating: spec.averageRating,
      totalReviews: spec.totalReviews,
      documentIds: [],
      applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
      isVerified: spec.isVerified,
      submittedAt: new Date(),
      reviewedAt: new Date(),
    });

    specialistsCreated += 1;
  }

  return {
    departmentsUpserted,
    clinicsUpserted,
    specialistsCreated,
    specialistsSkipped,
  };
}

const isEntryPoint =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isEntryPoint) {
  (async () => {
    const env = loadEnv();
    await connectDatabase(env.mongodbUri);
    try {
      const summary = await runCatalogSeed(process.env);
      logger.info('Catalog seed completed successfully.', { ...summary });
    } finally {
      await disconnectDatabase();
    }
  })().catch((error: unknown) => {
    const detail =
      error instanceof Error ? maskSensitiveText(error.message) : 'Catalog seed failed';
    logger.error('Catalog seed failed.', { detail });
    process.exit(1);
  });
}
