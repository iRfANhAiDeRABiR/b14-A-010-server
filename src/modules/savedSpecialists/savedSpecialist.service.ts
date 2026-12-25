import { Types } from 'mongoose';

import { ERROR_CODES } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PublicDoctorDto } from '../doctors/doctor.interface.js';
import { createDoctorService, type DoctorServiceDependencies } from '../doctors/doctor.service.js';
import { SavedSpecialist } from './savedSpecialist.model.js';

export interface SavedSpecialistEntry {
  doctorId: string;
  savedAt: Date;
}

export interface SavedSpecialistRecordDto extends PublicDoctorDto {
  savedAt: string;
}

export interface SavedSpecialistRepository {
  findSavedEntriesByPatient(patientId: string): Promise<SavedSpecialistEntry[]>;
  upsertSavedEntry(patientId: string, doctorId: string): Promise<void>;
  deleteSavedEntry(patientId: string, doctorId: string): Promise<void>;
}

const mongooseSavedSpecialistRepo: SavedSpecialistRepository = {
  async findSavedEntriesByPatient(patientId) {
    if (!Types.ObjectId.isValid(patientId)) return [];
    const docs = await SavedSpecialist.find({ patientId: new Types.ObjectId(patientId) })
      .sort({ savedAt: -1 })
      .lean<Array<{ doctorId: Types.ObjectId; savedAt: Date }>>();

    return docs.map((d) => ({
      doctorId: d.doctorId.toString(),
      savedAt: d.savedAt instanceof Date ? d.savedAt : new Date(d.savedAt),
    }));
  },

  async upsertSavedEntry(patientId, doctorId) {
    if (!Types.ObjectId.isValid(patientId) || !Types.ObjectId.isValid(doctorId)) return;
    await SavedSpecialist.updateOne(
      {
        patientId: new Types.ObjectId(patientId),
        doctorId: new Types.ObjectId(doctorId),
      },
      {
        $setOnInsert: {
          patientId: new Types.ObjectId(patientId),
          doctorId: new Types.ObjectId(doctorId),
          savedAt: new Date(),
        },
      },
      { upsert: true },
    );
  },

  async deleteSavedEntry(patientId, doctorId) {
    if (!Types.ObjectId.isValid(patientId) || !Types.ObjectId.isValid(doctorId)) return;
    await SavedSpecialist.deleteOne({
      patientId: new Types.ObjectId(patientId),
      doctorId: new Types.ObjectId(doctorId),
    });
  },
};

export interface SavedSpecialistServiceDependencies {
  repo?: SavedSpecialistRepository;
  doctorServiceDeps?: DoctorServiceDependencies;
}

export function createSavedSpecialistService(deps: SavedSpecialistServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseSavedSpecialistRepo;
  const doctorService = createDoctorService(deps.doctorServiceDeps);

  return {
    async listSavedSpecialists(patientId: string): Promise<SavedSpecialistRecordDto[]> {
      const entries = await repo.findSavedEntriesByPatient(patientId);
      if (entries.length === 0) return [];

      const results: SavedSpecialistRecordDto[] = [];
      for (const entry of entries) {
        try {
          const doctor = await doctorService.getDoctorById(entry.doctorId);
          results.push({
            id: doctor.id,
            fullName: doctor.fullName,
            professionalTitle: doctor.professionalTitle,
            profileImage: doctor.profileImage,
            department: doctor.department,
            qualifications: doctor.qualifications,
            experience: doctor.experience,
            clinic: doctor.clinic,
            consultationFee: doctor.consultationFee,
            feeVariesBySlot: doctor.feeVariesBySlot,
            consultationModes: doctor.consultationModes,
            averageRating: doctor.averageRating,
            totalReviews: doctor.totalReviews,
            isVerified: doctor.isVerified,
            conditions: doctor.conditions,
            savedAt: entry.savedAt.toISOString(),
          });
        } catch {
          // Gracefully omit deleted, suspended, or ineligible doctor profiles
        }
      }

      return results;
    },

    async saveSpecialist(
      patientId: string,
      doctorId: string,
    ): Promise<{ doctorId: string; saved: true }> {
      // Ensure target doctor exists and is publicly eligible (404 otherwise)
      await doctorService.getDoctorById(doctorId);
      await repo.upsertSavedEntry(patientId, doctorId);
      return { doctorId, saved: true };
    },

    async removeSavedSpecialist(
      patientId: string,
      doctorId: string,
    ): Promise<{ doctorId: string; saved: false }> {
      if (!doctorId.trim()) {
        throw AppError.badRequest('A valid doctorId is required.', ERROR_CODES.VALIDATION_ERROR);
      }
      await repo.deleteSavedEntry(patientId, doctorId);
      return { doctorId, saved: false };
    },
  };
}
