import type { Types } from 'mongoose';

import type { ConsultationMode, SlotStatus } from '../../constants/app.constants.js';

export interface IConsultationSlot {
  _id: Types.ObjectId;
  doctorId: Types.ObjectId;
  doctorUserId: Types.ObjectId;
  doctorName: string;
  clinicId?: string | null;
  clinicName?: string | null;
  clinicAddress?: string | null;
  startAt: Date;
  endAt: Date;
  consultationFee: number;
  consultationMode: ConsultationMode;
  status: SlotStatus;
  appointmentId?: Types.ObjectId | null;
  holdExpiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConsultationSlotDto {
  id: string;
  doctorId: string;
  doctorName: string;
  clinicId: string | null;
  clinicName: string | null;
  startAt: string;
  endAt: string;
  consultationFee: number;
  consultationMode: ConsultationMode;
  status: SlotStatus;
  canEdit: boolean;
  canDelete: boolean;
  appointmentId: string | null;
  holdExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleSummaryDto {
  todaySlots: number;
  availableSlots: number;
  bookedSlots: number;
  upcomingConsultations: number;
  heldSlots: number;
}

export type PublicAppointmentSlotStatus = 'available' | 'booked' | 'expired' | 'unavailable';

export interface PublicAppointmentSlotDto {
  id: string;
  doctorId: string;
  clinicId: string | null;
  clinicName: string | null;
  clinicAddress: string | null;
  startAt: string;
  endAt: string;
  consultationMode: ConsultationMode;
  consultationFee: number;
  status: PublicAppointmentSlotStatus;
}

export interface DoctorAvailabilityMetaDto {
  date: string;
  timezone: 'Asia/Dhaka';
  nextAvailableDate: string | null;
}

export interface DoctorMonthlyAvailabilityDto {
  month: string;
  availableDates: string[];
  unavailableDates: string[];
}
