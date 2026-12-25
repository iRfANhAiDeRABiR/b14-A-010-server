import mongoose, { Schema, type Model } from 'mongoose';

import { CONSULTATION_MODES, SLOT_STATUSES } from '../../constants/app.constants.js';
import type { IConsultationSlot } from './slot.interface.js';

const consultationSlotSchema = new Schema<IConsultationSlot>(
  {
    doctorId: {
      type: Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
      index: true,
    },
    doctorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    doctorName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    clinicId: {
      type: String,
      trim: true,
      default: null,
    },
    clinicName: {
      type: String,
      trim: true,
      default: null,
      maxlength: 140,
    },
    clinicAddress: {
      type: String,
      trim: true,
      default: null,
      maxlength: 250,
    },
    startAt: {
      type: Date,
      required: true,
    },
    endAt: {
      type: Date,
      required: true,
    },
    consultationFee: {
      type: Number,
      required: true,
      min: 0,
      max: 100000,
    },
    consultationMode: {
      type: String,
      enum: CONSULTATION_MODES,
      required: true,
    },
    status: {
      type: String,
      enum: SLOT_STATUSES,
      default: 'available',
      required: true,
    },
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
    },
    holdExpiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'consultation_slots',
    versionKey: false,
  },
);

// Prevent exact duplicate active slots at the MongoDB index level
consultationSlotSchema.index(
  { doctorId: 1, startAt: 1, endAt: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['available', 'held', 'booked'] } },
  },
);

// Fast overlap & calendar range lookups
consultationSlotSchema.index({ doctorId: 1, status: 1, startAt: 1, endAt: 1 });
consultationSlotSchema.index({ doctorId: 1, consultationMode: 1, startAt: 1 });

export const ConsultationSlot: Model<IConsultationSlot> =
  (mongoose.models.ConsultationSlot as Model<IConsultationSlot> | undefined) ??
  mongoose.model<IConsultationSlot>('ConsultationSlot', consultationSlotSchema);
