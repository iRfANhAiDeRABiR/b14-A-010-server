import type { Types } from 'mongoose';

import type { DepartmentIconKey } from '../../constants/app.constants.js';

export interface IDepartment {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  icon: DepartmentIconKey | string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicDepartmentDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  doctorCount: number;
  isActive: boolean;
}

export interface AdminDepartmentDto extends PublicDepartmentDto {
  createdAt: string;
  updatedAt: string;
}

export interface AdminDepartmentSummary {
  totalDepartments: number;
  activeDepartments: number;
  inactiveDepartments: number;
  assignedDoctorsCount: number;
}
