import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Types } from 'mongoose';

import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { loadEnv } from '../config/env.js';
import type {
  ClinicCategory,
  ConsultationMode,
  SupportTicketStatus,
} from '../constants/app.constants.js';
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
import { INITIAL_DEPARTMENTS } from './seedCatalog.js';

// ============================================================================
// VISUALLY VERIFIED, 100% UNIQUE IMAGE POOLS (ZERO DUPLICATES ACROSS ENTIRE DB)
// ============================================================================

const UNIQUE_FEMALE_PORTRAITS: readonly string[] = [
  '/images/doctors/doctor-1.jpg',
  '/images/doctors/doctor-3.jpg',
  'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1594824476967-48c8b964273f?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1651008376811-b90baee60c1f?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1527613426441-4da17471b66d?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1614608682850-e0d6ed316d47?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1666214280557-f1b5022eb634?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1659353888906-adb3e0041693?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1591604021695-0c69b7c05981?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1643297654416-05795d62e39c?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1642050923713-c48db6ea4bec?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1598257006458-087169a1f08d?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1590650153855-d9e808231d41?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573496799652-408c2ac9fe98?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1546961329-78bef0414d7c?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1590650213165-c1fef80648c4?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573496527892-904f897eb744?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573496358961-3c82861ab8f4?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573497019236-17f8177b81e8?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573497019418-b400bb3ab074?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573497491765-dccce02b29df?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1573497019707-1c04de26e58c?auto=format&fit=crop&w=640&h=640&q=80',
];

const UNIQUE_MALE_PORTRAITS: readonly string[] = [
  '/images/hero/hero-specialist.jpg',
  '/images/doctors/doctor-2.jpg',
  '/images/doctors/doctor-4.jpg',
  'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1582750433449-648ed127bb54?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1618498082410-b4aa22193b38?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1622902046580-2b47f47f5471?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1659353887804-fc7f9313021a?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1637059824899-a441006a6875?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1588776813677-77aaf5595b83?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1625498542602-6bfb30f39b3f?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1550831107-1553da8c8464?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1607990281513-2c110a25bd8c?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1566492031773-4f4e44671857?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1556157382-97eda2d62296?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1557862921-37829c790f19?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1542909168-82c3e7fdca5c?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1599566150163-29194dcaad36?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1562788869-4ed32648eb72?auto=format&fit=crop&w=640&h=640&q=80',
  'https://images.unsplash.com/photo-1522529599102-193c0d76b5b6?auto=format&fit=crop&w=640&h=640&q=80',
];

// ============================================================================
// 24 UNIQUE CLINICS (6 PER CATEGORY × 4 CLINIC CATEGORIES), ALL UNIQUE IMAGES
// ============================================================================

interface FullClinicSpec {
  name: string;
  slug: string;
  category: ClinicCategory;
  description: string;
  image: string;
  city: string;
  address: string;
  departmentSlugs: string[];
  availableServices: string[];
  consultationModes: ConsultationMode[];
  phone: string;
  email: string;
  openingHours: string;
  coordinates: { lat: number; lng: number };
}

