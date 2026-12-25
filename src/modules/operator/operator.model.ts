import mongoose, { Schema, type Model } from 'mongoose';

import {
  CONSULTATION_MODES,
  DOCTOR_APPLICATION_STATUSES,
  VERIFICATION_DOCUMENT_CATEGORIES,
} from '../../constants/app.constants.js';
import type { IDoctorProfile, IVerificationDocument } from './operator.interface.js';

const verificationDocumentSchema = new Schema<IVerificationDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: VERIFICATION_DOCUMENT_CATEGORIES,
      required: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    storageKey: {
      type: String,
      required: true,
      select: false,
    },
    fileSize: {
      type: Number,
      required: true,
      min: 1,
    },
    mimeType: {
      type: String,
      required: true,
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'verification_documents',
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

const qualificationSubSchema = new Schema(
  {
    degree: { type: String, required: true, trim: true, maxlength: 80 },
    specialization: { type: String, trim: true, maxlength: 100 },
    institution: { type: String, required: true, trim: true, maxlength: 150 },
    year: { type: Number, required: true, min: 1960, max: 2100 },
  },
  { _id: false },
);

const experienceHistorySubSchema = new Schema(
  {
    position: { type: String, required: true, trim: true, maxlength: 120 },
    institution: { type: String, required: true, trim: true, maxlength: 150 },
    department: { type: String, trim: true, maxlength: 100 },
    startYear: { type: Number, min: 1960, max: 2100 },
    endYear: { type: Number, min: 1960, max: 2100, default: null },
    summary: { type: String, trim: true, maxlength: 400 },
  },
  { _id: false },
);

const doctorProfileSchema = new Schema<IDoctorProfile>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    professionalTitle: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    departmentId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    departmentName: {
      type: String,
      trim: true,
      default: null,
      maxlength: 120,
    },
    specialization: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    qualifications: {
      type: [qualificationSubSchema],
      required: true,
      validate: {
        validator: (arr: unknown[]) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one medical qualification is required.',
      },
    },
    experience: {
      type: Number,
      required: true,
      min: 0,
      max: 65,
    },
    registrationNumber: {
      type: String,
      required: true,
      trim: true,
      unique: true,
      maxlength: 60,
    },
    biography: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1500,
    },
    clinicalInterests: {
      type: [String],
      default: [],
    },
    medicalConditions: {
      type: [String],
      default: [],
    },
    experienceHistory: {
      type: [experienceHistorySubSchema],
      default: [],
    },
    languages: {
      type: [String],
      default: ['English', 'Bengali'],
    },
    clinicId: {
      type: String,
      trim: true,
      default: null,
    },
    additionalClinicIds: {
      type: [String],
      default: [],
    },
    clinicName: {
      type: String,
      trim: true,
      default: null,
      maxlength: 120,
    },
    clinicAddress: {
      type: String,
      trim: true,
      default: null,
      maxlength: 200,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    consultationFee: {
      type: Number,
      required: true,
      min: 0,
      max: 100000,
    },
    feeVariesBySlot: {
      type: Boolean,
      default: false,
    },
    consultationModes: {
      type: [String],
      enum: CONSULTATION_MODES,
      required: true,
      validate: {
        validator: (arr: unknown[]) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one consultation mode is required.',
      },
    },
    averageRating: {
      type: Number,
      min: 1,
      max: 5,
      default: null,
    },
    totalReviews: {
      type: Number,
      min: 0,
      default: 0,
    },
    documentIds: {
      type: [Schema.Types.ObjectId],
      ref: 'VerificationDocument',
      default: [],
    },
    applicationStatus: {
      type: String,
      enum: DOCTOR_APPLICATION_STATUSES,
      default: 'pending',
      required: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
      required: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null,
      maxlength: 1000,
    },
    previousDecision: {
      type: String,
      trim: true,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
    resubmittedAt: {
      type: Date,
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'doctor_profiles',
    versionKey: false,
  },
);

doctorProfileSchema.index({ applicationStatus: 1, isVerified: 1, submittedAt: -1 });
doctorProfileSchema.index({ applicationStatus: 1, departmentId: 1, city: 1, consultationFee: 1 });
doctorProfileSchema.index({
  applicationStatus: 1,
  consultationModes: 1,
  averageRating: -1,
  totalReviews: -1,
  _id: 1,
});
doctorProfileSchema.index({ applicationStatus: 1, consultationFee: 1, _id: 1 });
doctorProfileSchema.index({ clinicId: 1, applicationStatus: 1 });

export const VerificationDocument: Model<IVerificationDocument> =
  (mongoose.models.VerificationDocument as Model<IVerificationDocument> | undefined) ??
  mongoose.model<IVerificationDocument>('VerificationDocument', verificationDocumentSchema);

export const DoctorProfile: Model<IDoctorProfile> =
  (mongoose.models.DoctorProfile as Model<IDoctorProfile> | undefined) ??
  mongoose.model<IDoctorProfile>('DoctorProfile', doctorProfileSchema);
