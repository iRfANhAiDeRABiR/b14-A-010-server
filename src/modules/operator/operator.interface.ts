import type { Types } from 'mongoose';

import type {
  ConsultationMode,
  DoctorApplicationStatus,
  VerificationDocumentCategory,
} from '../../constants/app.constants.js';

export interface QualificationEntry {
  degree: string;
  specialization?: string;
  institution: string;
  year: number;
}

export interface ExperienceHistoryEntry {
  position: string;
  institution: string;
  department?: string;
  startYear?: number;
  endYear?: number | null;
  summary?: string;
}

export interface IVerificationDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  category: VerificationDocumentCategory;
  fileName: string;
  storageKey: string;
  fileSize: number;
  mimeType: string;
  uploadedAt: Date;
}

export interface IDoctorProfile {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  professionalTitle: string;
  departmentId: string;
  departmentName?: string | null;
  specialization: string;
  qualifications: QualificationEntry[];
  experience: number;
  registrationNumber: string;
  biography: string;
  clinicalInterests?: string[];
  medicalConditions: string[];
  experienceHistory?: ExperienceHistoryEntry[];
  languages?: string[];
  clinicId?: string | null;
  additionalClinicIds?: string[];
  clinicName?: string | null;
  clinicAddress?: string | null;
  city: string;
  consultationFee: number;
  feeVariesBySlot?: boolean;
  consultationModes: ConsultationMode[];
  averageRating?: number | null;
  totalReviews?: number;
  documentIds: Types.ObjectId[];
  applicationStatus: DoctorApplicationStatus;
  isVerified: boolean;
  rejectionReason?: string | null;
  previousDecision?: string | null;
  submittedAt: Date;
  resubmittedAt?: Date | null;
  reviewedAt?: Date | null;
  reviewedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UploadedVerificationDocumentDto {
  id: string;
  category: VerificationDocumentCategory;
  fileName: string;
  fileSize: number;
  mimeType: string;
  uploadedAt: string;
}

export interface OperatorProfileDto {
  id: string;
  applicationStatus: DoctorApplicationStatus;
  isVerified: boolean;
  canManageSlots: boolean;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  professionalTitle: string;
  departmentId: string;
  departmentName: string;
  specialization: string;
  experience: number;
  registrationNumber: string;
  biography: string;
  medicalConditions: string[];
  qualifications: QualificationEntry[];
  clinicId: string | null;
  clinicName: string | null;
  clinicAddress: string | null;
  city: string;
  consultationFee: number;
  consultationModes: ConsultationMode[];
  documents: UploadedVerificationDocumentDto[];
}
