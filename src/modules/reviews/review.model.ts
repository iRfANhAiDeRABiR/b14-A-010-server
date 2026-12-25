import mongoose, { Schema, type Model, type Types } from 'mongoose';

import { CONSULTATION_MODES, type ConsultationMode } from '../../constants/app.constants.js';

export interface IReview {
  _id: Types.ObjectId;
  appointmentId: Types.ObjectId;
  doctorId: Types.ObjectId;
  patientId: Types.ObjectId;
  patientName: string;
  patientAvatar?: string | null;
  departmentName?: string | null;
  consultationMode?: ConsultationMode;
  rating: number;
  comment: string;
  isPublic: boolean;
  isVerifiedConsultation: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<IReview>(
  {
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      unique: true,
    },
    doctorId: {
      type: Schema.Types.ObjectId,
      ref: 'DoctorProfile',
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
    patientAvatar: { type: String, trim: true, default: null },
    departmentName: { type: String, trim: true, default: null },
    consultationMode: { type: String, enum: CONSULTATION_MODES, default: 'Online' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, default: '', maxlength: 1000 },
    isPublic: { type: Boolean, default: true, required: true },
    isVerifiedConsultation: { type: Boolean, default: true, required: true },
  },
  {
    timestamps: true,
    collection: 'reviews',
    versionKey: false,
  },
);

reviewSchema.index({ doctorId: 1, isPublic: 1, createdAt: -1 });
reviewSchema.index({ isPublic: 1, rating: -1, createdAt: -1 });

export const Review: Model<IReview> =
  (mongoose.models.Review as Model<IReview> | undefined) ??
  mongoose.model<IReview>('Review', reviewSchema);
