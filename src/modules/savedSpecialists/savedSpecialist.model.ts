import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface ISavedSpecialist {
  _id: Types.ObjectId;
  patientId: Types.ObjectId;
  doctorId: Types.ObjectId;
  savedAt: Date;
}

const savedSpecialistSchema = new Schema<ISavedSpecialist>(
  {
    patientId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    doctorId: {
      type: Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
    },
    savedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  {
    collection: 'saved_specialists',
    versionKey: false,
  },
);

savedSpecialistSchema.index({ patientId: 1, doctorId: 1 }, { unique: true });
savedSpecialistSchema.index({ patientId: 1, savedAt: -1 });

export const SavedSpecialist: Model<ISavedSpecialist> =
  (mongoose.models.SavedSpecialist as Model<ISavedSpecialist> | undefined) ??
  mongoose.model<ISavedSpecialist>('SavedSpecialist', savedSpecialistSchema);
