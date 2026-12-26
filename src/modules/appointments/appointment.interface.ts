import type { Types } from 'mongoose';

import type {
  AppointmentStatus,
  AttendanceStatus,
  ConsultationMode,
  ConsultationProgress,
  PaymentStatus,
} from '../../constants/app.constants.js';

export type ClinicalNoteVisibility = 'doctor_draft' | 'patient_visible';

export interface EmbeddedClinicalNotes {
  consultationSummary?: string;
  clinicalObservations?: string;
  patientInstructions?: string;
  followUpNotes?: string;
  visibility: ClinicalNoteVisibility;
  updatedAt?: Date | null;
}

export interface IAppointment {
  _id: Types.ObjectId;
  appointmentReference: string;
  idempotencyKey?: string | null;
  slotId: Types.ObjectId;
  patientId: Types.ObjectId;
  patientName: string;
  patientEmail: string;
  patientPhone?: string | null;
  patientProfileImage?: string | null;
  doctorId: Types.ObjectId;
  doctorUserId: Types.ObjectId;
  doctorName: string;
  departmentId: string;
  departmentName: string;
  departmentSlug?: string | null;
  doctorProfileImage?: string | null;
  doctorQualifications: string[];
  doctorRegistrationNumber?: string | null;
  doctorIsVerified: boolean;
  clinicId?: string | null;
  clinicName?: string | null;
  clinicCity?: string | null;
  clinicAddress?: string | null;
  consultationMode: ConsultationMode;
  consultationFee: number;
  currency: string;
  startAt: Date;
  endAt: Date;
  symptoms: string;
  medicalHistory?: string | null;
  appointmentStatus: AppointmentStatus;
  paymentStatus: PaymentStatus;
  consultationProgress: ConsultationProgress;
  attendance: AttendanceStatus;
  reservationExpiresAt?: Date | null;
  paymentId?: Types.ObjectId | null;
  paymentReference?: string | null;
  transactionId?: string | null;
  paymentProcessing: boolean;
  paidAt?: Date | null;
  confirmedAt?: Date | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  cancelledAt?: Date | null;
  prescriptionIssuedAt?: Date | null;
  hasPrescription: boolean;
  hasConsultationNotes: boolean;
  hasReview: boolean;
  meetingUrl?: string | null;
  clinicalNotes?: EmbeddedClinicalNotes | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AppointmentDoctorSummaryDto {
  id: string;
  name: string;
  departmentName?: string;
  departmentSlug?: string;
  profileImage?: string | null;
  qualifications?: string[];
  registrationNumber?: string | null;
  isVerified?: boolean;
  clinicId?: string | null;
  clinicName?: string | null;
  clinicCity?: string | null;
  clinicAddress?: string | null;
}

export interface AppointmentPatientSummaryDto {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
}

export interface AppointmentRecordDto {
  id: string;
  appointmentReference: string;
  slotId: string;
  doctor: AppointmentDoctorSummaryDto;
  patient: AppointmentPatientSummaryDto;
  appointmentStatus: AppointmentStatus;
  paymentStatus: PaymentStatus;
  consultationProgress: ConsultationProgress;
  attendance: AttendanceStatus;
  consultationMode: ConsultationMode;
  consultationFee: number;
  currency: string;
  startAt: string;
  endAt: string;
  clinicId: string | null;
  clinicName: string | null;
  clinicAddress: string | null;
  clinicCity: string | null;
  symptoms: string;
  medicalHistory: string;
  reservationExpiresAt: string | null;
  serverTime: string;
  paymentId: string | null;
  paymentReference: string | null;
  transactionId: string | null;
  paymentProcessing: boolean;
  paidAt: string | null;
  confirmedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  prescriptionIssuedAt: string | null;
  hasPrescription: boolean;
  hasConsultationNotes: boolean;
  hasReview: boolean;
  canCancel: boolean;
  canJoin: boolean;
  canReview: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AppointmentGroupCountsDto {
  all: number;
  upcoming: number;
  pending_payment: number;
  completed: number;
  cancelled: number;
}

export interface AppointmentMeetingAccessDto {
  available: boolean;
  status:
    'upcoming' | 'not_yet_available' | 'available' | 'in_progress' | 'completed' | 'unavailable';
  meetingUrl: string | null;
  providerName: string | null;
  availableFrom: string | null;
  message: string;
}

export interface AdminAppointmentPatientSummaryDto {
  id: string;
  name: string;
  email: string | null;
  profileImage: string | null;
}

export interface AdminAppointmentDoctorSummaryDto {
  id: string;
  name: string;
  profileImage: string | null;
  professionalTitle: string | null;
  specialty: string | null;
  registrationNumber: string | null;
  clinicName: string | null;
  isVerified: boolean;
}

export interface AdminAppointmentDepartmentSummaryDto {
  id: string;
  name: string;
  slug: string | null;
}

export interface AdminAppointmentDto {
  id: string;
  bookingReference: string;
  appointmentReference: string;
  patient: AdminAppointmentPatientSummaryDto;
  doctor: AdminAppointmentDoctorSummaryDto;
  department: AdminAppointmentDepartmentSummaryDto;
  patientName: string;
  patientEmail: string;
  doctorId: string;
  doctorName: string;
  departmentName: string;
  clinicName: string | null;
  consultationMode: ConsultationMode;
  fee: number;
  consultationFee: number;
  currency: string;
  startAt: string;
  endAt: string;
  appointmentStatus: AppointmentStatus;
  paymentStatus: PaymentStatus;
  consultationProgress: ConsultationProgress;
  attendance: AttendanceStatus;
  transactionId: string | null;
  createdAt: string;
}

export interface AdminAppointmentTimelineItemDto {
  type: string;
  label: string;
  timestamp: string;
}

export interface AdminAppointmentDetailsDto extends AdminAppointmentDto {
  serviceFee: number;
  totalPayable: number;
  transactionReference: string | null;
  timeline: AdminAppointmentTimelineItemDto[];
  paidAt: string | null;
  confirmedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
}

export interface AdminAppointmentSummaryDto {
  total: number;
  pending: number;
  confirmed: number;
  completed: number;
  cancelled: number;
}
