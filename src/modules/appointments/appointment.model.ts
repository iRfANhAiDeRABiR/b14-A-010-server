import mongoose, { Schema, type Model } from 'mongoose';

import {
  APPOINTMENT_STATUSES,
  ATTENDANCE_STATUSES,
  CONSULTATION_MODES,
  CONSULTATION_PROGRESS_STATUSES,
  DOMAIN_CONVENTIONS,
  PAYMENT_STATUSES,
} from '../../constants/app.constants.js';
import type { IAppointment } from './appointment.interface.js';

const clinicalNotesSubSchema = new Schema(
  {
    consultationSummary: { type: String, trim: true, maxlength: 2000 },
    clinicalObservations: { type: String, trim: true, maxlength: 2000 },
    patientInstructions: { type: String, trim: true, maxlength: 2000 },
    followUpNotes: { type: String, trim: true, maxlength: 1000 },
    visibility: {
      type: String,
      enum: ['doctor_draft', 'patient_visible'],
      default: 'doctor_draft',
    },
    updatedAt: { type: Date, default: null },
  },
  { _id: false },
);

const appointmentSchema = new Schema<IAppointment>(
  {
    appointmentReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: null,
    },
    slotId: {
      type: Schema.Types.ObjectId,
      ref: 'ConsultationSlot',
      required: true,
      index: true,
    },
    patientId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    patientName: { type: String, required: true, trim: true, maxlength: 100 },
    patientEmail: { type: String, required: true, trim: true, lowercase: true },
    patientPhone: { type: String, trim: true, default: null },
    patientProfileImage: { type: String, trim: true, default: null },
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
    doctorName: { type: String, required: true, trim: true, maxlength: 100 },
    departmentId: { type: String, required: true, trim: true },
    departmentName: { type: String, required: true, trim: true },
    departmentSlug: { type: String, trim: true, default: null },
    doctorProfileImage: { type: String, trim: true, default: null },
    doctorQualifications: { type: [String], default: [] },
    doctorRegistrationNumber: { type: String, trim: true, default: null },
    doctorIsVerified: { type: Boolean, default: false },
    clinicId: { type: String, trim: true, default: null },
    clinicName: { type: String, trim: true, default: null },
    clinicCity: { type: String, trim: true, default: null },
    clinicAddress: { type: String, trim: true, default: null },
    consultationMode: {
      type: String,
      enum: CONSULTATION_MODES,
      required: true,
    },
    consultationFee: {
      type: Number,
      required: true,
      min: 0,
      max: 100000,
    },
    currency: {
      type: String,
      default: DOMAIN_CONVENTIONS.CURRENCY,
      required: true,
    },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    symptoms: { type: String, required: true, trim: true, maxlength: 1500 },
    medicalHistory: { type: String, trim: true, default: null, maxlength: 2000 },
    appointmentStatus: {
      type: String,
      enum: APPOINTMENT_STATUSES,
      default: 'Pending',
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'Unpaid',
      required: true,
    },
    consultationProgress: {
      type: String,
      enum: CONSULTATION_PROGRESS_STATUSES,
      default: 'Pending',
      required: true,
    },
    attendance: {
      type: String,
      enum: ATTENDANCE_STATUSES,
      default: 'Not Marked',
      required: true,
    },
    reservationExpiresAt: { type: Date, default: null },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    paymentReference: { type: String, trim: true, default: null },
    transactionId: { type: String, trim: true, default: null },
    paymentProcessing: { type: Boolean, default: false, required: true },
    paidAt: { type: Date, default: null },
    confirmedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    prescriptionIssuedAt: { type: Date, default: null },
    hasPrescription: { type: Boolean, default: false, required: true },
    hasConsultationNotes: { type: Boolean, default: false, required: true },
    hasReview: { type: Boolean, default: false, required: true },
    meetingUrl: { type: String, trim: true, default: null },
    clinicalNotes: { type: clinicalNotesSubSchema, default: null },
    version: { type: Number, default: 1, required: true },
  },
  {
    timestamps: true,
    collection: 'appointments',
    versionKey: false,
  },
);

// Database-level double-booking guard: at most ONE active Pending or Confirmed booking per slot
appointmentSchema.index(
  { slotId: 1 },
  {
    unique: true,
    partialFilterExpression: { appointmentStatus: { $in: ['Pending', 'Confirmed'] } },
  },
);

// Patient-scoped idempotency key deduplication
appointmentSchema.index(
  { patientId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);

appointmentSchema.index({ patientId: 1, startAt: -1 });
appointmentSchema.index({ doctorId: 1, startAt: 1 });
appointmentSchema.index({ appointmentStatus: 1, createdAt: -1 });

export const Appointment: Model<IAppointment> =
  (mongoose.models.Appointment as Model<IAppointment> | undefined) ??
  mongoose.model<IAppointment>('Appointment', appointmentSchema);
