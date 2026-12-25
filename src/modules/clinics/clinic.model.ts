import mongoose, { Schema, type Model } from 'mongoose';

import { CLINIC_CATEGORIES, CONSULTATION_MODES } from '../../constants/app.constants.js';
import type { IClinic } from './clinic.interface.js';

const coordinatesSubSchema = new Schema(
  {
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
  },
  { _id: false },
);

const clinicSchema = new Schema<IClinic>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      maxlength: 140,
    },
    category: {
      type: String,
      enum: CLINIC_CATEGORIES,
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1500,
    },
    image: {
      type: String,
      trim: true,
      default: null,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    address: {
      type: String,
      required: true,
      trim: true,
      maxlength: 250,
    },
    departmentSlugs: {
      type: [String],
      default: [],
    },
    availableServices: {
      type: [String],
      default: [],
    },
    consultationModes: {
      type: [String],
      enum: CONSULTATION_MODES,
      default: ['In-Person'],
    },
    phone: {
      type: String,
      trim: true,
      default: null,
      maxlength: 40,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
      maxlength: 120,
    },
    openingHours: {
      type: String,
      trim: true,
      default: null,
      maxlength: 160,
    },
    coordinates: {
      type: coordinatesSubSchema,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'clinics',
    versionKey: false,
  },
);

clinicSchema.index({ isActive: 1, city: 1, category: 1 });
clinicSchema.index({ isActive: 1, departmentSlugs: 1 });

export const Clinic: Model<IClinic> =
  (mongoose.models.Clinic as Model<IClinic> | undefined) ??
  mongoose.model<IClinic>('Clinic', clinicSchema);
