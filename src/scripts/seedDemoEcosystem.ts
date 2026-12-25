import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { loadEnv } from '../config/env.js';
import type { ConsultationMode, SupportTicketStatus } from '../constants/app.constants.js';
import { Appointment } from '../modules/appointments/appointment.model.js';
import { Clinic } from '../modules/clinics/clinic.model.js';
import { Prescription } from '../modules/consultations/consultation.model.js';
import { Department } from '../modules/departments/department.model.js';
import { DoctorProfile } from '../modules/operator/operator.model.js';
import { Payment } from '../modules/payments/payment.model.js';
import { Review } from '../modules/reviews/review.model.js';
import { SavedSpecialist } from '../modules/savedSpecialists/savedSpecialist.model.js';
import { ConsultationSlot } from '../modules/slots/slot.model.js';
import { SupportTicket } from '../modules/support/support.model.js';
import {
  ACCOUNT_STATUS,
  DOCTOR_APPLICATION_STATUS,
  USER_ROLE,
} from '../modules/users/user.constants.js';
import { User } from '../modules/users/user.model.js';
import { formatUtcToDhakaDate, parseDhakaSlotInterval } from '../utils/dhakaTime.js';
import { logger, maskSensitiveText } from '../utils/logger.js';
import { hashPassword } from '../utils/password.js';
import { runCatalogSeed } from './seedCatalog.js';

const DOCTOR_PORTRAITS = [
  '/images/doctors/doctor-1.jpg',
  '/images/doctors/doctor-2.jpg',
  '/images/doctors/doctor-3.jpg',
  '/images/doctors/doctor-4.jpg',
  '/images/hero/hero-specialist.jpg',
] as const;

const CLINIC_IMAGES: Record<string, string> = {
  'united-heart-vascular-care': '/images/about/clinic-1.jpg',
  'dhaka-neuro-spine-center': '/images/auth/login-clinic.jpg',
  'chattogram-family-child-care': '/images/auth/register-clinic.jpg',
  'sylhet-modern-diagnostics-care': '/images/about/about-consultation.jpg',
  'caresync-national-telehealth-hub': '/images/healthcare/telehealth-consult.jpg',
  'rajshahi-specialty-medical-center': '/images/about/about-team.jpg',
};

const EXTRA_CLINIC = {
  name: 'Rajshahi Specialty Medical Center',
  slug: 'rajshahi-specialty-medical-center',
  category: 'Hospital' as const,
  description:
    'Regional multispecialty center serving northern Bangladesh with pediatrics, internal medicine, and digital diagnostic follow-ups.',
  image: '/images/about/about-team.jpg',
  city: 'Rajshahi',
  address: '112 Station Road, Shaheb Bazar, Rajshahi 6100',
  departmentSlugs: ['pediatrics', 'internal-medicine', 'orthopedics', 'general-medicine'],
  availableServices: [
    'Pediatric Outpatient & Vaccination',
    'Internal Medicine & Metabolic Lab',
    'Digital Telehealth Follow-Up Suite',
  ],
  consultationModes: ['In-Person', 'Online'] as ConsultationMode[],
  phone: '+880 721-775-410',
  email: 'desk@rajshahispecialty-demo.caresync.health',
  openingHours: 'Sat - Thu: 8:00 AM - 9:00 PM',
  coordinates: { lat: 24.3636, lng: 88.6241 },
  isActive: true,
};

interface ExtraSpecialistSpec {
  name: string;
  email: string;
  profileImage: string;
  phone: string;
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
  experienceHistory: Array<{
    position: string;
    institution: string;
    period: string;
  }>;
  clinicSlug: string;
  clinicName: string;
  clinicAddress: string;
  city: string;
  consultationFee: number;
  consultationModes: ConsultationMode[];
  applicationStatus: 'approved' | 'pending';
  isVerified: boolean;
  averageRating: number | null;
  totalReviews: number;
  monthsAgoJoined: number;
}

