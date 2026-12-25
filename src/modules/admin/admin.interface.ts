import type {
  AccountStatus,
  ConsultationMode,
  DoctorApplicationStatus,
  UserRole,
} from '../../constants/app.constants.js';
import type {
  QualificationEntry,
  UploadedVerificationDocumentDto,
} from '../operator/operator.interface.js';

export type AdminUserSortOption = 'newest' | 'oldest' | 'name_asc' | 'name_desc';

export interface AdminUserDto {
  id: string;
  name: string;
  email: string;
  profileImage: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserProfessionalSummaryDto {
  doctorApplicationId: string | null;
  professionalTitle: string | null;
  departmentName: string | null;
  clinicName: string | null;
  applicationStatus: DoctorApplicationStatus;
  isVerified: boolean;
}

export interface AdminUserDetailsDto extends AdminUserDto {
  phone: string | null;
  suspensionReason: string | null;
  professionalProfile: AdminUserProfessionalSummaryDto | null;
}

export interface AdminUserSummary {
  totalUsers: number;
  patientCount: number;
  operatorCount: number;
  adminCount: number;
  suspendedCount: number;
}

export type AdminDoctorSortOption = 'newest' | 'oldest' | 'name_asc' | 'experience_desc';

export interface AdminDoctorItemDto {
  id: string;
  userId: string;
  name: string;
  email: string;
  profileImage: string | null;
  professionalTitle: string;
  departmentId: string;
  departmentName: string;
  registrationNumber: string;
  experience: number;
  applicationStatus: DoctorApplicationStatus;
  isVerified: boolean;
  accountStatus: AccountStatus;
  submittedAt: string;
  reviewedAt: string | null;
}

export interface DoctorReviewDetailsDto extends AdminDoctorItemDto {
  phone: string | null;
  specialization: string;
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
  rejectionReason: string | null;
  previousDecision: string | null;
  resubmittedAt: string | null;
  suspensionReason: string | null;
}

export interface AdminDoctorSummary {
  totalDoctors: number;
  pendingApplications: number;
  approvedDoctors: number;
  rejectedApplications: number;
  verifiedDoctors: number;
  suspendedDoctors: number;
}

export interface CredentialDocumentStreamResult {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  fileSize: number;
}
