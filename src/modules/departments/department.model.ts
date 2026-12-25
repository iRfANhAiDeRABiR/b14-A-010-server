import mongoose, { Schema, type Model } from 'mongoose';

import type { IDepartment } from './department.interface.js';

const departmentSchema = new Schema<IDepartment>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
      unique: true,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      minlength: 2,
      maxlength: 90,
      unique: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    icon: {
      type: String,
      trim: true,
      default: 'stethoscope',
      maxlength: 40,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'departments',
    versionKey: false,
  },
);

departmentSchema.index({ isActive: 1, name: 1 });

export const Department: Model<IDepartment> =
  (mongoose.models.Department as Model<IDepartment> | undefined) ??
  mongoose.model<IDepartment>('Department', departmentSchema);