const ALL_CLINICS: readonly FullClinicSpec[] = [
  // ---- CATEGORY 1: Hospital (6 unique) ----
  {
    name: 'Dhaka Neuro & Spine Center',
    slug: 'dhaka-neuro-spine-center',
    category: 'Hospital',
    description:
      'Multidisciplinary neurology and orthopedic hospital equipped for migraine clinics, EEG diagnostics, and spine rehab.',
    image:
      'https://images.unsplash.com/photo-1586773860418-d37222d8fce3?auto=format&fit=crop&w=1000&h=640&q=80',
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
  },
  {
    name: 'Rajshahi Specialty Medical Center',
    slug: 'rajshahi-specialty-medical-center',
    category: 'Hospital',
    description:
      'Regional multispecialty hospital serving northern Bangladesh with pediatrics, internal medicine, and digital diagnostic follow-ups.',
    image:
      'https://images.unsplash.com/photo-1587351021759-3e566b6af7cc?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Rajshahi',
    address: '112 Station Road, Shaheb Bazar, Rajshahi 6100',
    departmentSlugs: ['pediatrics', 'internal-medicine', 'orthopedics', 'general-medicine'],
    availableServices: [
      'Pediatric Inpatient & Vaccination',
      'Internal Medicine & Metabolic Ward',
      'Digital Telehealth Suite',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 721-775-410',
    email: 'desk@rajshahispecialty-demo.caresync.health',
    openingHours: 'Daily: 24 Hours (OPD 8 AM - 9 PM)',
    coordinates: { lat: 24.3636, lng: 88.6241 },
  },
  {
    name: 'Evergreen Cardiac & General Hospital',
    slug: 'evergreen-cardiac-general-hospital',
    category: 'Hospital',
    description:
      'Tertiary cardiac and internal medicine hospital offering cath-lab support, critical care units, and specialist outpatient towers.',
    image:
      'https://images.unsplash.com/photo-1512678080530-7760d81faba6?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: 'Plot 81, Block E, Bashundhara R/A, Dhaka 1229',
    departmentSlugs: ['cardiology', 'internal-medicine', 'general-medicine', 'neurology'],
    availableServices: [
      '24/7 Coronary Care Unit',
      'Non-Invasive Cardiology OPD',
      'Executive Preventive Screening',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-8431-9000',
    email: 'care@evergreencardiac-demo.caresync.health',
    openingHours: 'Daily: 24 Hours',
    coordinates: { lat: 23.8135, lng: 90.4314 },
  },
  {
    name: 'Chattogram Metropolitan Medical Hospital',
    slug: 'chattogram-metropolitan-medical-hospital',
    category: 'Hospital',
    description:
      'Full-service port-city hospital housing orthopedics, maternal-child pediatrics, and advanced surgical departments.',
    image:
      'https://images.unsplash.com/photo-1538108149393-fbbd81895907?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Chattogram',
    address: '54 Panchlaish Residential Area, Chattogram 4203',
    departmentSlugs: ['orthopedics', 'pediatrics', 'general-medicine', 'cardiology'],
    availableServices: [
      'Joint Replacement & Trauma Unit',
      'Neonatal & Pediatric Ward',
      'Outpatient Specialist Clinics',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 31-658-920',
    email: 'info@ctgmetro-demo.caresync.health',
    openingHours: 'Daily: 24 Hours',
    coordinates: { lat: 22.3622, lng: 91.8325 },
  },
  {
    name: 'Khulna Riverview General Hospital',
    slug: 'khulna-riverview-general-hospital',
    category: 'Hospital',
    description:
      'Modern southwestern regional hospital delivering comprehensive internal medicine, ophthalmology, and dermatology care.',
    image:
      'https://images.unsplash.com/photo-1516549655169-df83a0774514?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Khulna',
    address: '19 KDA Avenue, Shib Bari More, Khulna 9100',
    departmentSlugs: ['internal-medicine', 'ophthalmology', 'dermatology', 'general-medicine'],
    availableServices: [
      'Cataract & Retina Surgery Suite',
      'Diabetes & Endocrine Outpatient',
      '24/7 Emergency Triage',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 41-725-600',
    email: 'desk@khulnariverview-demo.caresync.health',
    openingHours: 'Daily: 8:00 AM - 10:00 PM',
    coordinates: { lat: 22.82, lng: 89.55 },
  },
  {
    name: 'Sylhet Highland Medical Hospital',
    slug: 'sylhet-highland-medical-hospital',
    category: 'Hospital',
    description:
      'Accredited tertiary hospital in Sylhet featuring neurology, orthopedics, cardiology, and hybrid remote care.',
    image:
      'https://images.unsplash.com/photo-1551076805-e1869033e561?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Sylhet',
    address: '88 Subhanighat Road, Sylhet 3100',
    departmentSlugs: ['cardiology', 'neurology', 'orthopedics', 'ophthalmology'],
    availableServices: [
      'Neuro-Critical Care',
      'Cardiac Catheterization Lab',
      'Specialist Follow-up Telehealth',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 821-729-410',
    email: 'care@sylhethighland-demo.caresync.health',
    openingHours: 'Daily: 24 Hours',
    coordinates: { lat: 24.8917, lng: 91.8749 },
  },

  // ---- CATEGORY 2: Specialist Clinic (6 unique) ----
  {
    name: 'United Heart & Vascular Care',
    slug: 'united-heart-vascular-care',
    category: 'Specialist Clinic',
    description:
      'Dedicated cardiac outpatient clinic offering non-invasive diagnostics, preventive cardiology, and telehealth follow-ups.',
    image: '/images/about/clinic-1.jpg',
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
  },
  {
    name: 'Chattogram Family & Child Care',
    slug: 'chattogram-family-child-care',
    category: 'Specialist Clinic',
    description:
      'Family-centered pediatric, dermatology, and general medicine outpatient hub serving Chattogram and remote patients.',
    image: '/images/auth/login-clinic.jpg',
    city: 'Chattogram',
    address: '92 O.R. Nizam Road, GEC Circle, Chattogram 4000',
    departmentSlugs: ['pediatrics', 'dermatology', 'general-medicine', 'orthopedics'],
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
  },
  {
    name: 'Gulshan Dermatology & Skin Aesthetics Clinic',
    slug: 'gulshan-dermatology-skin-clinic',
    category: 'Specialist Clinic',
    description:
      'Specialized dermatology clinic treating eczema, psoriasis, acne, trichology, and pediatric skin allergies.',
    image:
      'https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: 'House 42, Road 27, Gulshan-1, Dhaka 1212',
    departmentSlugs: ['dermatology'],
    availableServices: [
      'Dermoscopy & Patch Testing',
      'Medical Acne & Eczema Care',
      'Teledermatology Photo Review',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-5881-7720',
    email: 'skin@gulshanderm-demo.caresync.health',
    openingHours: 'Sat - Thu: 10:00 AM - 8:30 PM',
    coordinates: { lat: 23.7808, lng: 90.4161 },
  },
  {
    name: 'Uttara Vision & Eye Care Institute',
    slug: 'uttara-vision-eye-care-institute',
    category: 'Specialist Clinic',
    description:
      'Dedicated ophthalmology clinic with OCT retinal imaging, pediatric optometry, glaucoma monitoring, and dry-eye care.',
    image:
      'https://images.unsplash.com/photo-1629909613654-28e377c37b09?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: 'House 17, Garib-E-Newaz Avenue, Sector 11, Uttara, Dhaka 1230',
    departmentSlugs: ['ophthalmology'],
    availableServices: [
      'OCT Retinal Scan',
      'Glaucoma Pressure Screening',
      'Diabetic Eye Care & Laser',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-4895-3311',
    email: 'vision@uttaravision-demo.caresync.health',
    openingHours: 'Sat - Thu: 9:00 AM - 9:00 PM',
    coordinates: { lat: 23.8759, lng: 90.3895 },
  },
  {
    name: 'Banani Kids & Adolescent Clinic',
    slug: 'banani-kids-adolescent-clinic',
    category: 'Specialist Clinic',
    description:
      'Warm, child-friendly pediatric clinic offering developmental assessments, nutrition counseling, and asthma clinics.',
    image:
      'https://images.unsplash.com/photo-1631217868264-e5b90bb7e133?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: 'Road 11, Block F, Banani, Dhaka 1213',
    departmentSlugs: ['pediatrics', 'general-medicine'],
    availableServices: [
      'Well-Baby Checkups',
      'Pediatric Allergy & Asthma Care',
      'Vaccination Counseling',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-5504-8820',
    email: 'kids@bananikids-demo.caresync.health',
    openingHours: 'Daily: 9:00 AM - 8:30 PM',
    coordinates: { lat: 23.7932, lng: 90.4043 },
  },
  {
    name: 'Mirpur Bone, Joint & Rehab Clinic',
    slug: 'mirpur-bone-joint-rehab-clinic',
    category: 'Specialist Clinic',
    description:
      'Focused orthopedic and musculoskeletal outpatient center for arthritis care, sports injuries, and guided physiotherapy.',
    image:
      'https://images.unsplash.com/photo-1519494140681-8b17d830a3e9?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: 'Plot 6, Section 10 Circle, Mirpur, Dhaka 1216',
    departmentSlugs: ['orthopedics'],
    availableServices: [
      'Digital Ortho X-Ray Review',
      'Knee & Spine Physiotherapy',
      'Sports Injury Rehabilitation',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-4803-5521',
    email: 'ortho@mirpurrehab-demo.caresync.health',
    openingHours: 'Sat - Thu: 9:30 AM - 9:00 PM',
    coordinates: { lat: 23.8069, lng: 90.3687 },
  },

  // ---- CATEGORY 3: Diagnostic Center (6 unique) ----
  {
    name: 'Sylhet Modern Diagnostics & Care',
    slug: 'sylhet-modern-diagnostics-care',
    category: 'Diagnostic Center',
    description:
      'Integrated diagnostic laboratory and specialist consultation suite for eye, cardiac, and metabolic care.',
    image:
      'https://images.unsplash.com/photo-1579154204601-01588f351e67?auto=format&fit=crop&w=1000&h=640&q=80',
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
  },
  {
    name: 'Panthapath Precision Diagnostics & Imaging',
    slug: 'panthapath-precision-diagnostics',
    category: 'Diagnostic Center',
    description:
      'ISO-certified pathology, 3T MRI, CT angiography, and same-day specialist consultation center in central Dhaka.',
    image:
      'https://images.unsplash.com/photo-1582719471384-894fbb16e074?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: '152/2 Panthapath, Green Road, Dhaka 1205',
    departmentSlugs: ['neurology', 'cardiology', 'internal-medicine', 'orthopedics'],
    availableServices: [
      '3T Brain & Spine MRI',
      'High-Sensitivity Cardiac Biomarkers',
      'Home Sample Collection',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-9142-8800',
    email: 'lab@panthapathdiag-demo.caresync.health',
    openingHours: 'Daily: 7:00 AM - 10:30 PM',
    coordinates: { lat: 23.7529, lng: 90.386 },
  },
  {
    name: 'Agrabad Molecular Lab & Imaging Hub',
    slug: 'agrabad-molecular-lab-imaging',
    category: 'Diagnostic Center',
    description:
      'High-throughput molecular diagnostics, hormone assays, and digital ultrasound center serving Chattogram.',
    image:
      'https://images.unsplash.com/photo-1581594693702-fbdc51b2763b?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Chattogram',
    address: '71 Agrabad Commercial Area, Chattogram 4100',
    departmentSlugs: ['internal-medicine', 'dermatology', 'general-medicine'],
    availableServices: [
      'PCR & Allergy Panels',
      'Thyroid & Endocrine Assays',
      'Color Doppler Ultrasound',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 31-721-904',
    email: 'reports@agrabadlab-demo.caresync.health',
    openingHours: 'Daily: 7:30 AM - 10:00 PM',
    coordinates: { lat: 22.3249, lng: 91.8123 },
  },
  {
    name: 'Dhanmondi Radiology & Scan Center',
    slug: 'dhanmondi-radiology-scan-center',
    category: 'Diagnostic Center',
    description:
      'Advanced diagnostic radiology center specializing in neurological CT, orthopedic digital X-rays, and DEXA bone scans.',
    image:
      'https://images.unsplash.com/photo-1588776814546-1ffcf47267a5?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: 'House 74, Satmasjid Road, Dhanmondi, Dhaka 1209',
    departmentSlugs: ['orthopedics', 'neurology', 'ophthalmology'],
    availableServices: [
      '64-Slice CT Imaging',
      'Digital Orthopedic X-Ray',
      'DEXA Bone Density Testing',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 2-5815-9944',
    email: 'radiology@dhanmondiscan-demo.caresync.health',
    openingHours: 'Daily: 8:00 AM - 10:00 PM',
    coordinates: { lat: 23.7438, lng: 90.3712 },
  },
  {
    name: 'Khulna CareLab Diagnostics & Screening',
    slug: 'khulna-carelab-diagnostics',
    category: 'Diagnostic Center',
    description:
      'Automated hematology, biochemistry, and preventive health checkup facility with digital patient report delivery.',
    image:
      'https://images.unsplash.com/photo-1530497610245-94d3c16cda28?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Khulna',
    address: '33 Lower Jessore Road, Khulna 9100',
    departmentSlugs: ['general-medicine', 'internal-medicine', 'pediatrics'],
    availableServices: [
      'Automated Biochemistry',
      'Pediatric Micro-Sample Labs',
      'Digital Report Tele-Review',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 41-730-820',
    email: 'care@khulnacarelab-demo.caresync.health',
    openingHours: 'Sat - Thu: 7:30 AM - 9:30 PM',
    coordinates: { lat: 22.8152, lng: 89.5612 },
  },
  {
    name: 'Mymensingh MedScan Diagnostic Suite',
    slug: 'mymensingh-medscan-diagnostic-suite',
    category: 'Diagnostic Center',
    description:
      'Diagnostic imaging and clinical pathology center offering mammography, ECG, spirometry, and remote specialist reporting.',
    image:
      'https://images.unsplash.com/photo-1579154341098-e4e158cc7f55?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Mymensingh',
    address: '21 Charpara Hospital Road, Mymensingh 2200',
    departmentSlugs: ['cardiology', 'general-medicine', 'internal-medicine'],
    availableServices: [
      'Digital Mammography & Ultrasound',
      'Pulmonary Spirometry',
      'Resting & Exercise ECG',
    ],
    consultationModes: ['In-Person', 'Online'],
    phone: '+880 91-664-210',
    email: 'scan@mymensinghmedscan-demo.caresync.health',
    openingHours: 'Daily: 7:30 AM - 9:30 PM',
    coordinates: { lat: 24.7471, lng: 90.4203 },
  },

  // ---- CATEGORY 4: Telehealth Provider (6 unique) ----
  {
    name: 'CareSync National Telehealth Hub',
    slug: 'caresync-national-telehealth-hub',
    category: 'Telehealth Provider',
    description:
      'Virtual-first multidisciplinary medical practice connecting patients nationwide with verified Bangladeshi specialists.',
    image: '/images/healthcare/telehealth-consult.jpg',
    city: 'Dhaka',
    address: 'Level 8, Banani Commercial Area, Dhaka 1213',
    departmentSlugs: [
      'general-medicine',
      'dermatology',
      'pediatrics',
      'internal-medicine',
      'cardiology',
      'neurology',
    ],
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
  },
  {
    name: 'BanglaMed Virtual Care Network',
    slug: 'banglamed-virtual-care-network',
    category: 'Telehealth Provider',
    description:
      '24/7 digital consultation collective specializing in rapid primary care, prescription renewals, and chronic disease follow-ups.',
    image:
      'https://images.unsplash.com/photo-1576091160550-2173dba999ef?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: 'Level 5, Kawran Bazar Tech Tower, Dhaka 1215',
    departmentSlugs: ['general-medicine', 'internal-medicine', 'dermatology'],
    availableServices: [
      'Same-Day Video Primary Care',
      'Diabetes & Thyroid Remote Check-ins',
      'Bilingual Bangla/English Care',
    ],
    consultationModes: ['Online'],
    phone: '+880 9612-774411',
    email: 'hello@banglamedvirtual-demo.caresync.health',
    openingHours: 'Daily: 7:00 AM - 11:30 PM',
    coordinates: { lat: 23.7511, lng: 90.3932 },
  },
  {
    name: 'ShasthoLine Mobile Telemedicine',
    slug: 'shastholine-mobile-telemedicine',
    category: 'Telehealth Provider',
    description:
      'Mobile-first telehealth provider linking patients in semi-urban and rural districts with senior urban consultants.',
    image:
      'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Chattogram',
    address: 'Floor 4, Nasirabad IT Park, Chattogram 4000',
    departmentSlugs: ['pediatrics', 'general-medicine', 'ophthalmology'],
    availableServices: [
      'Low-Bandwidth Video Visits',
      'Pediatric Parent Helpline',
      'Lab Report Interpretation',
    ],
    consultationModes: ['Online'],
    phone: '+880 9612-662200',
    email: 'care@shastholine-demo.caresync.health',
    openingHours: 'Daily: 8:00 AM - 10:30 PM',
    coordinates: { lat: 22.3667, lng: 91.8235 },
  },
  {
    name: 'PulseConnect Digital Cardiology & Neuro Hub',
    slug: 'pulseconnect-digital-cardio-neuro',
    category: 'Telehealth Provider',
    description:
      'Remote specialist consultation practice focused on ECG review, hypertension titration, and headache management.',
    image:
      'https://images.unsplash.com/photo-1666214280577-5f90bc36be92?auto=format&fit=crop&w=1000&h=640&q=80',
    city: 'Dhaka',
    address: 'Level 10, Tejgaon Gulshan Link Road, Dhaka 1208',
    departmentSlugs: ['cardiology', 'neurology', 'internal-medicine'],
    availableServices: [
      'Remote Home BP & ECG Review',
      'Migraine Prevention Coaching',
      'Second-Opinion Specialist Video',
    ],
    consultationModes: ['Online'],
    phone: '+880 9612-553388',
    email: 'specialists@pulseconnect-demo.caresync.health',
    openingHours: 'Sat - Thu: 9:00 AM - 10:00 PM',
    coordinates: { lat: 23.7745, lng: 90.4091 },
  },
  {
    name: 'DermCare Online Skin & Eye Practice',
    slug: 'dermcare-online-skin-eye-practice',
    category: 'Telehealth Provider',
    description:
      'Specialized virtual practice offering visual teledermatology, dry-eye triage, and post-treatment digital follow-ups.',
    image: '/images/about/about-consultation.jpg',
    city: 'Sylhet',
    address: 'Suite 302, Amberkhana Digital Plaza, Sylhet 3100',
    departmentSlugs: ['dermatology', 'ophthalmology'],
    availableServices: [
      'High-Res Teledermatology Consults',
      'Dry Eye & Vision Triage',
      'Digital Topical Care Plans',
    ],
    consultationModes: ['Online'],
    phone: '+880 9612-441199',
    email: 'virtual@dermcareonline-demo.caresync.health',
    openingHours: 'Daily: 9:00 AM - 10:00 PM',
    coordinates: { lat: 24.9045, lng: 91.8695 },
  },
  {
    name: 'FamilyBridge Remote Care Collective',
    slug: 'familybridge-remote-care-collective',
    category: 'Telehealth Provider',
    description:
      'Telehealth collective enabling overseas families to coordinate verified Bangladeshi specialist care for elderly parents.',
    image: '/images/auth/register-clinic.jpg',
    city: 'Rajshahi',
    address: 'Level 3, Padma Tech Hub, Rajshahi 6100',
    departmentSlugs: ['internal-medicine', 'orthopedics', 'pediatrics', 'general-medicine'],
    availableServices: [
      'Senior Chronic Care Coordination',
      'Multi-Member Family Video Visits',
      'Medication Reconciliation',
    ],
    consultationModes: ['Online'],
    phone: '+880 9612-339977',
    email: 'family@familybridge-demo.caresync.health',
    openingHours: 'Daily: 8:00 AM - 11:00 PM',
    coordinates: { lat: 24.3745, lng: 88.6042 },
  },
];

// ============================================================================
// 54 UNIQUE SPECIALISTS:
//   - 48 VERIFIED APPROVED (EXACTLY 6 PER EACH OF THE 8 MEDICAL DEPARTMENTS)
//   - 6 PENDING DOCTOR APPLICATIONS (FOR ADMIN VERIFICATION QUEUE)
// ALL 54 HAVE 100% UNIQUE GENDER-MATCHED PORTRAITS, NAMES, EMAILS & BMDC IDs!
// ============================================================================

interface SpecialistBlueprint {
  name: string;
  gender: 'F' | 'M';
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
  consultationFee: number;
  consultationModes: ConsultationMode[];
  averageRating: number | null;
  totalReviews: number;
  applicationStatus: 'approved' | 'pending';
  isVerified: boolean;
}

const ALL_SPECIALISTS_RAW: readonly SpecialistBlueprint[] = [
  // ===================== 1. CARDIOLOGY (6 verified) =====================
  {
    name: 'Dr. Farhana Rahman',
    gender: 'F',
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
      { degree: 'MD (Cardiology)', specialization: 'Cardiology', institution: 'BSMMU', year: 2014 },
    ],
    clinicSlug: 'united-heart-vascular-care',
    consultationFee: 1500,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 128,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Meher Afroz',
    gender: 'F',
    email: 'dr.meher.seed@caresync.health',
    professionalTitle: 'Associate Consultant Cardiologist',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    specialization: 'Women Heart Health & Echocardiography',
    experience: 9,
    registrationNumber: 'BMDC-A-67421',
    biography:
      'Cardiologist dedicated to early cardiovascular screening, gestational hypertension follow-up, and ECG interpretation.',
    medicalConditions: ['Palpitations', 'Blood Pressure', 'Cholesterol', 'Chest Discomfort'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sylhet MAG Osmani Medical College', year: 2013 },
      { degree: 'MD (Cardiology)', institution: 'NICVD', year: 2019 },
    ],
    clinicSlug: 'sylhet-modern-diagnostics-care',
    consultationFee: 1350,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.8,
    totalReviews: 44,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Shakilur Rahman',
    gender: 'M',
    email: 'dr.shakilur.cardio@caresync.health',
    professionalTitle: 'Interventional Cardiologist',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    specialization: 'Coronary Artery Disease & Heart Failure',
    experience: 16,
    registrationNumber: 'BMDC-A-49210',
    biography:
      'Experienced interventional cardiologist guiding post-stent recovery, heart failure optimization, and lipid therapy.',
    medicalConditions: ['Coronary Artery Disease', 'Heart Failure', 'Angina', 'Arrhythmia'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2006 },
      { degree: 'FCPS (Cardiology)', institution: 'BCPS', year: 2012 },
    ],
    clinicSlug: 'evergreen-cardiac-general-hospital',
    consultationFee: 1600,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 92,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Tahmidul Haque',
    gender: 'M',
    email: 'dr.tahmidul.cardio@caresync.health',
    professionalTitle: 'Clinical Electrophysiologist & Cardiologist',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    specialization: 'Heart Rhythm & Holter Diagnostics',
    experience: 11,
    registrationNumber: 'BMDC-A-60318',
    biography:
      'Heart rhythm specialist evaluating atrial fibrillation, syncope, palpitations, and remote ECG monitoring.',
    medicalConditions: ['Atrial Fibrillation', 'Palpitations', 'Bradycardia', 'Syncope'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2011 },
      { degree: 'MD (Cardiology)', institution: 'BSMMU', year: 2017 },
    ],
    clinicSlug: 'pulseconnect-digital-cardio-neuro',
    consultationFee: 1400,
    consultationModes: ['Online'],
    averageRating: 4.8,
    totalReviews: 61,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Rubaiya Sultana',
    gender: 'F',
    email: 'dr.rubaiya.cardio@caresync.health',
    professionalTitle: 'Consultant Preventive Cardiologist',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    specialization: 'Cardiometabolic Prevention & Lipidology',
    experience: 8,
    registrationNumber: 'BMDC-A-71104',
    biography:
      'Preventive heart specialist helping patients control resistant hypertension, cholesterol, and diabetic heart risk.',
    medicalConditions: [
      'High Cholesterol',
      'Hypertension',
      'Metabolic Risk',
      'Shortness of Breath',
    ],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2014 },
      { degree: 'D-Card', institution: 'NICVD', year: 2019 },
    ],
    clinicSlug: 'chattogram-metropolitan-medical-hospital',
    consultationFee: 1100,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.7,
    totalReviews: 39,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Mizanur Chowdhury',
    gender: 'M',
    email: 'dr.mizanur.cardio@caresync.health',
    professionalTitle: 'Senior Cardiology Consultant',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    specialization: 'Echocardiography & Valvular Heart Care',
    experience: 13,
    registrationNumber: 'BMDC-A-56402',
    biography:
      'Dedicated cardiac imaging and valve specialist serving patients across Sylhet and online telehealth follow-ups.',
    medicalConditions: ['Heart Murmur', 'Valvular Disease', 'Hypertension', 'Chest Tightness'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sylhet MAG Osmani Medical College', year: 2009 },
      { degree: 'MD (Cardiology)', institution: 'BSMMU', year: 2015 },
    ],
    clinicSlug: 'sylhet-highland-medical-hospital',
    consultationFee: 1250,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 55,
    applicationStatus: 'approved',
    isVerified: true,
  },

  // ===================== 2. NEUROLOGY (6 verified) =====================
  {
    name: 'Dr. Tanvir Ahmed',
    gender: 'M',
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
    consultationFee: 1400,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 84,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Lamia Islam',
    gender: 'F',
    email: 'dr.lamia.neuro@caresync.health',
    professionalTitle: 'Specialist Neurologist & Headache Expert',
    departmentSlug: 'neurology',
    departmentName: 'Neurology',
    specialization: 'Migraine, Sleep & Autonomic Neurology',
    experience: 9,
    registrationNumber: 'BMDC-A-68215',
    biography:
      'Neurologist focused on chronic migraines, tension headaches, sleep disorders, and women neurological care.',
    medicalConditions: ['Chronic Migraine', 'Insomnia', 'Tension Headache', 'Dizziness'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2013 },
      { degree: 'MD (Neurology)', institution: 'NINS', year: 2019 },
    ],
    clinicSlug: 'pulseconnect-digital-cardio-neuro',
    consultationFee: 1300,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.9,
    totalReviews: 67,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Faisal Karim',
    gender: 'M',
    email: 'dr.faisal.neuro@caresync.health',
    professionalTitle: 'Senior Consultant, Stroke & Neuro-Rehab',
    departmentSlug: 'neurology',
    departmentName: 'Neurology',
    specialization: 'Cerebrovascular Disease & Neuropathy',
    experience: 15,
    registrationNumber: 'BMDC-A-52190',
    biography:
      'Senior neurologist guiding ischemic stroke recovery, diabetic nerve pain, and balance rehabilitation.',
    medicalConditions: ['Stroke Recovery', 'Diabetic Neuropathy', 'Sciatic Nerve Pain', 'Tremor'],
    qualifications: [
      { degree: 'MBBS', institution: 'Mymensingh Medical College', year: 2007 },
      { degree: 'MD (Neurology)', institution: 'BSMMU', year: 2013 },
    ],
    clinicSlug: 'evergreen-cardiac-general-hospital',
    consultationFee: 1550,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 73,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Maliha Chowdhury',
    gender: 'F',
    email: 'dr.maliha.neuro@caresync.health',
    professionalTitle: 'Consultant Epilepsy & EEG Neurologist',
    departmentSlug: 'neurology',
    departmentName: 'Neurology',
    specialization: 'Epilepsy & Clinical Neurophysiology',
    experience: 10,
    registrationNumber: 'BMDC-A-64711',
    biography:
      'Clinical neurophysiologist interpreting video-EEG studies and tailoring modern anti-seizure treatment plans.',
    medicalConditions: ['Epilepsy', 'Seizure Disorders', 'Memory Loss', 'Numbness'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2012 },
      { degree: 'FCPS (Neurology)', institution: 'BCPS', year: 2018 },
    ],
    clinicSlug: 'panthapath-precision-diagnostics',
    consultationFee: 1350,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 49,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Arifur Rahman',
    gender: 'M',
    email: 'dr.arifur.neuro@caresync.health',
    professionalTitle: 'Movement Disorders Neurologist',
    departmentSlug: 'neurology',
    departmentName: 'Neurology',
    specialization: 'Parkinson Disease & Neuromuscular Care',
    experience: 12,
    registrationNumber: 'BMDC-A-58322',
    biography:
      'Specialist managing Parkinson disease, essential tremors, myasthenia gravis, and geriatric memory care.',
    medicalConditions: [
      'Parkinson Disease',
      'Hand Tremor',
      'Muscle Weakness',
      'Dementia Screening',
    ],
    qualifications: [
      { degree: 'MBBS', institution: 'Sylhet MAG Osmani Medical College', year: 2010 },
      { degree: 'MD (Neurology)', institution: 'BSMMU', year: 2016 },
    ],
    clinicSlug: 'sylhet-highland-medical-hospital',
    consultationFee: 1250,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.7,
    totalReviews: 42,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Zarin Tasnim',
    gender: 'F',
    email: 'dr.zarin.neuro@caresync.health',
    professionalTitle: 'Associate Neurologist',
    departmentSlug: 'neurology',
    departmentName: 'Neurology',
    specialization: 'Vertigo, Facial Nerve & Peripheral Neurology',
    experience: 7,
    registrationNumber: 'BMDC-A-73409',
    biography:
      'Compassionate neurologist helping patients recover from Bell palsy, BPPV vertigo, and cervical nerve compression.',
    medicalConditions: ['Vertigo', 'Bell Palsy', 'Tingling Hands', 'Neck Nerve Pain'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2015 },
      { degree: 'MD (Neurology)', institution: 'NINS', year: 2021 },
    ],
    clinicSlug: 'dhanmondi-radiology-scan-center',
    consultationFee: 1100,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.8,
    totalReviews: 33,
    applicationStatus: 'approved',
    isVerified: true,
  },

  // ===================== 3. PEDIATRICS (6 verified) =====================
  {
    name: 'Dr. Nusrat Chowdhury',
    gender: 'F',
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
    consultationFee: 900,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 72,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Sabrina Yasmin',
    gender: 'F',
    email: 'dr.sabrina.seed@caresync.health',
    professionalTitle: 'Consultant Pediatrician & Neonatologist',
    departmentSlug: 'pediatrics',
    departmentName: 'Pediatrics',
    specialization: 'Infant Nutrition & Pediatric Care',
    experience: 8,
    registrationNumber: 'BMDC-A-71890',
    biography:
      'Pediatric specialist focusing on infant milestones, seasonal respiratory care, and parent-friendly online check-ins.',
    medicalConditions: ['Infant Care', 'Childhood Cough', 'Growth Milestones', 'Skin Rash'],
    qualifications: [
      { degree: 'MBBS', institution: 'Rajshahi Medical College', year: 2014 },
      { degree: 'FCPS (Pediatrics)', institution: 'BCPS', year: 2020 },
    ],
    clinicSlug: 'rajshahi-specialty-medical-center',
    consultationFee: 850,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.9,
    totalReviews: 51,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Rehana Parvin',
    gender: 'F',
    email: 'dr.rehana.peds@caresync.health',
    professionalTitle: 'Senior Pediatric Pulmonologist',
    departmentSlug: 'pediatrics',
    departmentName: 'Pediatrics',
    specialization: 'Childhood Asthma & Respiratory Health',
    experience: 13,
    registrationNumber: 'BMDC-A-55920',
    biography:
      'Senior child specialist treating recurring childhood wheezing, allergic rhinitis, and winter respiratory infections.',
    medicalConditions: ['Childhood Asthma', 'Wheezing', 'Recurrent Cold', 'Sinus Allergy'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2009 },
      { degree: 'MD (Pediatrics)', institution: 'Dhaka Shishu Hospital', year: 2015 },
    ],
    clinicSlug: 'banani-kids-adolescent-clinic',
    consultationFee: 1200,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 88,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Imtiaz Uddin',
    gender: 'M',
    email: 'dr.imtiaz.peds@caresync.health',
    professionalTitle: 'Consultant Pediatrician',
    departmentSlug: 'pediatrics',
    departmentName: 'Pediatrics',
    specialization: 'Newborn Care & Childhood Immunization',
    experience: 10,
    registrationNumber: 'BMDC-A-63512',
    biography:
      'Trusted pediatrician advising parents on newborn feeding, vaccine catch-up schedules, and acute pediatric care.',
    medicalConditions: ['Newborn Feeding', 'Immunization', 'Pediatric Fever', 'Stomach Upset'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2012 },
      { degree: 'FCPS (Pediatrics)', institution: 'BCPS', year: 2018 },
    ],
    clinicSlug: 'chattogram-metropolitan-medical-hospital',
    consultationFee: 950,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 58,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Tahmina Akhter',
    gender: 'F',
    email: 'dr.tahmina.peds@caresync.health',
    professionalTitle: 'Developmental & Behavioral Pediatrician',
    departmentSlug: 'pediatrics',
    departmentName: 'Pediatrics',
    specialization: 'Child Speech, Growth & School Health',
    experience: 11,
    registrationNumber: 'BMDC-A-60944',
    biography:
      'Pediatrician guiding early developmental screening, speech milestones, picky eating, and adolescent wellness.',
    medicalConditions: ['Speech Delay', 'Child Nutrition', 'Sleep Hygiene', 'Adolescent Health'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2011 },
      { degree: 'MD (Pediatrics)', institution: 'BSMMU', year: 2017 },
    ],
    clinicSlug: 'shastholine-mobile-telemedicine',
    consultationFee: 1000,
    consultationModes: ['Online'],
    averageRating: 4.8,
    totalReviews: 46,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Sajjad Hossain',
    gender: 'M',
    email: 'dr.sajjad.peds@caresync.health',
    professionalTitle: 'Pediatric Gastroenterology Specialist',
    departmentSlug: 'pediatrics',
    departmentName: 'Pediatrics',
    specialization: 'Childhood Digestive & Nutritional Care',
    experience: 9,
    registrationNumber: 'BMDC-A-67801',
    biography:
      'Child digestive specialist treating pediatric reflux, lactose intolerance, constipation, and healthy weight gain.',
    medicalConditions: [
      'Childhood Constipation',
      'Abdominal Pain',
      'Food Intolerance',
      'Poor Weight Gain',
    ],
    qualifications: [
      { degree: 'MBBS', institution: 'Khulna Medical College', year: 2013 },
      { degree: 'MD (Pediatric GI)', institution: 'BSMMU', year: 2019 },
    ],
    clinicSlug: 'khulna-carelab-diagnostics',
    consultationFee: 900,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.7,
    totalReviews: 34,
    applicationStatus: 'approved',
    isVerified: true,
  },

  // ===================== 4. DERMATOLOGY (6 verified) =====================
  {
    name: 'Dr. Samira Karim',
    gender: 'F',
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
    consultationFee: 1000,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.7,
    totalReviews: 53,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Sharmin Nahar',
    gender: 'F',
    email: 'dr.sharmin.derm@caresync.health',
    professionalTitle: 'Senior Consultant Dermatologist',
    departmentSlug: 'dermatology',
    departmentName: 'Dermatology',
    specialization: 'Autoimmune Skin Diseases & Psoriasis',
    experience: 14,
    registrationNumber: 'BMDC-A-54119',
    biography:
      'Senior skin specialist managing chronic psoriasis, vitiligo, urticaria, and evidence-based acne therapy.',
    medicalConditions: ['Psoriasis', 'Vitiligo', 'Chronic Hives', 'Severe Acne'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2008 },
      { degree: 'FCPS (Dermatology)', institution: 'BCPS', year: 2014 },
    ],
    clinicSlug: 'gulshan-dermatology-skin-clinic',
    consultationFee: 1400,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 97,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Nabila Hasan',
    gender: 'F',
    email: 'dr.nabila.derm@caresync.health',
    professionalTitle: 'Consultant Dermatologist & Trichologist',
    departmentSlug: 'dermatology',
    departmentName: 'Dermatology',
    specialization: 'Hair Loss, Scalp & Pigmentation Disorders',
    experience: 9,
    registrationNumber: 'BMDC-A-66928',
    biography:
      'Clinical dermatologist and scalp specialist treating alopecia, melasma, dandruff, and sensitive skin barriers.',
    medicalConditions: ['Hair Fall', 'Melasma', 'Scalp Seborrhea', 'Pigmentation'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2013 },
      { degree: 'MD (Dermatology)', institution: 'BSMMU', year: 2019 },
    ],
    clinicSlug: 'dermcare-online-skin-eye-practice',
    consultationFee: 1100,
    consultationModes: ['Online'],
    averageRating: 4.8,
    totalReviews: 64,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Rakibul Islam',
    gender: 'M',
    email: 'dr.rakibul.derm@caresync.health',
    professionalTitle: 'Dermatology & Allergy Consultant',
    departmentSlug: 'dermatology',
    departmentName: 'Dermatology',
    specialization: 'Fungal Infections & Contact Dermatitis',
    experience: 11,
    registrationNumber: 'BMDC-A-61802',
    biography:
      'Specialist diagnosing stubborn fungal rashes, occupational hand eczema, and allergy-driven skin flare-ups.',
    medicalConditions: ['Fungal Rash', 'Contact Dermatitis', 'Itchy Skin', 'Nail Infection'],
    qualifications: [
      { degree: 'MBBS', institution: 'Rajshahi Medical College', year: 2011 },
      { degree: 'DDV', institution: 'BSMMU', year: 2016 },
    ],
    clinicSlug: 'agrabad-molecular-lab-imaging',
    consultationFee: 950,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.7,
    totalReviews: 41,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Afrin Jahan',
    gender: 'F',
    email: 'dr.afrin.derm@caresync.health',
    professionalTitle: 'Pediatric & Adult Dermatologist',
    departmentSlug: 'dermatology',
    departmentName: 'Dermatology',
    specialization: 'Atopic Dermatitis & Gentle Skincare',
    experience: 7,
    registrationNumber: 'BMDC-A-74180',
    biography:
      'Dermatologist helping children and adults manage atopic eczema, heat rash, and rosacea safely.',
    medicalConditions: ['Atopic Eczema', 'Rosacea', 'Pediatric Rash', 'Dry Skin'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2015 },
      { degree: 'FCPS (Dermatology)', institution: 'BCPS', year: 2021 },
    ],
    clinicSlug: 'gulshan-dermatology-skin-clinic',
    consultationFee: 1150,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 47,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Touhidul Alam',
    gender: 'M',
    email: 'dr.touhidul.derm@caresync.health',
    professionalTitle: 'Teledermatology Specialist',
    departmentSlug: 'dermatology',
    departmentName: 'Dermatology',
    specialization: 'Acne Management & Skin Infections',
    experience: 8,
    registrationNumber: 'BMDC-A-70884',
    biography:
      'Modern dermatologist offering fast online skin evaluations, acne maintenance plans, and scar care guidance.',
    medicalConditions: ['Hormonal Acne', 'Acne Scars', 'Skin Infection', 'Sun Damage'],
    qualifications: [
      { degree: 'MBBS', institution: 'Khulna Medical College', year: 2014 },
      { degree: 'DDV', institution: 'University of Dhaka', year: 2019 },
    ],
    clinicSlug: 'khulna-riverview-general-hospital',
    consultationFee: 850,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.8,
    totalReviews: 38,
    applicationStatus: 'approved',
    isVerified: true,
  },

  // ===================== 5. ORTHOPEDICS (6 verified) =====================
  {
    name: 'Dr. Mahmudul Islam',
    gender: 'M',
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
    consultationFee: 1300,
    consultationModes: ['In-Person'],
    averageRating: 4.6,
    totalReviews: 41,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Ashraful Alam',
    gender: 'M',
    email: 'dr.ashraful.seed@caresync.health',
    professionalTitle: 'Orthopedic & Sports Trauma Specialist',
    departmentSlug: 'orthopedics',
    departmentName: 'Orthopedics',
    specialization: 'Sports Medicine & Joint Preservation',
    experience: 11,
    registrationNumber: 'BMDC-A-62105',
    biography:
      'Orthopedic consultant managing knee ligament injuries, shoulder impingement, and post-operative rehab.',
    medicalConditions: ['Knee Pain', 'Shoulder Strain', 'Ligament Injury', 'Sciatica'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2011 },
      { degree: 'MS (Orthopedics)', institution: 'BSMMU', year: 2017 },
    ],
    clinicSlug: 'chattogram-family-child-care',
    consultationFee: 1200,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.7,
    totalReviews: 38,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Jahangir Kabir',
    gender: 'M',
    email: 'dr.jahangir.ortho@caresync.health',
    professionalTitle: 'Senior Arthroplasty & Joint Surgeon',
    departmentSlug: 'orthopedics',
    departmentName: 'Orthopedics',
    specialization: 'Knee & Hip Osteoarthritis',
    experience: 17,
    registrationNumber: 'BMDC-A-47830',
    biography:
      'Senior joint specialist advising on conservative osteoarthritis management, joint injections, and knee replacement.',
    medicalConditions: ['Osteoarthritis', 'Hip Pain', 'Stiff Knees', 'Osteoporosis'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2005 },
      { degree: 'MS (Orthopedics)', institution: 'NITOR', year: 2011 },
    ],
    clinicSlug: 'mirpur-bone-joint-rehab-clinic',
    consultationFee: 1450,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 86,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Farzana Yasmin',
    gender: 'F',
    email: 'dr.farzana.ortho@caresync.health',
    professionalTitle: 'Pediatric Orthopedics & Spine Consultant',
    departmentSlug: 'orthopedics',
    departmentName: 'Orthopedics',
    specialization: 'Scoliosis, Posture & Bone Health',
    experience: 10,
    registrationNumber: 'BMDC-A-64219',
    biography:
      'Orthopedic specialist focused on posture alignment, vitamin D bone deficiency, and fracture recovery.',
    medicalConditions: ['Posture Pain', 'Fracture Follow-Up', 'Flat Feet', 'Wrist Pain'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2012 },
      { degree: 'D-Ortho', institution: 'NITOR', year: 2017 },
    ],
    clinicSlug: 'mirpur-bone-joint-rehab-clinic',
    consultationFee: 1100,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 52,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Mostafizur Rahman',
    gender: 'M',
    email: 'dr.mostafizur.ortho@caresync.health',
    professionalTitle: 'Hand, Shoulder & Microsurgery Specialist',
    departmentSlug: 'orthopedics',
    departmentName: 'Orthopedics',
    specialization: 'Frozen Shoulder & Carpal Tunnel Care',
    experience: 12,
    registrationNumber: 'BMDC-A-59412',
    biography:
      'Upper-limb orthopedic consultant treating frozen shoulder, tennis elbow, carpal tunnel, and tendonitis.',
    medicalConditions: ['Frozen Shoulder', 'Carpal Tunnel', 'Tennis Elbow', 'Tendonitis'],
    qualifications: [
      { degree: 'MBBS', institution: 'Rajshahi Medical College', year: 2010 },
      { degree: 'MS (Orthopedics)', institution: 'BSMMU', year: 2016 },
    ],
    clinicSlug: 'rajshahi-specialty-medical-center',
    consultationFee: 1150,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 45,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Nasimul Huda',
    gender: 'M',
    email: 'dr.nasimul.ortho@caresync.health',
    professionalTitle: 'Spine & Sports Rehabilitation Physician',
    departmentSlug: 'orthopedics',
    departmentName: 'Orthopedics',
    specialization: 'Slipped Disc & Non-Surgical Spine Care',
    experience: 9,
    registrationNumber: 'BMDC-A-68550',
    biography:
      'Spine specialist guiding MRI report review, disc herniation rehab, and ergonomic recovery remotely and in clinic.',
    medicalConditions: ['Slipped Disc', 'Lower Back Pain', 'Cervical Spondylosis', 'Heel Pain'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sylhet MAG Osmani Medical College', year: 2013 },
      { degree: 'MS (Orthopedics)', institution: 'NITOR', year: 2019 },
    ],
    clinicSlug: 'familybridge-remote-care-collective',
    consultationFee: 1050,
    consultationModes: ['Online'],
    averageRating: 4.7,
    totalReviews: 37,
    applicationStatus: 'approved',
    isVerified: true,
  },

  // ===================== 6. GENERAL MEDICINE (6 verified) =====================
  {
    name: 'Dr. Rafiqul Haque',
    gender: 'M',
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
    consultationFee: 700,
    consultationModes: ['Online'],
    averageRating: 4.8,
    totalReviews: 95,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Sumaiya Akter',
    gender: 'F',
    email: 'dr.sumaiya.genmed@caresync.health',
    professionalTitle: 'Consultant Family Physician',
    departmentSlug: 'general-medicine',
    departmentName: 'General Medicine',
    specialization: 'Preventive Primary Care & Women Wellness',
    experience: 8,
    registrationNumber: 'BMDC-A-71340',
    biography:
      'Accessible family doctor handling routine checkups, anemia, viral fever, urinary symptoms, and preventive labs.',
    medicalConditions: ['Viral Fever', 'Anemia', 'Gastritis', 'Preventive Checkup'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2014 },
      { degree: 'MCPS (Family Medicine)', institution: 'BCPS', year: 2019 },
    ],
    clinicSlug: 'banglamed-virtual-care-network',
    consultationFee: 650,
    consultationModes: ['Online'],
    averageRating: 4.9,
    totalReviews: 78,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Anisur Rahman',
    gender: 'M',
    email: 'dr.anisur.genmed@caresync.health',
    professionalTitle: 'Senior General Practitioner',
    departmentSlug: 'general-medicine',
    departmentName: 'General Medicine',
    specialization: 'Acute Care, Dengue & Fever Management',
    experience: 14,
    registrationNumber: 'BMDC-A-53881',
    biography:
      'Experienced primary physician managing seasonal dengue monitoring, typhoid, respiratory infections, and BP checks.',
    medicalConditions: ['Dengue Follow-Up', 'Persistent Cough', 'Acid Reflux', 'Weakness'],
    qualifications: [
      { degree: 'MBBS', institution: 'Mymensingh Medical College', year: 2008 },
      { degree: 'CCD', institution: 'BIRDEM', year: 2013 },
    ],
    clinicSlug: 'mymensingh-medscan-diagnostic-suite',
    consultationFee: 750,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 69,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Ishrat Jahan',
    gender: 'F',
    email: 'dr.ishrat.genmed@caresync.health',
    professionalTitle: 'General Medicine & Diabetes Physician',
    departmentSlug: 'general-medicine',
    departmentName: 'General Medicine',
    specialization: 'Diabetes Screening & Lifestyle Medicine',
    experience: 9,
    registrationNumber: 'BMDC-A-67195',
    biography:
      'Family care physician focused on early diabetes reversal, vitamin deficiency correction, and stress-related fatigue.',
    medicalConditions: ['Blood Sugar', 'Vitamin D Deficiency', 'Fatigue', 'Body Ache'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2013 },
      { degree: 'CCD', institution: 'BIRDEM', year: 2018 },
    ],
    clinicSlug: 'caresync-national-telehealth-hub',
    consultationFee: 700,
    consultationModes: ['Online'],
    averageRating: 4.8,
    totalReviews: 54,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Kazi Naimul Islam',
    gender: 'M',
    email: 'dr.naimul.genmed@caresync.health',
    professionalTitle: 'Primary Care & Telehealth Doctor',
    departmentSlug: 'general-medicine',
    departmentName: 'General Medicine',
    specialization: 'Same-Day Outpatient & Lab Review',
    experience: 7,
    registrationNumber: 'BMDC-A-74910',
    biography:
      'Responsive general physician helping busy professionals with same-day sick visits and diagnostic report reviews.',
    medicalConditions: ['Sore Throat', 'Cold & Flu', 'Lab Report Review', 'Stomach Pain'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2015 },
      { degree: 'MPH', institution: 'North South University', year: 2020 },
    ],
    clinicSlug: 'banglamed-virtual-care-network',
    consultationFee: 600,
    consultationModes: ['Online'],
    averageRating: 4.7,
    totalReviews: 48,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Rumana Begum',
    gender: 'F',
    email: 'dr.rumana.genmed@caresync.health',
    professionalTitle: 'Family Medicine Consultant',
    departmentSlug: 'general-medicine',
    departmentName: 'General Medicine',
    specialization: 'Geriatric & Multi-Generational Primary Care',
    experience: 12,
    registrationNumber: 'BMDC-A-57630',
    biography:
      'Dedicated family medicine specialist caring for elderly medication reviews, blood pressure, and everyday ailments.',
    medicalConditions: ['Senior Care', 'Blood Pressure', 'Joint Stiffness', 'Indigestion'],
    qualifications: [
      { degree: 'MBBS', institution: 'Khulna Medical College', year: 2010 },
      { degree: 'FCPS (Family Medicine)', institution: 'BCPS', year: 2016 },
    ],
    clinicSlug: 'khulna-riverview-general-hospital',
    consultationFee: 800,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 63,
    applicationStatus: 'approved',
    isVerified: true,
  },

  // ===================== 7. OPHTHALMOLOGY (6 verified) =====================
  {
    name: 'Dr. Shireen Akter',
    gender: 'F',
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
    consultationFee: 1100,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.7,
    totalReviews: 36,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Saiful Islam',
    gender: 'M',
    email: 'dr.saiful.eye@caresync.health',
    professionalTitle: 'Senior Cataract & Refractive Surgeon',
    departmentSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    specialization: 'Phaco Cataract & LASIK Counseling',
    experience: 14,
    registrationNumber: 'BMDC-A-54608',
    biography:
      'Senior ophthalmologist performing micro-incision cataract evaluations, refractive consultations, and vision testing.',
    medicalConditions: ['Cataract', 'Myopia', 'Vision Check', 'Glare Sensitivity'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2008 },
      { degree: 'MS (Ophthalmology)', institution: 'NIOH', year: 2014 },
    ],
    clinicSlug: 'uttara-vision-eye-care-institute',
    consultationFee: 1250,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 79,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Mahbuba Khanam',
    gender: 'F',
    email: 'dr.mahbuba.eye@caresync.health',
    professionalTitle: 'Glaucoma & Cornea Specialist',
    departmentSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    specialization: 'Eye Pressure, Allergy & Dry-Eye Syndrome',
    experience: 10,
    registrationNumber: 'BMDC-A-63882',
    biography:
      'Ophthalmologist dedicated to glaucoma preservation, allergic conjunctivitis, and computer vision syndrome.',
    medicalConditions: ['Glaucoma', 'Red Eyes', 'Digital Eye Strain', 'Eye Allergy'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2012 },
      { degree: 'FCPS (Ophthalmology)', institution: 'BCPS', year: 2018 },
    ],
    clinicSlug: 'uttara-vision-eye-care-institute',
    consultationFee: 1150,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 57,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Monirul Hasan',
    gender: 'M',
    email: 'dr.monirul.eye@caresync.health',
    professionalTitle: 'Vitreo-Retina Consultant',
    departmentSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    specialization: 'Diabetic Retinopathy & Macular Care',
    experience: 13,
    registrationNumber: 'BMDC-A-56991',
    biography:
      'Retina consultant managing diabetic eye changes, retinal floaters, and OCT scan interpretation.',
    medicalConditions: ['Diabetic Eye', 'Eye Floaters', 'Macular Degeneration', 'Blurred Vision'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2009 },
      { degree: 'DO', institution: 'BSMMU', year: 2014 },
    ],
    clinicSlug: 'khulna-riverview-general-hospital',
    consultationFee: 1100,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 44,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Sadia Afrin',
    gender: 'F',
    email: 'dr.sadia.eye@caresync.health',
    professionalTitle: 'Pediatric Ophthalmologist',
    departmentSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    specialization: 'Child Vision Screening & Squint Care',
    experience: 8,
    registrationNumber: 'BMDC-A-71605',
    biography:
      'Child eye specialist screening school-age myopia, lazy eye, tear-duct blockages, and digital screen fatigue.',
    medicalConditions: ['Child Myopia', 'Squint Care', 'Watery Eyes', 'Screen Fatigue'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2014 },
      { degree: 'FCPS (Ophthalmology)', institution: 'BCPS', year: 2020 },
    ],
    clinicSlug: 'dermcare-online-skin-eye-practice',
    consultationFee: 1000,
    consultationModes: ['Online'],
    averageRating: 4.9,
    totalReviews: 42,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Golam Kibria',
    gender: 'M',
    email: 'dr.golam.eye@caresync.health',
    professionalTitle: 'Consultant Ophthalmologist',
    departmentSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    specialization: 'Corneal Infections & Contact Lens Safety',
    experience: 11,
    registrationNumber: 'BMDC-A-61477',
    biography:
      'Eye specialist managing styes, conjunctivitis, contact lens irritation, and comprehensive eye prescriptions.',
    medicalConditions: ['Eye Stye', 'Conjunctivitis', 'Contact Lens Care', 'Dry Eyes'],
    qualifications: [
      { degree: 'MBBS', institution: 'Rajshahi Medical College', year: 2011 },
      { degree: 'MS (Ophthalmology)', institution: 'NIOH', year: 2017 },
    ],
    clinicSlug: 'shastholine-mobile-telemedicine',
    consultationFee: 900,
    consultationModes: ['Online'],
    averageRating: 4.7,
    totalReviews: 31,
    applicationStatus: 'approved',
    isVerified: true,
  },

  // ===================== 8. INTERNAL MEDICINE (6 verified) =====================
  {
    name: 'Dr. Kamal Hossain',
    gender: 'M',
    email: 'doctor@caresync.com',
    professionalTitle: 'Senior Consultant, Internal Medicine',
    departmentSlug: 'internal-medicine',
    departmentName: 'Internal Medicine',
    specialization: 'Adult Internal Medicine & Cardiometabolic Care',
    experience: 15,
    registrationNumber: 'BMDC-A-51209',
    biography:
      'Board-certified internal medicine consultant specializing in hypertension, type 2 diabetes, thyroid disorders, and preventive adult care.',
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
    clinicSlug: 'united-heart-vascular-care',
    consultationFee: 1300,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.9,
    totalReviews: 64,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Rezwanul Kabir',
    gender: 'M',
    email: 'dr.rezwanul.seed@caresync.health',
    professionalTitle: 'Consultant, Internal & Preventive Medicine',
    departmentSlug: 'internal-medicine',
    departmentName: 'Internal Medicine',
    specialization: 'Metabolic & Respiratory Medicine',
    experience: 10,
    registrationNumber: 'BMDC-A-63940',
    biography:
      'Evidence-based internal medicine specialist offering longitudinal care for asthma, metabolic syndrome, and post-viral recovery.',
    medicalConditions: ['Asthma', 'Metabolic Syndrome', 'Anemia', 'Persistent Cough'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2012 },
      { degree: 'MD (Internal Medicine)', institution: 'BSMMU', year: 2018 },
    ],
    clinicSlug: 'caresync-national-telehealth-hub',
    consultationFee: 1150,
    consultationModes: ['Online', 'In-Person'],
    averageRating: 4.8,
    totalReviews: 29,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Nasreen Sultana',
    gender: 'F',
    email: 'dr.nasreen.intmed@caresync.health',
    professionalTitle: 'Senior Consultant, Endocrinology & Internal Medicine',
    departmentSlug: 'internal-medicine',
    departmentName: 'Internal Medicine',
    specialization: 'Thyroid, PCOS & Hormonal Medicine',
    experience: 14,
    registrationNumber: 'BMDC-A-54390',
    biography:
      'Internal medicine specialist caring for complex thyroid imbalances, insulin resistance, and women metabolic health.',
    medicalConditions: ['Hypothyroidism', 'PCOS Metabolic Care', 'Diabetes', 'Weight Management'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2008 },
      { degree: 'FCPS (Medicine)', institution: 'BCPS', year: 2014 },
    ],
    clinicSlug: 'evergreen-cardiac-general-hospital',
    consultationFee: 1400,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 82,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Zahidul Islam',
    gender: 'M',
    email: 'dr.zahidul.intmed@caresync.health',
    professionalTitle: 'Consultant, Internal & Chest Medicine',
    departmentSlug: 'internal-medicine',
    departmentName: 'Internal Medicine',
    specialization: 'COPD, Asthma & Complex Adult Infections',
    experience: 12,
    registrationNumber: 'BMDC-A-58601',
    biography:
      'Internal medicine physician managing chronic bronchitis, difficult asthma, fatty liver, and unexplained fever workups.',
    medicalConditions: ['COPD', 'Fatty Liver', 'Shortness of Breath', 'Prolonged Fever'],
    qualifications: [
      { degree: 'MBBS', institution: 'Chittagong Medical College', year: 2010 },
      { degree: 'MD (Internal Medicine)', institution: 'BSMMU', year: 2016 },
    ],
    clinicSlug: 'agrabad-molecular-lab-imaging',
    consultationFee: 1100,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.8,
    totalReviews: 47,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Humayra Tabassum',
    gender: 'F',
    email: 'dr.humayra.intmed@caresync.health',
    professionalTitle: 'Rheumatology & Internal Medicine Specialist',
    departmentSlug: 'internal-medicine',
    departmentName: 'Internal Medicine',
    specialization: 'Autoimmune Arthritis & Lupus Care',
    experience: 9,
    registrationNumber: 'BMDC-A-68914',
    biography:
      'Internal medicine specialist diagnosing inflammatory joint pain, gout, autoimmune fatigue, and connective tissue disorders.',
    medicalConditions: ['Rheumatoid Arthritis', 'Gout', 'Autoimmune Fatigue', 'Joint Swelling'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2013 },
      { degree: 'MD (Internal Medicine)', institution: 'BSMMU', year: 2019 },
    ],
    clinicSlug: 'panthapath-precision-diagnostics',
    consultationFee: 1250,
    consultationModes: ['In-Person', 'Online'],
    averageRating: 4.9,
    totalReviews: 56,
    applicationStatus: 'approved',
    isVerified: true,
  },
  {
    name: 'Dr. Shafiul Azam',
    gender: 'M',
    email: 'dr.shafiul.intmed@caresync.health',
    professionalTitle: 'Internal Medicine & Geriatric Consultant',
    departmentSlug: 'internal-medicine',
    departmentName: 'Internal Medicine',
    specialization: 'Multi-Morbidity & Elderly Preventive Care',
    experience: 13,
    registrationNumber: 'BMDC-A-56128',
    biography:
      'Internal medicine physician coordinating diabetes, kidney protection, and hypertension care for older adults.',
    medicalConditions: ['Kidney Protection', 'Hypertension', 'Diabetes', 'Geriatric Wellness'],
    qualifications: [
      { degree: 'MBBS', institution: 'Rajshahi Medical College', year: 2009 },
      { degree: 'FCPS (Medicine)', institution: 'BCPS', year: 2015 },
    ],
    clinicSlug: 'familybridge-remote-care-collective',
    consultationFee: 1050,
    consultationModes: ['Online'],
    averageRating: 4.8,
    totalReviews: 49,
    applicationStatus: 'approved',
    isVerified: true,
  },

  // ===================== PENDING DOCTOR APPLICATIONS (6 unique for Admin Review!) =====================
  {
    name: 'Dr. Nafisa Tabassum',
    gender: 'F',
    email: 'dr.nafisa.pending@caresync.health',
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
    clinicSlug: 'caresync-national-telehealth-hub',
    consultationFee: 950,
    consultationModes: ['Online'],
    averageRating: null,
    totalReviews: 0,
    applicationStatus: 'pending',
    isVerified: false,
  },
  {
    name: 'Dr. Sazzadul Karim',
    gender: 'M',
    email: 'dr.sazzadul.pending@caresync.health',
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
    clinicSlug: 'chattogram-family-child-care',
    consultationFee: 1250,
    consultationModes: ['Online', 'In-Person'],
    averageRating: null,
    totalReviews: 0,
    applicationStatus: 'pending',
    isVerified: false,
  },
  {
    name: 'Dr. Tasneem Chowdhury',
    gender: 'F',
    email: 'dr.tasneem.pending@caresync.health',
    professionalTitle: 'Cardiology Registrar',
    departmentSlug: 'cardiology',
    departmentName: 'Cardiology',
    specialization: 'Non-Invasive Cardiology',
    experience: 6,
    registrationNumber: 'BMDC-A-85120',
    biography:
      'Cardiology specialist applying for verified telehealth and ECG follow-up consultations.',
    medicalConditions: ['Hypertension', 'Lipid Disorders', 'Palpitations'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sir Salimullah Medical College', year: 2016 },
      { degree: 'D-Card', institution: 'NICVD', year: 2022 },
    ],
    clinicSlug: 'united-heart-vascular-care',
    consultationFee: 1200,
    consultationModes: ['Online', 'In-Person'],
    averageRating: null,
    totalReviews: 0,
    applicationStatus: 'pending',
    isVerified: false,
  },
  {
    name: 'Dr. Muntasir Billah',
    gender: 'M',
    email: 'dr.muntasir.pending@caresync.health',
    professionalTitle: 'Orthopedic Trauma Surgeon',
    departmentSlug: 'orthopedics',
    departmentName: 'Orthopedics',
    specialization: 'Sports & Fracture Care',
    experience: 8,
    registrationNumber: 'BMDC-A-86304',
    biography: 'Orthopedic specialist submitting BMDC registration for CareSync verification.',
    medicalConditions: ['Knee Injury', 'Back Strain', 'Fracture Rehab'],
    qualifications: [
      { degree: 'MBBS', institution: 'Mymensingh Medical College', year: 2014 },
      { degree: 'MS (Orthopedics)', institution: 'NITOR', year: 2021 },
    ],
    clinicSlug: 'mirpur-bone-joint-rehab-clinic',
    consultationFee: 1100,
    consultationModes: ['In-Person', 'Online'],
    averageRating: null,
    totalReviews: 0,
    applicationStatus: 'pending',
    isVerified: false,
  },
  {
    name: 'Dr. Fabiha Rahman',
    gender: 'F',
    email: 'dr.fabiha.pending@caresync.health',
    professionalTitle: 'Pediatrician',
    departmentSlug: 'pediatrics',
    departmentName: 'Pediatrics',
    specialization: 'Childhood Nutrition & Primary Pediatrics',
    experience: 5,
    registrationNumber: 'BMDC-A-87419',
    biography:
      'Pediatrician applying to offer evening parent telehealth consultations across Bangladesh.',
    medicalConditions: ['Child Fever', 'Nutrition', 'Vaccination'],
    qualifications: [
      { degree: 'MBBS', institution: 'Dhaka Medical College', year: 2017 },
      { degree: 'DCH', institution: 'BSMMU', year: 2022 },
    ],
    clinicSlug: 'banani-kids-adolescent-clinic',
    consultationFee: 850,
    consultationModes: ['Online'],
    averageRating: null,
    totalReviews: 0,
    applicationStatus: 'pending',
    isVerified: false,
  },
  {
    name: 'Dr. Hasibul Alam',
    gender: 'M',
    email: 'dr.hasibul.pending@caresync.health',
    professionalTitle: 'Ophthalmology Specialist',
    departmentSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    specialization: 'General Eye Care & Optometry',
    experience: 6,
    registrationNumber: 'BMDC-A-88291',
    biography: 'Eye specialist seeking approval to join CareSync ophthalmology network.',
    medicalConditions: ['Dry Eyes', 'Blurred Vision', 'Eye Allergy'],
    qualifications: [
      { degree: 'MBBS', institution: 'Sylhet MAG Osmani Medical College', year: 2016 },
      { degree: 'DO', institution: 'BSMMU', year: 2022 },
    ],
    clinicSlug: 'sylhet-modern-diagnostics-care',
    consultationFee: 950,
    consultationModes: ['Online', 'In-Person'],
    averageRating: null,
    totalReviews: 0,
    applicationStatus: 'pending',
    isVerified: false,
  },
];

