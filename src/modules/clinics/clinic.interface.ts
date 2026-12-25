import type { Types } from 'mongoose';

import type { ClinicCategory, ConsultationMode } from '../../constants/app.constants.js';

export interface ClinicCoordinates {
  lat: number;
  lng: number;
}

export interface ClinicDepartmentSummaryDto {
  id: string;
  name: string;
  slug: string;
}

export interface IClinic {
  _id: Types.ObjectId;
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
  phone?: string | null;
  email?: string | null;
  openingHours?: string | null;
  coordinates?: ClinicCoordinates | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicClinicDto {
  id: string;
  name: string;
  category: ClinicCategory;
  description: string;
  image: string | null;
  city: string;
  address: string;
  departments: ClinicDepartmentSummaryDto[];
  availableServices: string[];
  doctorCount?: number;
  consultationModes: ConsultationMode[];
  phone?: string;
  email?: string;
  openingHours?: string;
  coordinates?: ClinicCoordinates;
}
