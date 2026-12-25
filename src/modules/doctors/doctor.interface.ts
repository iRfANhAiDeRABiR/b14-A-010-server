import type { ConsultationMode } from '../../constants/app.constants.js';
import type { ExperienceHistoryEntry, QualificationEntry } from '../operator/operator.interface.js';

export type DoctorSortOption =
  'rating' | 'fee_asc' | 'fee_desc' | 'experience_desc' | 'reviews_desc';

export interface DoctorDepartmentSummaryDto {
  id: string;
  name: string;
  slug: string;
}

export interface DoctorClinicSummaryDto {
  id: string;
  name: string;
  city: string;
  address?: string;
  image?: string | null;
  category?: string;
  phone?: string;
  coordinates?: {
    lat: number;
    lng: number;
  };
  consultationModes?: ConsultationMode[];
}

export interface PublicDoctorDto {
  id: string;
  fullName: string;
  professionalTitle: string;
  profileImage: string | null;
  department: DoctorDepartmentSummaryDto;
  qualifications: string[];
  experience: number;
  clinic: DoctorClinicSummaryDto;
  consultationFee: number | null;
  feeVariesBySlot: boolean;
  consultationModes: ConsultationMode[];
  averageRating: number | null;
  totalReviews: number;
  isVerified: boolean;
  conditions: string[];
}

export interface DoctorDetailDto extends PublicDoctorDto {
  registrationNumber: string | null;
  biography: string | null;
  clinicalInterests: string[];
  medicalConditions: string[];
  education: QualificationEntry[];
  experienceHistory: ExperienceHistoryEntry[];
  languages: string[];
  additionalClinics: DoctorClinicSummaryDto[];
}

export interface DoctorSuggestionsData {
  departments: Array<{ name: string; slug: string }>;
  doctors: Array<{
    id: string;
    fullName: string;
    departmentName: string;
    city: string;
  }>;
  conditions: Array<{ label: string; department?: string }>;
}