const EXTRA_PATIENTS = [
  {
    name: 'Nusrat Jahan',
    email: 'nusrat.patient@caresync.health',
    phone: '+8801712345601',
    monthsAgo: 5,
  },
  {
    name: 'Tariqul Islam',
    email: 'tariqul.patient@caresync.health',
    phone: '+8801712345602',
    monthsAgo: 4,
  },
  {
    name: 'Farjana Akter',
    email: 'farjana.patient@caresync.health',
    phone: '+8801712345603',
    monthsAgo: 3,
  },
  {
    name: 'Mahmudul Hasan',
    email: 'mahmudul.patient@caresync.health',
    phone: '+8801712345604',
    monthsAgo: 2,
  },
  {
    name: 'Sadia Islam',
    email: 'sadia.patient@caresync.health',
    phone: '+8801712345605',
    monthsAgo: 1,
  },
  {
    name: 'Mehedi Hasan',
    email: 'mehedi.patient@caresync.health',
    phone: '+8801712345606',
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

  // Assign 100% unique gender-matched portraits and assert ZERO duplicate images globally!
  let femaleIdx = 0;
  let maleIdx = 0;
  const specialistsWithUniqueImages = ALL_SPECIALISTS_RAW.map((spec) => {
    const profileImage =
      spec.gender === 'F' ? UNIQUE_FEMALE_PORTRAITS[femaleIdx++] : UNIQUE_MALE_PORTRAITS[maleIdx++];
    if (!profileImage) {
      throw new Error(`Ran out of unique ${spec.gender} portrait URLs at ${spec.name}`);
    }
    return { ...spec, profileImage };
  });

  const allImageUrls = [
    ...ALL_CLINICS.map((c) => c.image),
    ...specialistsWithUniqueImages.map((s) => s.profileImage),
  ];
  const uniqueImageSet = new Set(allImageUrls);
  if (uniqueImageSet.size !== allImageUrls.length) {
    throw new Error(
      `Duplicate image URL detected! Total=${allImageUrls.length}, Unique=${uniqueImageSet.size}`,
    );
  }

  // 1. Upsert all 8 Departments
  const deptBySlug = new Map<string, { _id: { toString(): string }; name: string; slug: string }>();
  for (const dept of INITIAL_DEPARTMENTS) {
    const doc = await Department.findOneAndUpdate(
      { slug: dept.slug },
      { $setOnInsert: dept },
      { upsert: true, returnDocument: 'after' },
    ).lean();
    if (doc) deptBySlug.set(dept.slug, doc);
  }

  // 2. Upsert all 24 Clinics (6 per category × 4 categories), updating images to enforce 100% uniqueness
  const clinicBySlug = new Map<
    string,
    { _id: { toString(): string }; name: string; slug: string; city: string; address: string }
  >();
  for (const c of ALL_CLINICS) {
    const doc = await Clinic.findOneAndUpdate(
      { slug: c.slug },
      {
        $set: {
          name: c.name,
          category: c.category,
          description: c.description,
          image: c.image,
          city: c.city,
          address: c.address,
          departmentSlugs: c.departmentSlugs,
          availableServices: c.availableServices,
          consultationModes: c.consultationModes,
          phone: c.phone,
          email: c.email,
          openingHours: c.openingHours,
          coordinates: c.coordinates,
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).lean();
    if (doc) clinicBySlug.set(c.slug, doc);
  }

  // 3. Upsert all 54 Specialists (48 verified = 6/department + 6 pending), enforcing unique portrait URLs
  const defaultPassword =
    rawEnv.DEMO_OPERATOR_PASSWORD?.trim() || `Seed-${crypto.randomBytes(8).toString('hex')}Aa1`;
  const defaultHash = await hashPassword(defaultPassword);

  const profileByEmail = new Map<
    string,
    {
      _id: Types.ObjectId;
      userId: Types.ObjectId;
      name: string;
      profileImage: string;
      professionalTitle: string;
      departmentId: string;
      departmentName: string;
      departmentSlug: string;
      registrationNumber: string;
      qualifications: string[];
      clinicId: string | null;
      clinicName: string;
      clinicAddress: string;
      city: string;
      consultationFee: number;
      consultationModes: ConsultationMode[];
      isVerified: boolean;
    }
  >();

  let specialistsSynced = 0;
  for (let i = 0; i < specialistsWithUniqueImages.length; i += 1) {
    const spec = specialistsWithUniqueImages[i]!;
    const emailLower = spec.email.toLowerCase();
    const clinic = clinicBySlug.get(spec.clinicSlug);
    const dept = deptBySlug.get(spec.departmentSlug);
    const joinedDate =
      spec.applicationStatus === 'pending' ? daysAgo(i % 5) : daysAgo(20 + (i % 140));

    let user = await User.findOne({ email: emailLower });
    if (!user) {
      user = await User.create({
        name: spec.name,
        email: emailLower,
        password: defaultHash,
        profileImage: spec.profileImage,
        phone: `+8801711${String(200000 + i)}`,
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
        createdAt: joinedDate,
      });
    } else {
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            name: spec.name,
            profileImage: spec.profileImage,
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

    const profileDoc = await DoctorProfile.findOneAndUpdate(
      { userId: user._id },
      {
        $set: {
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
          languages: ['English', 'Bengali'],
          clinicId: clinic ? clinic._id.toString() : spec.clinicSlug,
          clinicName: clinic ? clinic.name : spec.clinicSlug,
          clinicAddress: clinic ? clinic.address : 'Dhaka, Bangladesh',
          city: clinic ? clinic.city : 'Dhaka',
          consultationFee: spec.consultationFee,
          feeVariesBySlot: false,
          consultationModes: spec.consultationModes,
          averageRating: spec.averageRating,
          totalReviews: spec.totalReviews,
          applicationStatus:
            spec.applicationStatus === 'approved'
              ? DOCTOR_APPLICATION_STATUS.APPROVED
              : DOCTOR_APPLICATION_STATUS.PENDING,
          isVerified: spec.isVerified,
        },
        $setOnInsert: {
          userId: user._id,
          documentIds: [],
          submittedAt: joinedDate,
          reviewedAt: spec.applicationStatus === 'approved' ? joinedDate : null,
        },
      },
      { upsert: true, returnDocument: 'after' },
    ).lean();

    if (profileDoc && spec.applicationStatus === 'approved') {
      profileByEmail.set(emailLower, {
        _id: profileDoc._id,
        userId: user._id,
        name: spec.name,
        profileImage: spec.profileImage,
        professionalTitle: spec.professionalTitle,
        departmentId: dept ? dept._id.toString() : spec.departmentSlug,
        departmentName: spec.departmentName,
        departmentSlug: spec.departmentSlug,
        registrationNumber: spec.registrationNumber,
        qualifications: spec.qualifications.map((q) => q.degree),
        clinicId: clinic ? clinic._id.toString() : null,
        clinicName: clinic ? clinic.name : spec.clinicSlug,
        clinicAddress: clinic ? clinic.address : 'Dhaka, Bangladesh',
        city: clinic ? clinic.city : 'Dhaka',
        consultationFee: spec.consultationFee,
        consultationModes: spec.consultationModes,
        isVerified: spec.isVerified,
      });
    }
    specialistsSynced += 1;
  }

  // 4. Ensure Demo Patients exist (patient@caresync.com + 6 additional patients)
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

  // 5. Fast bulk-upsert upcoming open slots for ALL 48 verified doctors (next 7 days, 4 slots/day)
  const now = new Date();
  const slotTemplates: Array<{ start: string; end: string; preferredMode: ConsultationMode }> = [
    { start: '10:00', end: '10:30', preferredMode: 'Online' },
    { start: '11:30', end: '12:00', preferredMode: 'In-Person' },
    { start: '16:00', end: '16:30', preferredMode: 'Online' },
    { start: '19:00', end: '19:30', preferredMode: 'In-Person' },
  ];

  const bulkSlotOps: Parameters<typeof ConsultationSlot.bulkWrite>[0] = [];
  for (const prof of profileByEmail.values()) {
    for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
      const dateStr = formatUtcToDhakaDate(addDays(now, dayOffset));
      for (const tpl of slotTemplates) {
        const { startAt, endAt } = parseDhakaSlotInterval({
          date: dateStr,
          startTime: tpl.start,
          endTime: tpl.end,
        });
        if (startAt.getTime() <= now.getTime() + 45 * 60 * 1000) continue;

        const mode: ConsultationMode = prof.consultationModes.includes(tpl.preferredMode)
          ? tpl.preferredMode
          : (prof.consultationModes[0] ?? 'Online');

        bulkSlotOps.push({
          updateOne: {
            filter: { doctorId: prof._id, startAt, endAt },
            update: {
              $setOnInsert: {
                doctorId: prof._id,
                doctorUserId: prof.userId,
                doctorName: prof.name,
                clinicId: prof.clinicId,
                clinicName: prof.clinicName,
                clinicAddress: prof.clinicAddress,
                startAt,
                endAt,
                consultationFee: prof.consultationFee,
                consultationMode: mode,
                status: 'available',
                appointmentId: null,
                holdExpiresAt: null,
              },
            },
            upsert: true,
          },
        });
      }
    }
  }

  let openSlotsUpserted = 0;
  if (bulkSlotOps.length > 0) {
    const bulkRes = await ConsultationSlot.bulkWrite(bulkSlotOps, { ordered: false });
    openSlotsUpserted = bulkRes.upsertedCount;
  }

  // 6. Seed 12 additional completed consultations across ALL 8 departments (total 24+ completed consultations!)
  const extraCompletedPlans = [
    {
      ref: 'CS-APT-SEED-013',
      invoiceNo: 'INV-2026-9013',
      txId: 'TXN-SEED-2026-013',
      payRef: 'REF-SEED-2026-013',
      rxRef: 'RX-2026-9013',
      doctorEmail: 'dr.shakilur.cardio@caresync.health',
      patientIndex: 1,
      daysBack: 48,
      dhakaStart: '10:00',
      dhakaEnd: '10:30',
      mode: 'Online' as ConsultationMode,
      method: 'Visa Card',
      symptoms: 'Post-hypertension check and lipid review.',
      assessment: 'Stable cardiovascular markers; maintain low-sodium diet.',
      rating: 5,
      comment: 'Dr. Shakilur gave a thorough, clear explanation of my ECG and cholesterol trends.',
    },
    {
      ref: 'CS-APT-SEED-014',
      invoiceNo: 'INV-2026-9014',
      txId: 'TXN-SEED-2026-014',
      payRef: 'REF-SEED-2026-014',
      rxRef: 'RX-2026-9014',
      doctorEmail: 'dr.lamia.neuro@caresync.health',
      patientIndex: 2,
      daysBack: 39,
      dhakaStart: '16:00',
      dhakaEnd: '16:30',
      mode: 'Online' as ConsultationMode,
      method: 'bKash',
      symptoms: 'Recurring tension headaches and poor sleep quality.',
      assessment: 'Tension-type headache with sleep disruption; advised magnesium & sleep hygiene.',
      rating: 5,
      comment: 'Dr. Lamia listened patiently and helped reduce my weekly headaches dramatically.',
    },
    {
      ref: 'CS-APT-SEED-015',
      invoiceNo: 'INV-2026-9015',
      txId: 'TXN-SEED-2026-015',
      payRef: 'REF-SEED-2026-015',
      rxRef: 'RX-2026-9015',
      doctorEmail: 'dr.rehana.peds@caresync.health',
      patientIndex: 3,
      daysBack: 33,
      dhakaStart: '11:00',
      dhakaEnd: '11:30',
      mode: 'In-Person' as ConsultationMode,
      method: 'Nagad',
      symptoms: 'Winter wheezing follow-up for 6-year-old.',
      assessment: 'Well-controlled mild pediatric asthma; spacer inhaler technique reviewed.',
      rating: 5,
      comment: 'Kind, reassuring pediatric pulmonologist—our child felt comfortable immediately.',
    },
    {
      ref: 'CS-APT-SEED-016',
      invoiceNo: 'INV-2026-9016',
      txId: 'TXN-SEED-2026-016',
      payRef: 'REF-SEED-2026-016',
      rxRef: 'RX-2026-9016',
      doctorEmail: 'dr.sharmin.derm@caresync.health',
      patientIndex: 0,
      daysBack: 27,
      dhakaStart: '15:00',
      dhakaEnd: '15:30',
      mode: 'In-Person' as ConsultationMode,
      method: 'Mastercard',
      symptoms: 'Persistent scalp itching and mild seasonal plaques.',
      assessment: 'Mild scalp psoriasis; prescribed medicated shampoo and soothing lotion.',
      rating: 5,
      comment:
        'Dr. Sharmin Nahar diagnosed my issue within minutes and the prescription worked great.',
    },
    {
      ref: 'CS-APT-SEED-017',
      invoiceNo: 'INV-2026-9017',
      txId: 'TXN-SEED-2026-017',
      payRef: 'REF-SEED-2026-017',
      rxRef: 'RX-2026-9017',
      doctorEmail: 'dr.jahangir.ortho@caresync.health',
      patientIndex: 4,
      daysBack: 24,
      dhakaStart: '11:30',
      dhakaEnd: '12:00',
      mode: 'In-Person' as ConsultationMode,
      method: 'Visa Card',
      symptoms: 'Morning knee stiffness when climbing stairs.',
      assessment:
        'Early knee osteoarthritis; structured quad strengthening and joint support plan.',
      rating: 5,
      comment: 'Clear non-surgical knee care plan and helpful physiotherapy exercises.',
    },
    {
      ref: 'CS-APT-SEED-018',
      invoiceNo: 'INV-2026-9018',
      txId: 'TXN-SEED-2026-018',
      payRef: 'REF-SEED-2026-018',
      rxRef: 'RX-2026-9018',
      doctorEmail: 'dr.sumaiya.genmed@caresync.health',
      patientIndex: 5,
      daysBack: 18,
      dhakaStart: '19:00',
      dhakaEnd: '19:30',
      mode: 'Online' as ConsultationMode,
      method: 'bKash',
      symptoms: 'Mild fatigue and routine CBC lab review.',
      assessment: 'Mild iron deficiency anemia; oral iron supplementation and dietary counseling.',
      rating: 5,
      comment: 'Fast evening online appointment with Dr. Sumaiya—affordable and very helpful.',
    },
    {
      ref: 'CS-APT-SEED-019',
      invoiceNo: 'INV-2026-9019',
      txId: 'TXN-SEED-2026-019',
      payRef: 'REF-SEED-2026-019',
      rxRef: 'RX-2026-9019',
      doctorEmail: 'dr.saiful.eye@caresync.health',
      patientIndex: 0,
      daysBack: 15,
      dhakaStart: '10:30',
      dhakaEnd: '11:00',
      mode: 'In-Person' as ConsultationMode,
      method: 'bKash',
      symptoms: 'Evening screen glare and eye dryness.',
      assessment:
        'Digital eye strain with mild tear film instability; preservative-free lubricating drops.',
      rating: 5,
      comment: 'Excellent vision assessment and quick PDF receipt right in my dashboard.',
    },
    {
      ref: 'CS-APT-SEED-020',
      invoiceNo: 'INV-2026-9020',
      txId: 'TXN-SEED-2026-020',
      payRef: 'REF-SEED-2026-020',
      rxRef: 'RX-2026-9020',
      doctorEmail: 'dr.nasreen.intmed@caresync.health',
      patientIndex: 6,
      daysBack: 10,
      dhakaStart: '16:30',
      dhakaEnd: '17:00',
      mode: 'Online' as ConsultationMode,
      method: 'Nagad',
      symptoms: 'Thyroid panel follow-up and energy levels check.',
      assessment: 'Euthyroid on current dose; repeat TSH in 3 months.',
      rating: 5,
      comment: 'Dr. Nasreen Sultana reviewed every report carefully and answered all my concerns.',
    },
  ];

  let extraCompletedSeeded = 0;
  for (const plan of extraCompletedPlans) {
    const existingApt = await Appointment.findOne({ appointmentReference: plan.ref }).lean();
    if (existingApt) continue;

    const prof = profileByEmail.get(plan.doctorEmail.toLowerCase());
    if (!prof) continue;
    const patUser = patientUsers[plan.patientIndex] ?? primaryPatient;

    const visitDateStr = formatUtcToDhakaDate(daysAgo(plan.daysBack));
    const { startAt, endAt } = parseDhakaSlotInterval({
      date: visitDateStr,
      startTime: plan.dhakaStart,
      endTime: plan.dhakaEnd,
    });
    const paidAt = new Date(startAt.getTime() - 16 * 60 * 60 * 1000);

    const slot = await ConsultationSlot.findOneAndUpdate(
      { doctorId: prof._id, startAt, endAt },
      {
        $setOnInsert: {
          doctorId: prof._id,
          doctorUserId: prof.userId,
          doctorName: prof.name,
          clinicId: prof.clinicId,
          clinicName: prof.clinicName,
          clinicAddress: prof.clinicAddress,
          startAt,
          endAt,
          consultationFee: prof.consultationFee,
          consultationMode: plan.mode,
          status: 'booked',
        },
      },
      { upsert: true, returnDocument: 'after' },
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
      doctorName: prof.name,
      doctorProfileImage: prof.profileImage,
      departmentId: prof.departmentId,
      departmentName: prof.departmentName,
      departmentSlug: prof.departmentSlug,
      doctorQualifications: prof.qualifications,
      doctorRegistrationNumber: prof.registrationNumber,
      doctorIsVerified: prof.isVerified,
      clinicId: prof.clinicId,
      clinicName: prof.clinicName,
      clinicCity: prof.city,
      clinicAddress: prof.clinicAddress,
      consultationMode: plan.mode,
      consultationFee: prof.consultationFee,
      currency: 'BDT',
      startAt,
      endAt,
      symptoms: plan.symptoms,
      medicalHistory: 'Reviewed during CareSync specialist visit.',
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
        clinicalObservations: 'Clinical review completed with patient.',
        patientInstructions: 'Follow medication schedule and lifestyle advice.',
        followUpNotes: 'Book follow-up in 4 weeks if symptoms persist.',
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
      doctorName: prof.name,
      doctorRegistrationNumber: prof.registrationNumber,
      departmentName: prof.departmentName,
      doctorProfileImage: prof.profileImage,
      clinicName: prof.clinicName,
      clinicAddress: prof.clinicAddress,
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
      paymentMethod: plan.method,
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
      doctorName: prof.name,
      doctorProfessionalTitle: prof.professionalTitle,
      doctorQualifications: prof.qualifications,
      doctorRegistrationNumber: prof.registrationNumber,
      departmentName: prof.departmentName,
      clinicName: prof.clinicName,
      consultationDate: startAt,
      consultationMode: plan.mode,
      clinicalAssessment: plan.assessment,
      medicines: [
        {
          name: 'Supportive Therapy',
          strength: 'Standard',
          dose: 'As directed',
          frequency: 'Once daily',
          duration: '14 days',
          route: 'Oral',
          instructions: 'Follow clinical instructions carefully.',
        },
      ],
      additionalInstructions: 'Maintain balanced nutrition, hydration, and rest.',
      followUpDate: formatUtcToDhakaDate(addDays(startAt, 30)),
      followUpInstructions: 'Bring follow-up logs or updated reports at next visit.',
      issuedAt: endAt,
      createdAt: endAt,
    });

    const parts = patUser.name.trim().split(/\s+/);
    const anonName =
      parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]}.` : patUser.name;

    await Review.create({
      appointmentId: apt._id,
      doctorId: prof._id,
      patientId: patUser._id,
      patientName: anonName,
      patientAvatar: patUser.profileImage ?? null,
      departmentName: prof.departmentName,
      consultationMode: plan.mode,
      rating: plan.rating,
      comment: plan.comment,
      isPublic: true,
      isVerifiedConsultation: true,
      createdAt: addDays(endAt, 1),
    });

    extraCompletedSeeded += 1;
  }

  // Also sync unique doctorProfileImage on any previously seeded Appointments & Payments
  for (const prof of profileByEmail.values()) {
    await Appointment.updateMany(
      { doctorId: prof._id },
      { $set: { doctorProfileImage: prof.profileImage } },
    );
    await Payment.updateMany(
      { doctorId: prof._id },
      { $set: { doctorProfileImage: prof.profileImage } },
    );
  }

  // 7. Seed 6 Saved Specialists in patient@caresync.com wishlist
  const wishlistEmails = [
    'dr.farhana.seed@caresync.health',
    'dr.tanvir.seed@caresync.health',
    'dr.samira.seed@caresync.health',
    'dr.rehana.peds@caresync.health',
    'dr.saiful.eye@caresync.health',
    'dr.nasreen.intmed@caresync.health',
  ];
  let savedSeeded = 0;
  for (const email of wishlistEmails) {
    const prof = profileByEmail.get(email);
    if (!prof) continue;
    await SavedSpecialist.updateOne(
      { patientId: primaryPatient._id, doctorId: prof._id },
      { $setOnInsert: { patientId: primaryPatient._id, doctorId: prof._id, savedAt: now } },
      { upsert: true },
    );
    savedSeeded += 1;
  }

  // 8. Seed 18 Support Tickets (6 Open, 6 In Progress, 6 Resolved)
  const supportTickets: Array<{
    ticketId: string;
    name: string;
    email: string;
    subject: string;
    message: string;
    status: SupportTicketStatus;
    resolutionNote: string | null;
    daysBack: number;
  }> = [
    // 6 Open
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
    {
      ticketId: 'CS-2026-41006',
      name: 'Dr. Tasneem Chowdhury',
      email: 'dr.tasneem.pending@caresync.health',
      subject: 'Clinic Affiliation Update',
      message:
        'Please confirm whether I can list both Gulshan and online telehealth availability once approved.',
      status: 'Open',
      resolutionNote: null,
      daysBack: 1,
    },
    {
      ticketId: 'CS-2026-41007',
      name: 'Sadia Islam',
      email: 'sadia.patient@caresync.health',
      subject: 'Pediatric Slot Request',
      message: 'Looking for weekend morning slots with a pediatric specialist in Dhaka.',
      status: 'Open',
      resolutionNote: null,
      daysBack: 0,
    },
    {
      ticketId: 'CS-2026-41008',
      name: 'Mehedi Hasan',
      email: 'mehedi.patient@caresync.health',
      subject: 'Diagnostic Report Upload Help',
      message:
        'How can I share my recent blood test PDF with my cardiologist ahead of the video call?',
      status: 'Open',
      resolutionNote: null,
      daysBack: 2,
    },
    {
      ticketId: 'CS-2026-41009',
      name: 'Nusrat Jahan',
      email: 'nusrat.patient@caresync.health',
      subject: 'Family Member Booking Question',
      message:
        'Can I book an in-person ophthalmology consultation for my father using my patient account?',
      status: 'Open',
      resolutionNote: null,
      daysBack: 1,
    },
    // 6 In Progress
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
      ticketId: 'CS-2026-41010',
      name: 'Dr. Sazzadul Karim',
      email: 'dr.sazzadul.pending@caresync.health',
      subject: 'BMDC Document Clarity Check',
      message:
        'Checking if my uploaded neurology degree PDF is readable by the admin verification team.',
      status: 'In Progress',
      resolutionNote: 'Assigned to Medical Credentialing Desk.',
      daysBack: 3,
    },
    {
      ticketId: 'CS-2026-41011',
      name: 'Amina Rahman',
      email: 'patient@caresync.com',
      subject: 'SSLCommerz Receipt Verification',
      message: 'Requesting confirmation on my bKash payment timestamp shown in payment history.',
      status: 'In Progress',
      resolutionNote: 'Cross-checking SSLCommerz sandbox settlement record.',
      daysBack: 2,
    },
    {
      ticketId: 'CS-2026-41012',
      name: 'Dr. Muntasir Billah',
      email: 'dr.muntasir.pending@caresync.health',
      subject: 'Orthopedics Department Listing',
      message: 'Ensuring my sports trauma sub-specialty tags appear properly once verified.',
      status: 'In Progress',
      resolutionNote: 'Reviewing profile specialty metadata.',
      daysBack: 4,
    },
    {
      ticketId: 'CS-2026-41013',
      name: 'Mahmudul Hasan',
      email: 'mahmudul.patient@caresync.health',
      subject: 'Follow-Up Prescription Clarification',
      message: 'Need quick assistance downloading my orthopedic consultation notes attachment.',
      status: 'In Progress',
      resolutionNote: 'Support specialist assisting patient with portal link.',
      daysBack: 3,
    },
    // 6 Resolved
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
      ticketId: 'CS-2026-41014',
      name: 'Nusrat Jahan',
      email: 'nusrat.patient@caresync.health',
      subject: 'Google Sign-In Account Link',
      message: 'Verified my patient profile photo and Google OAuth sign-in cleanly.',
      status: 'Resolved',
      resolutionNote: 'Confirmed session persistence across reloads.',
      daysBack: 16,
    },
    {
      ticketId: 'CS-2026-41015',
      name: 'Tariqul Islam',
      email: 'tariqul.patient@caresync.health',
      subject: 'PDF Prescription Font Query',
      message: 'Everything prints clearly now from the digital prescription viewer.',
      status: 'Resolved',
      resolutionNote: 'Verified PDFKit prescription download rendering.',
      daysBack: 14,
    },
    {
      ticketId: 'CS-2026-41016',
      name: 'Farjana Akter',
      email: 'farjana.patient@caresync.health',
      subject: 'Clinic Map Directions in Dhanmondi',
      message: 'Needed exact road landmark for Dhaka Neuro & Spine Center.',
      status: 'Resolved',
      resolutionNote: 'Shared clinic coordinates and parking entrance instructions.',
      daysBack: 10,
    },
    {
      ticketId: 'CS-2026-41017',
      name: 'Sadia Islam',
      email: 'sadia.patient@caresync.health',
      subject: 'Saved Specialists Wishlist Sync',
      message: 'Confirmed my bookmarked doctors sync cleanly between desktop and mobile.',
      status: 'Resolved',
      resolutionNote: 'Verified account wishlist persistence.',
      daysBack: 8,
    },
    {
      ticketId: 'CS-2026-41018',
      name: 'Mehedi Hasan',
      email: 'mehedi.patient@caresync.health',
      subject: 'AI Health Assistant Language Support',
      message: 'Asked whether Bangla and English symptom descriptions are both supported.',
      status: 'Resolved',
      resolutionNote: 'Confirmed bilingual en/bn guidance and emergency safety red-flag triage.',
      daysBack: 7,
    },
  ];

  let ticketsSeeded = 0;
  for (const t of supportTickets) {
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
    departmentsCount: INITIAL_DEPARTMENTS.length,
    clinicsCount: ALL_CLINICS.length,
    specialistsSynced,
    uniqueImagesVerified: uniqueImageSet.size,
    openSlotsUpserted,
    extraCompletedSeeded,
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
      logger.info('Full 6-per-category unique-image demo ecosystem seed completed.', summary);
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
