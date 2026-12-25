import type { Types } from 'mongoose';

import type {
  AppointmentStatus,
  AttendanceStatus,
  ConsultationMode,
  ConsultationProgress,
  PaymentStatus,
} from '../../constants/app.constants.js';
import type { ClinicalNoteVisibility } from '../appointments/appointment.interface.js';

export type PrescriptionStatus = 'draft' | 'issued';

export interface PrescriptionMedicineEntry {
  name: string;
  strength?: string | null;
  dose?: string | null;
  frequency?: string | null;
  duration?: string | null;
  route?: string | null;
  instructions?: string | null;
}

export interface IPrescription {
  _id: Types.ObjectId;
  appointmentId: Types.ObjectId;
  appointmentReference: string;
  prescriptionReference: string;
  status: PrescriptionStatus;
  patientId: Types.ObjectId;
  patientName: string;
  doctorId: Types.ObjectId;
  doctorUserId: Types.ObjectId;
  doctorName: string;
  doctorProfessionalTitle?: string | null;
  doctorQualifications: string[];
  doctorRegistrationNumber?: string | null;
  departmentName?: string | null;
  clinicName?: string | null;
  consultationDate: Date;
  consultationMode: ConsultationMode;
  clinicalAssessment?: string | null;
  medicines: PrescriptionMedicineEntry[];
  additionalInstructions?: string | null;
  followUpDate?: string | null;
  followUpInstructions?: string | null;
  issuedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IConsultationNoteAttachment {
  _id: Types.ObjectId;
  appointmentId: Types.ObjectId;
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  doctorUserId: Types.ObjectId;
  doctorName: string;
  displayName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  summary?: string | null;
  visibility: ClinicalNoteVisibility;
  issuedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface OperatorAppointmentQueueItemDto {
  id: string;
  appointmentReference: string;
  slotId: string;
  patient: {
    id: string;
    name: string;
    profileImage: string | null;
  };
  consultationMode: ConsultationMode;
  startAt: string;
  endAt: string;
  appointmentStatus: AppointmentStatus;
  paymentStatus: PaymentStatus;
  consultationProgress: ConsultationProgress;
  attendance: AttendanceStatus;
  queuePosition: number;
  clinicName: string | null;
  canMarkAttendance: boolean;
  canStartConsultation: boolean;
  hasPrescription: boolean;
  hasConsultationNotes: boolean;
  updatedAt: string;
}

export interface OperatorQueueSummaryDto {
  date: string;
  scheduledCount: number;
  presentCount: number;
  inProgressCount: number;
  completedCount: number;
  absentCount: number;
  waitingCount: number;
  remainingCount: number;
}

export interface ConsultationNotesTextDto {
  appointmentId: string;
  consultationSummary: string;
  clinicalObservations?: string;
  patientInstructions?: string;
  followUpNotes?: string;
  visibility: ClinicalNoteVisibility;
  updatedAt: string | null;
}

export interface OperatorConsultationDetailDto {
  id: string;
  appointmentReference: string;
  slotId: string;
  version: number;
  doctor: {
    id: string;
    name: string;
    qualifications: string[];
    registrationNumber: string | null;
    departmentName: string | null;
    clinicId: string | null;
    clinicName: string | null;
    clinicAddress: string | null;
    clinicCity: string | null;
  };
  patient: {
    id: string;
    name: string;
    profileImage: string | null;
    phone: string | null;
  };
  consultationMode: ConsultationMode;
  consultationFee: number;
  currency: string;
  startAt: string;
  endAt: string;
  appointmentStatus: AppointmentStatus;
  paymentStatus: PaymentStatus;
  consultationProgress: ConsultationProgress;
  attendance: AttendanceStatus;
  symptoms: string;
  medicalHistory: string;
  previousVisits: Array<{
    id: string;
    appointmentReference: string;
    visitedAt: string;
    consultationMode: ConsultationMode;
    summary: string;
    doctorName: string;
  }>;
  hasPrescription: boolean;
  prescriptionStatus: PrescriptionStatus | null;
  prescriptionIssuedAt: string | null;
  hasConsultationNotes: boolean;
  clinicalNotes: ConsultationNotesTextDto | null;
  createdAt: string;
  paidAt: string | null;
  confirmedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  updatedAt: string;
  permissions: {
    canMarkAttendance: boolean;
    canCorrectAttendance: boolean;
    canStartConsultation: boolean;
    canCompleteConsultation: boolean;
    canAccessMeeting: boolean;
    canWritePrescription: boolean;
    canIssuePrescription: boolean;
    canEditNotes: boolean;
    canUploadDocuments: boolean;
  };
}

export interface PrescriptionRecordDto {
  id: string;
  appointmentId: string;
  appointmentReference: string;
  prescriptionReference: string;
  status: PrescriptionStatus;
  issuedAt: string;
  updatedAt: string;
  consultationDate: string;
  consultationMode: ConsultationMode;
  doctor: {
    id: string;
    name: string;
    professionalTitle: string | null;
    qualifications: string[];
    registrationNumber: string | null;
    departmentName: string | null;
    clinicName: string | null;
  };
  patient: {
    name: string;
  };
  diagnosisSummary: string | null;
  clinicalAssessment: string | null;
  medications: PrescriptionMedicineEntry[];
  clinicalInstructions: string | null;
  additionalInstructions: string | null;
  followUpDate: string | null;
  followUpGuidance: string | null;
  followUpInstructions: string | null;
  downloadAvailable: boolean;
}

export interface ConsultationNoteDocumentDto {
  id: string;
  appointmentId: string;
  displayName: string;
  issuedAt: string;
  mimeType: string;
  fileSize: number;
  doctorName: string;
  summary: string | null;
  visibility: ClinicalNoteVisibility;
  canDelete: boolean;
}