const EXTRA_SPECIALISTS: readonly ExtraSpecialistSpec[] = [
  {
    name: 'Dr. Kamal Hossain',
    email: 'doctor@caresync.com',
    profileImage: '/images/hero/hero-specialist.jpg',
    phone: '+8801711002201',
    professionalTitle: 'Senior Consultant, Internal Medicine',
    departmentSlug: 'internal-medicine',
    departmentName: 'Internal Medicine',
    specialization: 'Adult Internal Medicine & Cardiometabolic Care',
    experience: 15,
    registrationNumber: 'BMDC-A-51209',
    biography:
      'Board-certified internal medicine consultant specializing in hypertension, type 2 diabetes, thyroid disorders, and preventive adult care across clinic and telehealth visits.',
    medicalConditions: ['Diabetes', 'Hypertension', 'Thyroid Disorders', 'Chronic Fatigue'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2007 },
      {
        degree: 'FCPS (Medicine)',
        specialization: 'Internal Medicine',
        institution: 'BCPS',
        year: 2013,
      },
      { degree: 'MACP', institution: 'American College of Physicians', year: 2018 },
    ],
    experienceHistory: [
      {
        position: 'Senior Consultant, Internal Medicine',
        institution: 'United Heart & Vascular Care',
        period: '2019 - Present',
      },
      {
        position: 'Associate Professor of Medicine',
        institution: 'Dhaka Medical College Hospital',
        period: '2014 - 2019',
      },
    ],
    clinicSlug: 'united-heart-vascular-care',
    clinicName: 'United Heart & Vascular Care',
    clinicAddress: 'Plot 15, Road 71, Gulshan-2, Dhaka 1212',
    city: 'Dhaka',
    consultationFee: 1300,
    consultationModes: ['Online', 'In-Person'],
    applicationStatus: 'approved',
    isVerified: true,
    averageRating: 4.9,
    totalReviews: 6,
    monthsAgoJoined: 4,
  },
  {
    name: 'Dr. Rezwanul Kabir',
    email: 'dr.rezwanul.seed@caresync.health',
    profileImage: '/images/doctors/doctor-2.jpg',
    phone: '+8801711002202',
    professionalTitle: 'Consultant, Internal & Preventive Medicine',
    departmentSlug: 'internal-medicine',
    departmentName: 'Internal Medicine',
    specialization: 'Metabolic & Respiratory Medicine',
    experience: 10,
    registrationNumber: 'BMDC-A-63940',
    biography:
      'Evidence-based internal medicine specialist offering longitudinal care for asthma, metabolic syndrome, and post-viral recovery via CareSync telehealth.',
    medicalConditions: ['Asthma', 'Metabolic Syndrome', 'Anemia', 'Persistent Cough'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2012 },
      { degree: 'MD (Internal Medicine)', institution: 'BSMMU', year: 2018 },
    ],
    experienceHistory: [
      {
        position: 'Consultant Physician',
        institution: 'CareSync National Telehealth Hub',
        period: '2021 - Present',
      },
    ],
    clinicSlug: 'caresync-national-telehealth-hub',
    clinicName: 'CareSync National Telehealth Hub',
    clinicAddress: 'Level 8, Banani Commercial Area, Dhaka 1213',
    city: 'Dhaka',
    consultationFee: 1150,
    consultationModes: ['Online', 'In-Person'],
    applicationStatus: 'approved',
    isVerified: true,
    averageRating: 4.8,
    totalReviews: 29,
    monthsAgoJoined: 3,
  },
  {
    name: 'Dr. Meher Afroz',
    email: 'dr.meher.seed@caresync.health',
    profileImage: '/images/doctors/doctor-1.jpg',
    phone: '+8801711002203',
    professionalTitle: 'Associate Consultant Cardiologist',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    specialization: 'Women Heart Health & Echocardiography',
    experience: 9,
    registrationNumber: 'BMDC-A-67421',
    biography:
      'Cardiologist dedicated to early cardiovascular screening, gestational hypertension follow-up, and ECG interpretation for patients across Sylhet and nationwide.',
    medicalConditions: ['Palpitations', 'Blood Pressure', 'Cholesterol', 'Chest Discomfort'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sylhet MAG Osmani Medical College', year: 2013 },
      { degree: 'MD (Cardiology)', institution: 'NICVD', year: 2019 },
    ],
    experienceHistory: [
      {
        position: 'Associate Consultant',
        institution: 'Sylhet Modern Diagnostics & Care',
        period: '2020 - Present',
      },
    ],
    clinicSlug: 'sylhet-modern-diagnostics-care',
    clinicName: 'Sylhet Modern Diagnostics & Care',
    clinicAddress: '45 Zindabazar Main Road, Sylhet 3100',
    city: 'Sylhet',
    consultationFee: 1350,
    consultationModes: ['Online', 'In-Person'],
    applicationStatus: 'approved',
    isVerified: true,
    averageRating: 4.8,
    totalReviews: 44,
    monthsAgoJoined: 3,
  },
  {
    name: 'Dr. Ashraful Alam',
    email: 'dr.ashraful.seed@caresync.health',
    profileImage: '/images/doctors/doctor-4.jpg',
    phone: '+8801711002204',
    professionalTitle: 'Orthopedic & Sports Trauma Specialist',
    departmentSlug: 'orthopedics',
    departmentName: 'Orthopedics',
    specialization: 'Sports Medicine & Joint Preservation',
    experience: 11,
    registrationNumber: 'BMDC-A-62105',
    biography:
      'Orthopedic consultant managing knee ligament injuries, shoulder impingement, posture-related back strain, and post-operative rehabilitation.',
    medicalConditions: ['Knee Pain', 'Shoulder Strain', 'Ligament Injury', 'Sciatica'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2011 },
      { degree: 'MS (Orthopedics)', institution: 'BSMMU', year: 2017 },
    ],
    experienceHistory: [
      {
        position: 'Consultant Orthopedics',
        institution: 'Chattogram Family & Child Care',
        period: '2018 - Present',
      },
    ],
    clinicSlug: 'chattogram-family-child-care',
    clinicName: 'Chattogram Family & Child Care',
    clinicAddress: '92 O.R. Nizam Road, GEC Circle, Chattogram 4000',
    city: 'Chattogram',
    consultationFee: 1200,
    consultationModes: ['In-Person', 'Online'],
    applicationStatus: 'approved',
    isVerified: true,
    averageRating: 4.7,
    totalReviews: 38,
    monthsAgoJoined: 2,
  },
  {
    name: 'Dr. Sabrina Yasmin',
    email: 'dr.sabrina.seed@caresync.health',
    profileImage: '/images/doctors/doctor-3.jpg',
    phone: '+8801711002205',
    professionalTitle: 'Consultant Pediatrician & Neonatologist',
    departmentSlug: 'pediatrics',
    departmentName: 'Pediatrics',
    specialization: 'Infant Nutrition & Pediatric Care',
    experience: 8,
    registrationNumber: 'BMDC-A-71890',
    biography:
      'Pediatric specialist focusing on infant milestones, seasonal respiratory care, feeding counseling, and parent-friendly online check-ins.',
    medicalConditions: ['Infant Care', 'Childhood Cough', 'Growth Milestones', 'Skin Rash'],
    qualifications: [
      { degree: 'MBBS', institution: 'Rajshahi Medical College', year: 2014 },
      { degree: 'FCPS (Pediatrics)', institution: 'BCPS', year: 2020 },
    ],
    experienceHistory: [
      {
        position: 'Consultant Pediatrician',
        institution: 'Rajshahi Specialty Medical Center',
        period: '2020 - Present',
      },
    ],
    clinicSlug: 'rajshahi-specialty-medical-center',
    clinicName: 'Rajshahi Specialty Medical Center',
    clinicAddress: '112 Station Road, Shaheb Bazar, Rajshahi 6100',
    city: 'Rajshahi',
    consultationFee: 850,
    consultationModes: ['Online', 'In-Person'],
    applicationStatus: 'approved',
    isVerified: true,
    averageRating: 4.9,
    totalReviews: 51,
    monthsAgoJoined: 2,
  },
  // Two Pending Doctor Applications for Admin Verification Review
  {
    name: 'Dr. Nafisa Tabassum',
    email: 'dr.nafisa.pending@caresync.health',
    profileImage: '/images/doctors/doctor-3.jpg',
    phone: '+8801711002291',
    professionalTitle: 'Dermatology & Allergy Specialist',
    departmentSlug: 'dermatology',
    departmentName: 'Dermatology',
    specialization: 'Pediatric & Adult Dermatology',
    experience: 6,
    registrationNumber: 'BMDC-A-82314',
    biography:
      'Clinical dermatologist applying to join CareSync for teledermatology and outpatient skin allergy consultations.',
    medicalConditions: ['Psoriasis', 'Contact Dermatitis', 'Acne Scars'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2016 },
      { degree: 'DDV', institution: 'BSMMU', year: 2021 },
    ],
    experienceHistory: [
      {
        position: 'Registrar, Dermatology',
        institution: 'Dhaka Medical College Hospital',
        period: '2021 - Present',
      },
    ],
    clinicSlug: 'caresync-national-telehealth-hub',
    clinicName: 'CareSync National Telehealth Hub',
    clinicAddress: 'Level 8, Banani Commercial Area, Dhaka 1213',
    city: 'Dhaka',
    consultationFee: 950,
    consultationModes: ['Online'],
    applicationStatus: 'pending',
    isVerified: false,
    averageRating: null,
    totalReviews: 0,
    monthsAgoJoined: 0,
  },
  {
    name: 'Dr. Sazzadul Karim',
    email: 'dr.sazzadul.pending@caresync.health',
    profileImage: '/images/doctors/doctor-2.jpg',
    phone: '+8801711002292',
    professionalTitle: 'Clinical Neurologist',
    departmentSlug: 'neurology',
    departmentName: 'Neurology',
    specialization: 'Neurovascular & Headache Medicine',
    experience: 7,
    registrationNumber: 'BMDC-A-84902',
    biography:
      'Neurologist focusing on tension headaches, peripheral neuropathy, and preventive stroke education.',
    medicalConditions: ['Cluster Headache', 'Tingling & Numbness', 'Sleep Disorders'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2015 },
      { degree: 'MD (Neurology)', institution: 'BSMMU', year: 2022 },
    ],
    experienceHistory: [
      {
        position: 'Assistant Registrar',
        institution: 'Chattogram Medical College Hospital',
        period: '2022 - Present',
      },
    ],
    clinicSlug: 'chattogram-family-child-care',
    clinicName: 'Chattogram Family & Child Care',
    clinicAddress: '92 O.R. Nizam Road, GEC Circle, Chattogram 4000',
    city: 'Chattogram',
    consultationFee: 1250,
    consultationModes: ['Online', 'In-Person'],
    applicationStatus: 'pending',
    isVerified: false,
    averageRating: null,
    totalReviews: 0,
    monthsAgoJoined: 0,
  },
];

