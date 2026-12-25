import mongoose, { Schema, type Model } from 'mongoose';

import { CONSULTATION_MODES } from '../../constants/app.constants.js';
import type { IConsultationNoteAttachment, IPrescription } from './consultation.interface.js';

const prescriptionMedicineSubSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 140 },
    strength: { type: String, trim: true, default: null, maxlength: 60 },
    dose: { type: String, trim: true, default: null, maxlength: 80 },
    frequency: { type: String, trim: true, default: null, maxlength: 80 },
    duration: { type: String, trim: true, default: null, maxlength: 80 },
    route: { type: String, trim: true, default: null, maxlength: 60 },
    instructions: { type: String, trim: true, default: null, maxlength: 300 },
  },
  { _id: false },
);

const prescriptionSchema = new Schema<IPrescription>(
  {
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      unique: true,
    },
    appointmentReference: { type: String, required: true, trim: true },
    prescriptionReference: { type: String, required: true, unique: true, trim: true },
    status: {
      type: String,
      enum: ['draft', 'issued'],
      default: 'draft',
      required: true,
    },
    patientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    patientName: { type: String, required: true, trim: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'DoctorProfile', required: true, index: true },
    doctorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    doctorName: { type: String, required: true, trim: true },
    doctorProfessionalTitle: { type: String, trim: true, default: null },
    doctorQualifications: { type: [String], default: [] },
    doctorRegistrationNumber: { type: String, trim: true, default: null },
    departmentName: { type: String, trim: true, default: null },
    clinicName: { type: String, trim: true, default: null },
    consultationDate: { type: Date, required: true },
    consultationMode: { type: String, enum: CONSULTATION_MODES, required: true },
    clinicalAssessment: { type: String, trim: true, default: null, maxlength: 2000 },
    medicines: { type: [prescriptionMedicineSubSchema], default: [] },
    additionalInstructions: { type: String, trim: true, default: null, maxlength: 2000 },
    followUpDate: { type: String, trim: true, default: null, maxlength: 20 },
    followUpInstructions: { type: String, trim: true, default: null, maxlength: 1000 },
    issuedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: 'prescriptions',
    versionKey: false,
  },
);

const consultationNoteAttachmentSchema = new Schema<IConsultationNoteAttachment>(
  {
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      index: true,
    },
    patientId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'DoctorProfile', required: true },
    doctorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    doctorName: { type: String, required: true, trim: true },
    displayName: { type: String, required: true, trim: true, maxlength: 140 },
    storageKey: { type: String, required: true, select: false },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true, min: 1 },
    summary: { type: String, trim: true, default: null, maxlength: 500 },
    visibility: {
      type: String,
      enum: ['patient_visible', 'doctor_draft'],
      default: 'patient_visible',
      required: true,
    },
    issuedAt: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
    collection: 'consultation_note_attachments',
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        const sanitized = ret as { storageKey?: unknown };
        delete sanitized.storageKey;
        return sanitized;
      },
    },
  },
);

export const Prescription: Model<IPrescription> =
  (mongoose.models.Prescription as Model<IPrescription> | undefined) ??
  mongoose.model<IPrescription>('Prescription', prescriptionSchema);

export const ConsultationNoteAttachment: Model<IConsultationNoteAttachment> =
  (mongoose.models.ConsultationNoteAttachment as Model<IConsultationNoteAttachment> | undefined) ??
  mongoose.model<IConsultationNoteAttachment>(
    'ConsultationNoteAttachment',
    consultationNoteAttachmentSchema,
  );