const EXTRA_PATIENTS = [
  {
    name: 'Nusrat Jahan',
    email: 'nusrat.patient@caresync.health',
    phone: '+8801712345601',
    monthsAgo: 4,
  },
  {
    name: 'Tariqul Islam',
    email: 'tariqul.patient@caresync.health',
    phone: '+8801712345602',
    monthsAgo: 3,
  },
  {
    name: 'Farjana Akter',
    email: 'farjana.patient@caresync.health',
    phone: '+8801712345603',
    monthsAgo: 2,
  },
  {
    name: 'Mahmudul Hasan',
    email: 'mahmudul.patient@caresync.health',
    phone: '+8801712345604',
    monthsAgo: 1,
  },
] as const;

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

function daysAgo(days: number): Date {
  return addDays(new Date(), -days);
}

export async function runDemoEcosystemSeed(
  rawEnv: Record<string, string | undefined> = process.env,
): Promise<Record<string, number>> {
  if (rawEnv.NODE_ENV === 'production' && rawEnv.DEMO_SEED_ENABLED !== 'true') {
    throw new Error(
      'Refusing to run demo ecosystem seed in production unless DEMO_SEED_ENABLED=true.',
    );
  }

  // 1. Ensure base catalog exists first
  await runCatalogSeed(rawEnv);

  // 2. Upsert extra clinic & apply crisp local clinic photos to all clinics
  await Clinic.findOneAndUpdate(
    { slug: EXTRA_CLINIC.slug },
    { $setOnInsert: EXTRA_CLINIC },
    { upsert: true, returnDocument: 'after' },
  );

  for (const [slug, image] of Object.entries(CLINIC_IMAGES)) {
    await Clinic.updateOne({ slug }, { $set: { image } });
  }

  const allDepartments = await Department.find({}).lean();
  const deptBySlug = new Map(allDepartments.map((d) => [d.slug, d]));

  const allClinics = await Clinic.find({}).lean();
  const clinicBySlug = new Map(allClinics.map((c) => [c.slug, c]));

  // 3. Assign portraits & rich metadata to existing base catalog doctors
  const baseDoctorEmails = [
    { email: 'dr.farhana.seed@caresync.health', img: DOCTOR_PORTRAITS[0], phone: '+8801711100001' },
    { email: 'dr.tanvir.seed@caresync.health', img: DOCTOR_PORTRAITS[1], phone: '+8801711100002' },
    { email: 'dr.nusrat.seed@caresync.health', img: DOCTOR_PORTRAITS[2], phone: '+8801711100003' },
    { email: 'dr.samira.seed@caresync.health', img: DOCTOR_PORTRAITS[0], phone: '+8801711100004' },
    {
      email: 'dr.mahmudul.seed@caresync.health',
      img: DOCTOR_PORTRAITS[3],
      phone: '+8801711100005',
    },
    { email: 'dr.rafiqul.seed@caresync.health', img: DOCTOR_PORTRAITS[4], phone: '+8801711100006' },
    { email: 'dr.shireen.seed@caresync.health', img: DOCTOR_PORTRAITS[2], phone: '+8801711100007' },
  ];

  for (const item of baseDoctorEmails) {
    await User.updateOne(
      { email: item.email },
      { $set: { profileImage: item.img, phone: item.phone } },
    );
  }

  // 4. Seed extra specialists (including upgrading doctor@caresync.com to Approved & Verified!) + pending doctors
  const defaultPassword =
    rawEnv.DEMO_OPERATOR_PASSWORD?.trim() || `Seed-${crypto.randomBytes(8).toString('hex')}Aa1`;
  const defaultHash = await hashPassword(defaultPassword);

  let extraDoctorsUpserted = 0;
  for (const spec of EXTRA_SPECIALISTS) {
    const emailLower = spec.email.toLowerCase();
    let user = await User.findOne({ email: emailLower });

    const createdDate = spec.monthsAgoJoined > 0 ? daysAgo(spec.monthsAgoJoined * 30) : new Date();
    if (!user) {
      user = await User.create({
        name: spec.name,
        email: emailLower,
        password: defaultHash,
        profileImage: spec.profileImage,
        phone: spec.phone,
        bio: spec.biography,
        role: USER_ROLE.OPERATOR,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        authProvider: 'local',
        googleId: null,
        isEmailVerified: true,
        professionalApplicationStatus:
          spec.applicationStatus === 'approved'
            ? DOCTOR_APPLICATION_STATUS.APPROVED
            : DOCTOR_APPLICATION_STATUS.PENDING,
        isVerified: spec.isVerified,
        tokenVersion: 0,
        createdAt: createdDate,
      });
    } else {
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            name: spec.name,
            profileImage: spec.profileImage,
            phone: spec.phone,
            bio: spec.biography,
            professionalApplicationStatus:
              spec.applicationStatus === 'approved'
                ? DOCTOR_APPLICATION_STATUS.APPROVED
                : DOCTOR_APPLICATION_STATUS.PENDING,
            isVerified: spec.isVerified,
          },
        },
      );
    }

    const dept = deptBySlug.get(spec.departmentSlug);
    const clinic = clinicBySlug.get(spec.clinicSlug);

    await DoctorProfile.findOneAndUpdate(
      { userId: user._id },
      {
        $setOnInsert: {
          userId: user._id,
          professionalTitle: spec.professionalTitle,
          departmentId: dept ? dept._id.toString() : spec.departmentSlug,
          departmentName: spec.departmentName,
          specialization: spec.specialization,
          qualifications: spec.qualifications,
          experience: spec.experience,
          registrationNumber: spec.registrationNumber,
          biography: spec.biography,
          clinicalInterests: spec.medicalConditions,
          medicalConditions: spec.medicalConditions,
          experienceHistory: spec.experienceHistory,
          languages: ['English', 'Bengali'],
          clinicId: clinic ? clinic._id.toString() : spec.clinicSlug,
          clinicName: spec.clinicName,
          clinicAddress: spec.clinicAddress,
          city: spec.city,
          consultationFee: spec.consultationFee,
          feeVariesBySlot: false,
          consultationModes: spec.consultationModes,
          averageRating: spec.averageRating,
          totalReviews: spec.totalReviews,
          documentIds: [],
          applicationStatus:
            spec.applicationStatus === 'approved'
              ? DOCTOR_APPLICATION_STATUS.APPROVED
              : DOCTOR_APPLICATION_STATUS.PENDING,
          isVerified: spec.isVerified,
          submittedAt: createdDate,
          reviewedAt: spec.applicationStatus === 'approved' ? createdDate : null,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    extraDoctorsUpserted += 1;
  }

  // 5. Ensure demo patients exist (patient@caresync.com + 4 additional patients for analytics & testimonials)
  const patientPass = rawEnv.DEMO_PATIENT_PASSWORD?.trim() || 'Patient@1234';
  const patientHash = await hashPassword(patientPass);

  const primaryPatient = await User.findOneAndUpdate(
    { email: 'patient@caresync.com' },
    {
      $setOnInsert: {
        email: 'patient@caresync.com',
        password: patientHash,
        role: USER_ROLE.PATIENT,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        authProvider: 'local',
        googleId: null,
        isEmailVerified: true,
        professionalApplicationStatus: DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED,
        isVerified: false,
        tokenVersion: 0,
      },
      $set: {
        name: 'Amina Rahman',
        phone: '+8801711998877',
        bio: 'Regular preventive healthcare member based in Dhaka.',
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  const patientUsers = [primaryPatient];
  for (const p of EXTRA_PATIENTS) {
    const existing = await User.findOne({ email: p.email });
    if (existing) {
      patientUsers.push(existing);
    } else {
      const created = await User.create({
        name: p.name,
        email: p.email,
        password: patientHash,
        profileImage: null,
        phone: p.phone,
        role: USER_ROLE.PATIENT,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        authProvider: 'local',
        googleId: null,
        isEmailVerified: true,
        professionalApplicationStatus: DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED,
        isVerified: false,
        tokenVersion: 0,
        createdAt: daysAgo(p.monthsAgo * 28),
      });
      patientUsers.push(created);
    }
  }

  // 6. Seed upcoming open ConsultationSlots (next 10 days) for ALL approved verified doctors
  const approvedProfiles = await DoctorProfile.find({
    applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
    isVerified: true,
  }).lean();

  const doctorUsers = await User.find({
    _id: { $in: approvedProfiles.map((p) => p.userId) },
  }).lean();
  const userById = new Map(doctorUsers.map((u) => [u._id.toString(), u]));
  const profileByUserEmail = new Map<string, (typeof approvedProfiles)[number]>();
  for (const prof of approvedProfiles) {
    const u = userById.get(prof.userId.toString());
    if (u) profileByUserEmail.set(u.email.toLowerCase(), prof);
  }

  const slotTemplates: Array<{ start: string; end: string; preferredMode: ConsultationMode }> = [
    { start: '10:00', end: '10:30', preferredMode: 'Online' },
    { start: '11:00', end: '11:30', preferredMode: 'In-Person' },
    { start: '15:30', end: '16:00', preferredMode: 'Online' },
    { start: '17:30', end: '18:00', preferredMode: 'In-Person' },
    { start: '20:00', end: '20:30', preferredMode: 'Online' },
  ];

  let openSlotsUpserted = 0;
  const now = new Date();
  for (const prof of approvedProfiles) {
    const docUser = userById.get(prof.userId.toString());
    if (!docUser) continue;

    for (let dayOffset = 0; dayOffset < 10; dayOffset += 1) {
      const targetDateStr = formatUtcToDhakaDate(addDays(now, dayOffset));
      for (const tpl of slotTemplates) {
        const { startAt, endAt } = parseDhakaSlotInterval({
          date: targetDateStr,
          startTime: tpl.start,
          endTime: tpl.end,
        });
        // Only seed future open slots
        if (startAt.getTime() <= now.getTime() + 45 * 60 * 1000) continue;

        const mode: ConsultationMode = prof.consultationModes.includes(tpl.preferredMode)
          ? tpl.preferredMode
          : (prof.consultationModes[0] ?? 'Online');

        const existingSlot = await ConsultationSlot.findOne({
          doctorId: prof._id,
          startAt,
          endAt,
        }).lean();

        if (!existingSlot) {
          await ConsultationSlot.create({
            doctorId: prof._id,
            doctorUserId: prof.userId,
            doctorName: docUser.name,
            clinicId: prof.clinicId ?? null,
            clinicName: prof.clinicName ?? null,
            clinicAddress: prof.clinicAddress ?? null,
            startAt,
            endAt,
            consultationFee: prof.consultationFee,
            consultationMode: mode,
            status: 'available',
            appointmentId: null,
            holdExpiresAt: null,
          });
          openSlotsUpserted += 1;
        }
      }
    }
  }

  // 7. Seed realistic Completed Appointments, Verified Paid Payments, Issued Prescriptions & Public Reviews
  interface SeedVisitPlan {
    ref: string;
    invoiceNo: string;
    txId: string;
    payRef: string;
    rxRef: string;
    doctorEmail: string;
    patientIndex: number;
    daysBack: number;
    dhakaStart: string;
    dhakaEnd: string;
    mode: ConsultationMode;
    paymentMethod: string;
    symptoms: string;
    medicalHistory: string;
    assessment: string;
    medicines: Array<{
      name: string;
      strength: string;
      dose: string;
      frequency: string;
      duration: string;
      route: string;
      instructions: string;
    }>;
    rating: number;
    reviewComment: string;
  }

  const completedPlans: SeedVisitPlan[] = [
    // 6 Completed visits for doctor@caresync.com (Dr. Kamal Hossain) across last 4 months for rich Operator Analytics!
    {
      ref: 'CS-APT-SEED-001',
      invoiceNo: 'INV-2026-9001',
      txId: 'TXN-SEED-2026-001',
      payRef: 'REF-SEED-2026-001',
      rxRef: 'RX-2026-9001',
      doctorEmail: 'doctor@caresync.com',
      patientIndex: 0,
      daysBack: 92,
      dhakaStart: '10:00',
      dhakaEnd: '10:30',
      mode: 'Online',
      paymentMethod: 'bKash',
      symptoms: 'Persistent fatigue and elevated morning blood pressure readings.',
      medicalHistory: 'Family history of hypertension.',
      assessment: 'Stage 1 essential hypertension; advised home BP log and lifestyle adjustments.',
      medicines: [
        {
          name: 'Amlodipine',
          strength: '5mg',
          dose: '1 tablet',
          frequency: 'Once daily (morning)',
          duration: '30 days',
          route: 'Oral',
          instructions: 'Take after breakfast with water.',
        },
        {
          name: 'Vitamin D3',
          strength: '2000 IU',
          dose: '1 capsule',
          frequency: 'Once daily',
          duration: '60 days',
          route: 'Oral',
          instructions: 'Take with main meal.',
        },
      ],
      rating: 5,
      reviewComment:
        'Dr. Kamal explained my blood pressure readings clearly and gave a very practical plan.',
    },
    {
      ref: 'CS-APT-SEED-002',
      invoiceNo: 'INV-2026-9002',
      txId: 'TXN-SEED-2026-002',
      payRef: 'REF-SEED-2026-002',
      rxRef: 'RX-2026-9002',
      doctorEmail: 'doctor@caresync.com',
      patientIndex: 1,
      daysBack: 64,
      dhakaStart: '11:00',
      dhakaEnd: '11:30',
      mode: 'In-Person',
      paymentMethod: 'Visa Card',
      symptoms: 'Fasting blood sugar checkup and mild post-meal tiredness.',
      medicalHistory: 'Borderline pre-diabetes detected 6 months ago.',
      assessment: 'Impaired fasting glucose; structured diet, walking regimen, and HbA1c re-check.',
      medicines: [
        {
          name: 'Metformin XR',
          strength: '500mg',
          dose: '1 tablet',
          frequency: 'Once daily (dinner)',
          duration: '30 days',
          route: 'Oral',
          instructions: 'Take immediately after evening meal.',
        },
      ],
      rating: 5,
      reviewComment: 'Thorough physical exam and zero rush during the clinic consultation.',
    },
    {
      ref: 'CS-APT-SEED-003',
      invoiceNo: 'INV-2026-9003',
      txId: 'TXN-SEED-2026-003',
      payRef: 'REF-SEED-2026-003',
      rxRef: 'RX-2026-9003',
      doctorEmail: 'doctor@caresync.com',
      patientIndex: 2,
      daysBack: 41,
      dhakaStart: '16:00',
      dhakaEnd: '16:30',
      mode: 'Online',
      paymentMethod: 'Nagad',
      symptoms: 'Thyroid lab report review and mild weight fluctuation.',
      medicalHistory: 'Hypothyroidism managed since 2024.',
      assessment: 'Subclinical TSH elevation; adjusted morning levothyroxine dose.',
      medicines: [
        {
          name: 'Levothyroxine',
          strength: '50mcg',
          dose: '1 tablet',
          frequency: 'Once daily (empty stomach)',
          duration: '60 days',
          route: 'Oral',
          instructions: 'Take 30 minutes before breakfast.',
        },
      ],
      rating: 5,
      reviewComment: 'Super smooth video visit and instant digital prescription download.',
    },
    {
      ref: 'CS-APT-SEED-004',
      invoiceNo: 'INV-2026-9004',
      txId: 'TXN-SEED-2026-004',
      payRef: 'REF-SEED-2026-004',
      rxRef: 'RX-2026-9004',
      doctorEmail: 'doctor@caresync.com',
      patientIndex: 3,
      daysBack: 22,
      dhakaStart: '18:00',
      dhakaEnd: '18:30',
      mode: 'Online',
      paymentMethod: 'bKash',
      symptoms: 'Post-viral cough lasting 10 days with mild throat irritation.',
      medicalHistory: 'No known drug allergies.',
      assessment: 'Post-infectious airway hyperreactivity; clear chest auscultation reported.',
      medicines: [
        {
          name: 'Montelukast',
          strength: '10mg',
          dose: '1 tablet',
          frequency: 'Once nightly',
          duration: '14 days',
          route: 'Oral',
          instructions: 'Take before bedtime.',
        },
      ],
      rating: 4,
      reviewComment: 'Very attentive listening and helpful follow-up instructions.',
    },
    {
      ref: 'CS-APT-SEED-005',
      invoiceNo: 'INV-2026-9005',
      txId: 'TXN-SEED-2026-005',
      payRef: 'REF-SEED-2026-005',
      rxRef: 'RX-2026-9005',
      doctorEmail: 'doctor@caresync.com',
      patientIndex: 4,
      daysBack: 9,
      dhakaStart: '10:30',
      dhakaEnd: '11:00',
      mode: 'In-Person',
      paymentMethod: 'Mastercard',
      symptoms: 'Annual executive health checkup and lipid profile review.',
      medicalHistory: 'Mildly elevated LDL cholesterol.',
      assessment:
        'Good overall cardiovascular profile; dietary omega-3 and follow-up lipid panel in 3 months.',
      medicines: [
        {
          name: 'Rosuvastatin',
          strength: '10mg',
          dose: '1 tablet',
          frequency: 'Once nightly',
          duration: '30 days',
          route: 'Oral',
          instructions: 'Take at night after dinner.',
        },
      ],
      rating: 5,
      reviewComment: 'Professional clinic experience and clear explanation of every lab marker.',
    },
    {
      ref: 'CS-APT-SEED-006',
      invoiceNo: 'INV-2026-9006',
      txId: 'TXN-SEED-2026-006',
      payRef: 'REF-SEED-2026-006',
      rxRef: 'RX-2026-9006',
      doctorEmail: 'doctor@caresync.com',
      patientIndex: 0,
      daysBack: 3,
      dhakaStart: '17:00',
      dhakaEnd: '17:30',
      mode: 'Online',
      paymentMethod: 'bKash',
      symptoms: '3-month blood pressure follow-up; readings now well controlled.',
      medicalHistory: 'Stage 1 hypertension on Amlodipine 5mg.',
      assessment: 'Well-controlled hypertension (122/78 mmHg average); continue current regimen.',
      medicines: [
        {
          name: 'Amlodipine',
          strength: '5mg',
          dose: '1 tablet',
          frequency: 'Once daily (morning)',
          duration: '60 days',
          route: 'Oral',
          instructions: 'Continue morning dose and monitor weekly.',
        },
      ],
      rating: 5,
      reviewComment:
        'Continuity of care on CareSync is wonderful—Dr. Kamal already had my prior notes ready.',
    },
    // Completed visits across showcase specialists (populate Homepage Testimonials, Doctor Details & Admin Analytics!)
    {
      ref: 'CS-APT-SEED-007',
      invoiceNo: 'INV-2026-9007',
      txId: 'TXN-SEED-2026-007',
      payRef: 'REF-SEED-2026-007',
      rxRef: 'RX-2026-9007',
      doctorEmail: 'dr.farhana.seed@caresync.health',
      patientIndex: 0,
      daysBack: 35,
      dhakaStart: '11:00',
      dhakaEnd: '11:30',
      mode: 'Online',
      paymentMethod: 'bKash',
      symptoms: 'Occasional palpitations during stressful workdays and ECG check.',
      medicalHistory: 'High caffeine intake.',
      assessment: 'Benign sinus tachycardia secondary to stress/caffeine; normal baseline ECG.',
      medicines: [
        {
          name: 'Magnesium Glycinate',
          strength: '200mg',
          dose: '1 tablet',
          frequency: 'Once nightly',
          duration: '30 days',
          route: 'Oral',
          instructions: 'Reduce caffeine after 2 PM.',
        },
      ],
      rating: 5,
      reviewComment:
        'Dr. Farhana Rahman was extraordinarily calm and reassuring. Booking and PDF receipt worked effortlessly.',
    },
    {
      ref: 'CS-APT-SEED-008',
      invoiceNo: 'INV-2026-9008',
      txId: 'TXN-SEED-2026-008',
      payRef: 'REF-SEED-2026-008',
      rxRef: 'RX-2026-9008',
      doctorEmail: 'dr.tanvir.seed@caresync.health',
      patientIndex: 1,
      daysBack: 28,
      dhakaStart: '16:00',
      dhakaEnd: '16:30',
      mode: 'Online',
      paymentMethod: 'Visa Card',
      symptoms: 'Recurring one-sided migraine headaches twice a month with light sensitivity.',
      medicalHistory: 'Long screen exposure.',
      assessment:
        'Migraine without aura; abortive therapy plus hydration and sleep hygiene protocol.',
      medicines: [
        {
          name: 'Naproxen Sodium',
          strength: '500mg',
          dose: '1 tablet',
          frequency: 'At onset of migraine',
          duration: 'As needed (max 2/week)',
          route: 'Oral',
          instructions: 'Take with food.',
        },
        {
          name: 'Esomeprazole',
          strength: '20mg',
          dose: '1 capsule',
          frequency: 'Before Naproxen',
          duration: 'As needed',
          route: 'Oral',
          instructions: 'For gastric protection.',
        },
      ],
      rating: 5,
      reviewComment:
        'Finally found relief from my recurring migraines. Clear digital prescription and timely video call.',
    },
    {
      ref: 'CS-APT-SEED-009',
      invoiceNo: 'INV-2026-9009',
      txId: 'TXN-SEED-2026-009',
      payRef: 'REF-SEED-2026-009',
      rxRef: 'RX-2026-9009',
      doctorEmail: 'dr.nusrat.seed@caresync.health',
      patientIndex: 2,
      daysBack: 19,
      dhakaStart: '10:00',
      dhakaEnd: '10:30',
      mode: 'Online',
      paymentMethod: 'Nagad',
      symptoms: 'Childhood seasonal cough and immunization schedule review for 4-year-old.',
      medicalHistory: 'Up to date on primary EPI vaccines.',
      assessment:
        'Mild viral upper respiratory tract infection; supportive hydration and fever guide.',
      medicines: [
        {
          name: 'Saline Nasal Drops',
          strength: '0.9%',
          dose: '2 drops each nostril',
          frequency: '3 times daily',
          duration: '5 days',
          route: 'Nasal',
          instructions: 'Before feeds and bedtime.',
        },
      ],
      rating: 5,
      reviewComment:
        'Dr. Nusrat Chowdhury is amazing with parents—patient, warm, and answered every question.',
    },
    {
      ref: 'CS-APT-SEED-010',
      invoiceNo: 'INV-2026-9010',
      txId: 'TXN-SEED-2026-010',
      payRef: 'REF-SEED-2026-010',
      rxRef: 'RX-2026-9010',
      doctorEmail: 'dr.samira.seed@caresync.health',
      patientIndex: 0,
      daysBack: 14,
      dhakaStart: '15:30',
      dhakaEnd: '16:00',
      mode: 'Online',
      paymentMethod: 'bKash',
      symptoms: 'Winter dry eczema flare on forearms and mild itching.',
      medicalHistory: 'Sensitive skin since childhood.',
      assessment:
        'Mild atopic dermatitis flare; barrier repair moisturizer and short topical course.',
      medicines: [
        {
          name: 'Ceramide Barrier Cream',
          strength: 'Topical',
          dose: 'Thin layer',
          frequency: 'Twice daily',
          duration: '30 days',
          route: 'Topical',
          instructions: 'Apply immediately after showering.',
        },
      ],
      rating: 5,
      reviewComment:
        'Teledermatology saved me two hours of Dhaka traffic and my skin improved within a week!',
    },
    {
      ref: 'CS-APT-SEED-011',
      invoiceNo: 'INV-2026-9011',
      txId: 'TXN-SEED-2026-011',
      payRef: 'REF-SEED-2026-011',
      rxRef: 'RX-2026-9011',
      doctorEmail: 'dr.mahmudul.seed@caresync.health',
      patientIndex: 3,
      daysBack: 11,
      dhakaStart: '11:00',
      dhakaEnd: '11:30',
      mode: 'In-Person',
      paymentMethod: 'Mastercard',
      symptoms: 'Lower back stiffness after long desk sessions.',
      medicalHistory: 'Software engineer, sedentary work.',
      assessment:
        'Mechanical lumbar strain without radiculopathy; physiotherapy and ergonomic stretches.',
      medicines: [
        {
          name: 'Etoricoxib',
          strength: '60mg',
          dose: '1 tablet',
          frequency: 'Once daily',
          duration: '5 days',
          route: 'Oral',
          instructions: 'Take after lunch.',
        },
      ],
      rating: 4,
      reviewComment:
        'Accurate diagnosis and practical ergonomic stretches instead of unnecessary imaging.',
    },
    {
      ref: 'CS-APT-SEED-012',
      invoiceNo: 'INV-2026-9012',
      txId: 'TXN-SEED-2026-012',
      payRef: 'REF-SEED-2026-012',
      rxRef: 'RX-2026-9012',
      doctorEmail: 'dr.rafiqul.seed@caresync.health',
      patientIndex: 4,
      daysBack: 6,
      dhakaStart: '20:00',
      dhakaEnd: '20:30',
      mode: 'Online',
      paymentMethod: 'bKash',
      symptoms: 'Evening acidity and post-dinner bloating for two weeks.',
      medicalHistory: 'Irregular meal timings.',
      assessment: 'Functional dyspepsia / GERD; acid suppression and earlier dinner schedule.',
      medicines: [
        {
          name: 'Esomeprazole',
          strength: '20mg',
          dose: '1 capsule',
          frequency: 'Once daily before breakfast',
          duration: '14 days',
          route: 'Oral',
          instructions: 'Avoid lying down within 2 hours of meals.',
        },
      ],
      rating: 5,
      reviewComment:
        'Fast evening online slot with Dr. Rafiqul Haque—affordable fee and super easy experience.',
    },
  ];

  let completedSeeded = 0;
  for (const plan of completedPlans) {
    const existingApt = await Appointment.findOne({ appointmentReference: plan.ref }).lean();
    if (existingApt) continue;

    const prof = profileByUserEmail.get(plan.doctorEmail.toLowerCase());
    if (!prof) continue;
    const docUser = userById.get(prof.userId.toString());
    const patUser = patientUsers[plan.patientIndex] ?? primaryPatient;
    if (!docUser || !patUser) continue;

    const visitDateStr = formatUtcToDhakaDate(daysAgo(plan.daysBack));
    const { startAt, endAt } = parseDhakaSlotInterval({
      date: visitDateStr,
      startTime: plan.dhakaStart,
      endTime: plan.dhakaEnd,
    });
    const paidAt = new Date(startAt.getTime() - 18 * 60 * 60 * 1000);

    const slot = await ConsultationSlot.findOneAndUpdate(
      { doctorId: prof._id, startAt, endAt },
      {
        $setOnInsert: {
          doctorId: prof._id,
          doctorUserId: prof.userId,
          doctorName: docUser.name,
          clinicId: prof.clinicId ?? null,
          clinicName: prof.clinicName ?? null,
          clinicAddress: prof.clinicAddress ?? null,
          startAt,
          endAt,
          consultationFee: prof.consultationFee,
          consultationMode: plan.mode,
          status: 'booked',
        },
      },
      { upsert: true, returnDocument: 'after' },
    );

    const dept = allDepartments.find(
      (d) => d._id.toString() === prof.departmentId || d.name === prof.departmentName,
    );

    const apt = await Appointment.create({
      appointmentReference: plan.ref,
      slotId: slot._id,
      patientId: patUser._id,
      patientName: patUser.name,
      patientEmail: patUser.email,
      patientPhone: patUser.phone ?? '+8801711000000',
      patientProfileImage: patUser.profileImage ?? null,
      doctorId: prof._id,
      doctorUserId: prof.userId,
      doctorName: docUser.name,
      doctorProfileImage: docUser.profileImage ?? null,
      departmentId: prof.departmentId,
      departmentName: prof.departmentName ?? dept?.name ?? 'General Medicine',
      departmentSlug: dept?.slug ?? 'general-medicine',
      doctorQualifications: prof.qualifications.map((q) => q.degree),
      doctorRegistrationNumber: prof.registrationNumber,
      doctorIsVerified: prof.isVerified,
      clinicId: prof.clinicId ?? null,
      clinicName: prof.clinicName ?? null,
      clinicCity: prof.city,
      clinicAddress: prof.clinicAddress ?? null,
      consultationMode: plan.mode,
      consultationFee: prof.consultationFee,
      currency: 'BDT',
      startAt,
      endAt,
      symptoms: plan.symptoms,
      medicalHistory: plan.medicalHistory,
      appointmentStatus: 'Completed',
      paymentStatus: 'Paid',
      consultationProgress: 'Completed',
      attendance: 'Present',
      reservationExpiresAt: null,
      paymentProcessing: false,
      paymentReference: plan.payRef,
      transactionId: plan.txId,
      paidAt,
      confirmedAt: paidAt,
      completedAt: endAt,
      meetingUrl:
        plan.mode === 'Online'
          ? `https://meet.caresync.health/room/${plan.ref.toLowerCase()}`
          : null,
      hasPrescription: true,
      hasConsultationNotes: true,
      hasReview: true,
      clinicalNotes: {
        consultationSummary: plan.assessment,
        clinicalObservations: 'Patient cooperative; vitals and reported history reviewed.',
        patientInstructions:
          'Follow prescribed medication schedule and report any adverse effects.',
        followUpNotes: 'Book routine follow-up in 4 weeks or sooner if symptoms worsen.',
        visibility: 'patient_visible',
        updatedAt: endAt,
      },
      version: 3,
      createdAt: paidAt,
    });

    const pay = await Payment.create({
      transactionId: plan.txId,
      paymentReference: plan.payRef,
      invoiceNumber: plan.invoiceNo,
      appointmentId: apt._id,
      appointmentReference: plan.ref,
      patientId: patUser._id,
      patientName: patUser.name,
      patientEmail: patUser.email,
      doctorId: prof._id,
      doctorName: docUser.name,
      doctorRegistrationNumber: prof.registrationNumber,
      departmentName: prof.departmentName ?? dept?.name ?? 'General Medicine',
      doctorProfileImage: docUser.profileImage ?? null,
      clinicName: prof.clinicName ?? null,
      clinicAddress: prof.clinicAddress ?? null,
      consultationMode: plan.mode,
      appointmentStartAt: startAt,
      appointmentEndAt: endAt,
      amount: prof.consultationFee,
      consultationFee: prof.consultationFee,
      additionalCharges: [],
      totalPaid: prof.consultationFee,
      currency: 'BDT',
      paymentStatus: 'Paid',
      gatewayStatus: 'SUCCESS',
      paymentMethod: plan.paymentMethod,
      gatewayProvider: 'SSLCommerz',
      isSandbox: true,
      paidAt,
      issuedAt: paidAt,
      createdAt: paidAt,
    });

    await Appointment.updateOne({ _id: apt._id }, { $set: { paymentId: pay._id } });
    await ConsultationSlot.updateOne(
      { _id: slot._id },
      { $set: { appointmentId: apt._id, status: 'booked' } },
    );

    await Prescription.create({
      appointmentId: apt._id,
      appointmentReference: plan.ref,
      prescriptionReference: plan.rxRef,
      status: 'issued',
      patientId: patUser._id,
      patientName: patUser.name,
      doctorId: prof._id,
      doctorUserId: prof.userId,
      doctorName: docUser.name,
      doctorProfessionalTitle: prof.professionalTitle,
      doctorQualifications: prof.qualifications.map((q) => q.degree),
      doctorRegistrationNumber: prof.registrationNumber,
      departmentName: prof.departmentName ?? dept?.name ?? 'General Medicine',
      clinicName: prof.clinicName ?? null,
      consultationDate: startAt,
      consultationMode: plan.mode,
      clinicalAssessment: plan.assessment,
      medicines: plan.medicines,
      additionalInstructions:
        'Maintain adequate hydration and balanced meals alongside medications.',
      followUpDate: formatUtcToDhakaDate(addDays(startAt, 30)),
      followUpInstructions: 'Bring updated lab reports or home reading logs to your next visit.',
      issuedAt: endAt,
      createdAt: endAt,
    });

    const nameParts = patUser.name.trim().split(/\s+/);
    const anonName =
      nameParts.length > 1
        ? `${nameParts[0]} ${nameParts[nameParts.length - 1]![0]}.`
        : patUser.name;

    await Review.create({
      appointmentId: apt._id,
      doctorId: prof._id,
      patientId: patUser._id,
      patientName: anonName,
      patientAvatar: patUser.profileImage ?? null,
      departmentName: prof.departmentName ?? dept?.name ?? 'General Medicine',
      consultationMode: plan.mode,
      rating: plan.rating,
      comment: plan.reviewComment,
      isPublic: true,
      isVerifiedConsultation: true,
      createdAt: addDays(endAt, 1),
    });

    completedSeeded += 1;
  }

  // 8. Seed Upcoming Confirmed + Paid Appointments (for Patient Overview & Doctor Queue!) + 1 Pending Unpaid Appointment
  const upcomingConfirmedSpecs = [
    {
      ref: 'CS-APT-UPCOMING-01',
      invoiceNo: 'INV-2026-9101',
      txId: 'TXN-SEED-UP-01',
      payRef: 'REF-SEED-UP-01',
      doctorEmail: 'doctor@caresync.com',
      patientIndex: 0,
      dayOffset: 1,
      dhakaStart: '10:00',
      dhakaEnd: '10:30',
      mode: 'Online' as ConsultationMode,
      symptoms: 'Quarterly diabetes & HbA1c lab report discussion.',
      medicalHistory: 'Routine preventive checkup.',
    },
    {
      ref: 'CS-APT-UPCOMING-02',
      invoiceNo: 'INV-2026-9102',
      txId: 'TXN-SEED-UP-02',
      payRef: 'REF-SEED-UP-02',
      doctorEmail: 'doctor@caresync.com',
      patientIndex: 1,
      dayOffset: 1,
      dhakaStart: '11:00',
      dhakaEnd: '11:30',
      mode: 'In-Person' as ConsultationMode,
      symptoms: 'Follow-up on fasting glucose readings and exercise plan.',
      medicalHistory: 'Impaired fasting glucose.',
    },
    {
      ref: 'CS-APT-UPCOMING-03',
      invoiceNo: 'INV-2026-9103',
      txId: 'TXN-SEED-UP-03',
      payRef: 'REF-SEED-UP-03',
      doctorEmail: 'dr.farhana.seed@caresync.health',
      patientIndex: 0,
      dayOffset: 2,
      dhakaStart: '11:00',
      dhakaEnd: '11:30',
      mode: 'In-Person' as ConsultationMode,
      symptoms: 'Preventive cardiac screening and echocardiogram review.',
      medicalHistory: 'Family history of hypertension.',
    },
  ];

  let upcomingSeeded = 0;
  for (const up of upcomingConfirmedSpecs) {
    const exists = await Appointment.findOne({ appointmentReference: up.ref }).lean();
    if (exists) continue;

    const prof = profileByUserEmail.get(up.doctorEmail);
    if (!prof) continue;
    const docUser = userById.get(prof.userId.toString());
    const patUser = patientUsers[up.patientIndex] ?? primaryPatient;
    if (!docUser || !patUser) continue;

    const dateStr = formatUtcToDhakaDate(addDays(now, up.dayOffset));
    const { startAt, endAt } = parseDhakaSlotInterval({
      date: dateStr,
      startTime: up.dhakaStart,
      endTime: up.dhakaEnd,
    });

    const slot = await ConsultationSlot.findOneAndUpdate(
      { doctorId: prof._id, startAt, endAt },
      {
        $setOnInsert: {
          doctorId: prof._id,
          doctorUserId: prof.userId,
          doctorName: docUser.name,
          clinicId: prof.clinicId ?? null,
          clinicName: prof.clinicName ?? null,
          clinicAddress: prof.clinicAddress ?? null,
          startAt,
          endAt,
          consultationFee: prof.consultationFee,
          consultationMode: up.mode,
          status: 'booked',
        },
      },
      { upsert: true, returnDocument: 'after' },
    );

    const dept = allDepartments.find(
      (d) => d._id.toString() === prof.departmentId || d.name === prof.departmentName,
    );

    const apt = await Appointment.create({
      appointmentReference: up.ref,
      slotId: slot._id,
      patientId: patUser._id,
      patientName: patUser.name,
      patientEmail: patUser.email,
      patientPhone: patUser.phone ?? '+8801711000000',
      patientProfileImage: patUser.profileImage ?? null,
      doctorId: prof._id,
      doctorUserId: prof.userId,
      doctorName: docUser.name,
      doctorProfileImage: docUser.profileImage ?? null,
      departmentId: prof.departmentId,
      departmentName: prof.departmentName ?? dept?.name ?? 'Internal Medicine',
      departmentSlug: dept?.slug ?? 'internal-medicine',
      doctorQualifications: prof.qualifications.map((q) => q.degree),
      doctorRegistrationNumber: prof.registrationNumber,
      doctorIsVerified: prof.isVerified,
      clinicId: prof.clinicId ?? null,
      clinicName: prof.clinicName ?? null,
      clinicCity: prof.city,
      clinicAddress: prof.clinicAddress ?? null,
      consultationMode: up.mode,
      consultationFee: prof.consultationFee,
      currency: 'BDT',
      startAt,
      endAt,
      symptoms: up.symptoms,
      medicalHistory: up.medicalHistory,
      appointmentStatus: 'Confirmed',
      paymentStatus: 'Paid',
      consultationProgress: 'Pending',
      attendance: 'Not Marked',
      reservationExpiresAt: null,
      paymentProcessing: false,
      paymentReference: up.payRef,
      transactionId: up.txId,
      paidAt: now,
      confirmedAt: now,
      meetingUrl:
        up.mode === 'Online' ? `https://meet.caresync.health/room/${up.ref.toLowerCase()}` : null,
      hasPrescription: false,
      hasConsultationNotes: false,
      hasReview: false,
      version: 2,
    });

    const pay = await Payment.create({
      transactionId: up.txId,
      paymentReference: up.payRef,
      invoiceNumber: up.invoiceNo,
      appointmentId: apt._id,
      appointmentReference: up.ref,
      patientId: patUser._id,
      patientName: patUser.name,
      patientEmail: patUser.email,
      doctorId: prof._id,
      doctorName: docUser.name,
      doctorRegistrationNumber: prof.registrationNumber,
      departmentName: prof.departmentName ?? dept?.name ?? 'Internal Medicine',
      doctorProfileImage: docUser.profileImage ?? null,
      clinicName: prof.clinicName ?? null,
      clinicAddress: prof.clinicAddress ?? null,
      consultationMode: up.mode,
      appointmentStartAt: startAt,
      appointmentEndAt: endAt,
      amount: prof.consultationFee,
      consultationFee: prof.consultationFee,
      additionalCharges: [],
      totalPaid: prof.consultationFee,
      currency: 'BDT',
      paymentStatus: 'Paid',
      gatewayStatus: 'SUCCESS',
      paymentMethod: 'bKash',
      gatewayProvider: 'SSLCommerz',
      isSandbox: true,
      paidAt: now,
      issuedAt: now,
    });

    await Appointment.updateOne({ _id: apt._id }, { $set: { paymentId: pay._id } });
    await ConsultationSlot.updateOne(
      { _id: slot._id },
      { $set: { appointmentId: apt._id, status: 'booked' } },
    );
    upcomingSeeded += 1;
  }

  // 9. Seed 3 Saved Specialists (Wishlist) for patient@caresync.com
  const wishlistDoctorEmails = [
    'dr.farhana.seed@caresync.health',
    'dr.tanvir.seed@caresync.health',
    'dr.samira.seed@caresync.health',
  ];
  let savedSeeded = 0;
  for (const email of wishlistDoctorEmails) {
    const prof = profileByUserEmail.get(email);
    if (!prof) continue;
    await SavedSpecialist.updateOne(
      { patientId: primaryPatient._id, doctorId: prof._id },
      { $setOnInsert: { patientId: primaryPatient._id, doctorId: prof._id, savedAt: now } },
      { upsert: true },
    );
    savedSeeded += 1;
  }

  // 10. Seed 5 Support Tickets for Admin Ticket Dashboard
  const tickets: Array<{
    ticketId: string;
    name: string;
    email: string;
    subject: string;
    message: string;
    status: SupportTicketStatus;
    resolutionNote: string | null;
    daysBack: number;
  }> = [
    {
      ticketId: 'CS-2026-41001',
      name: 'Amina Rahman',
      email: 'patient@caresync.com',
      subject: 'Telehealth Video Audio Setup',
      message:
        'Could you confirm whether Chrome mobile supports the CareSync HD consultation room link?',
      status: 'Resolved',
      resolutionNote:
        'Confirmed Chrome & Safari mobile support and shared pre-visit audio test guide.',
      daysBack: 12,
    },
    {
      ticketId: 'CS-2026-41002',
      name: 'Tariqul Islam',
      email: 'tariqul.patient@caresync.health',
      subject: 'Invoice Tax Copy Request',
      message:
        'I downloaded my PDF consultation receipt for INV-2026-9003 and need confirmation of clinic address for office reimbursement.',
      status: 'In Progress',
      resolutionNote: 'Verifying clinic billing header details with operations.',
      daysBack: 5,
    },
    {
      ticketId: 'CS-2026-41003',
      name: 'Dr. Nafisa Tabassum',
      email: 'dr.nafisa.pending@caresync.health',
      subject: 'Doctor Verification Review Timeline',
      message:
        'I submitted my BMDC certificate and dermatology profile yesterday. When can I start publishing consultation slots?',
      status: 'Open',
      resolutionNote: null,
      daysBack: 1,
    },
    {
      ticketId: 'CS-2026-41004',
      name: 'Farjana Akter',
      email: 'farjana.patient@caresync.health',
      subject: 'Rescheduling In-Person Slot',
      message:
        'I would like guidance on switching my upcoming clinic slot to an online video consultation.',
      status: 'In Progress',
      resolutionNote: 'Checking doctor availability for online slot swap.',
      daysBack: 2,
    },
    {
      ticketId: 'CS-2026-41005',
      name: 'Mahmudul Hasan',
      email: 'mahmudul.patient@caresync.health',
      subject: 'Corporate Health Partnership Inquiry',
      message:
        'Our Dhaka engineering team of 60 employees is interested in CareSync preventive health consultations.',
      status: 'Open',
      resolutionNote: null,
      daysBack: 0,
    },
  ];

  let ticketsSeeded = 0;
  for (const t of tickets) {
    const existing = await SupportTicket.findOne({ ticketId: t.ticketId }).lean();
    if (existing) continue;
    const createdAt = daysAgo(t.daysBack);
    await SupportTicket.create({
      ticketId: t.ticketId,
      name: t.name,
      email: t.email,
      subject: t.subject,
      message: t.message,
      status: t.status,
      resolutionNote: t.resolutionNote,
      history: [
        {
          type: 'created',
          label: 'Support ticket submitted',
          timestamp: createdAt,
          actorName: t.name,
        },
        ...(t.status !== 'Open'
          ? [
              {
                type: 'status_updated',
                label: `Status updated from Open to ${t.status}`,
                timestamp: addDays(createdAt, 1),
                actorName: 'CareSync Administrator',
              },
            ]
          : []),
      ],
      createdAt,
    });
    ticketsSeeded += 1;
  }

  return {
    extraDoctorsUpserted,
    openSlotsUpserted,
    completedSeeded,
    upcomingSeeded,
    savedSeeded,
    ticketsSeeded,
  };
}

const isEntryPoint =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isEntryPoint) {
  (async () => {
    const env = loadEnv();
    await connectDatabase(env.mongodbUri);
    try {
      const summary = await runDemoEcosystemSeed(process.env);
      logger.info('Full demo ecosystem seed completed successfully.', summary);
    } finally {
      await disconnectDatabase();
    }
  })().catch((error: unknown) => {
    const detail =
      error instanceof Error ? maskSensitiveText(error.message) : 'Demo ecosystem seed failed';
    logger.error('Demo ecosystem seed failed.', { detail });
    process.exit(1);
  });
}
