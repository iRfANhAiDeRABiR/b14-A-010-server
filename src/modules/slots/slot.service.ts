import mongoose, { Types } from 'mongoose';

import {
  DOMAIN_CONVENTIONS,
  ERROR_CODES,
  type AccountStatus,
  type ConsultationMode,
  type DoctorApplicationStatus,
  type SlotStatus,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import {
  formatUtcToDhakaDate,
  parseDhakaDateBounds,
  parseDhakaMonthBounds,
  parseDhakaSlotInterval,
} from '../../utils/dhakaTime.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { DoctorProfile } from '../operator/operator.model.js';
import { ACCOUNT_STATUS, DOCTOR_APPLICATION_STATUS, USER_ROLE } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type {
  ConsultationSlotDto,
  DoctorAvailabilityMetaDto,
  DoctorMonthlyAvailabilityDto,
  PublicAppointmentSlotDto,
  PublicAppointmentSlotStatus,
  ScheduleSummaryDto,
} from './slot.interface.js';
import { ConsultationSlot } from './slot.model.js';
import type {
  DoctorAvailabilityQueryInput,
  DoctorMonthlyAvailabilityQueryInput,
  SlotListQueryInput,
  SlotMutationInput,
  SlotSummaryQueryInput,
} from './slot.validation.js';

export interface ResolvedOperatorContext {
  doctorId: string;
  doctorUserId: string;
  doctorName: string;
  clinicId: string | null;
  clinicName: string | null;
  clinicAddress: string | null;
  consultationModes: ConsultationMode[];
  applicationStatus: DoctorApplicationStatus;
  accountStatus: AccountStatus;
}

export interface StoredConsultationSlotRecord {
  _id: { toString(): string } | string;
  doctorId: { toString(): string } | string;
  doctorUserId: { toString(): string } | string;
  doctorName: string;
  clinicId?: string | null;
  clinicName?: string | null;
  clinicAddress?: string | null;
  startAt: Date | string;
  endAt: Date | string;
  consultationFee: number;
  consultationMode: ConsultationMode;
  status: SlotStatus;
  appointmentId?: { toString(): string } | string | null;
  holdExpiresAt?: Date | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface SlotRepository {
  resolveOperatorByUserId(userId: string): Promise<ResolvedOperatorContext | null>;
  isPublicDoctorEligible(doctorId: string): Promise<boolean>;
  findSlotsByDoctor(doctorId: string): Promise<StoredConsultationSlotRecord[]>;
  findSlotById(slotId: string): Promise<StoredConsultationSlotRecord | null>;
  findConflictingActiveSlot(params: {
    doctorId: string;
    startAt: Date;
    endAt: Date;
    excludeSlotId?: string;
  }): Promise<StoredConsultationSlotRecord | null>;
  createSlot(payload: {
    doctorId: string;
    doctorUserId: string;
    doctorName: string;
    clinicId: string | null;
    clinicName: string | null;
    clinicAddress: string | null;
    startAt: Date;
    endAt: Date;
    consultationFee: number;
    consultationMode: ConsultationMode;
  }): Promise<StoredConsultationSlotRecord>;
  updateSlot(
    slotId: string,
    payload: {
      startAt: Date;
      endAt: Date;
      consultationFee: number;
      consultationMode: ConsultationMode;
    },
  ): Promise<StoredConsultationSlotRecord | null>;
  deleteSlot(slotId: string): Promise<boolean>;
  runAtomicDoctorMutation?<T>(doctorId: string, fn: () => Promise<T>): Promise<T>;
}

/**
 * Per-doctor in-process mutex queue ensuring concurrent create/update/delete calls
 * for the same specialist never interleave overlap checks and writes.
 */
const doctorScheduleLocks = new Map<string, Promise<void>>();

export async function withDoctorScheduleLock<T>(
  doctorId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = doctorScheduleLocks.get(doctorId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.catch(() => undefined).then(() => current);
  doctorScheduleLocks.set(doctorId, chained);

  await previous.catch(() => undefined);
  try {
    return await operation();
  } finally {
    release();
    if (doctorScheduleLocks.get(doctorId) === chained) {
      doctorScheduleLocks.delete(doctorId);
    }
  }
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toIso(value?: Date | string | null): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toNullableIso(value?: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

const mongooseSlotRepo: SlotRepository = {
  async resolveOperatorByUserId(userId) {
    if (!Types.ObjectId.isValid(userId)) return null;
    const [user, profile] = await Promise.all([
      User.findById(userId).select('name role accountStatus').lean<{
        _id: Types.ObjectId;
        name: string;
        role: string;
        accountStatus: AccountStatus;
      } | null>(),
      DoctorProfile.findOne({ userId })
        .select('clinicId clinicName clinicAddress consultationModes applicationStatus')
        .lean<{
          _id: Types.ObjectId;
          clinicId?: string | null;
          clinicName?: string | null;
          clinicAddress?: string | null;
          consultationModes: ConsultationMode[];
          applicationStatus: DoctorApplicationStatus;
        } | null>(),
    ]);

    if (!user || !profile) return null;

    return {
      doctorId: profile._id.toString(),
      doctorUserId: user._id.toString(),
      doctorName: user.name,
      clinicId: profile.clinicId ?? null,
      clinicName: profile.clinicName ?? null,
      clinicAddress: profile.clinicAddress ?? null,
      consultationModes: profile.consultationModes ?? [],
      applicationStatus: profile.applicationStatus,
      accountStatus: user.accountStatus,
    };
  },

  async isPublicDoctorEligible(doctorId) {
    if (!Types.ObjectId.isValid(doctorId)) return false;
    const profile = await DoctorProfile.findOne({
      _id: doctorId,
      applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED,
    })
      .select('userId')
      .lean<{ userId: Types.ObjectId } | null>();
    if (!profile) return false;

    const user = await User.findOne({
      _id: profile.userId,
      role: USER_ROLE.OPERATOR,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
    })
      .select('_id')
      .lean<{ _id: Types.ObjectId } | null>();

    return Boolean(user);
  },

  async findSlotsByDoctor(doctorId) {
    if (!Types.ObjectId.isValid(doctorId)) return [];
    return ConsultationSlot.find({ doctorId: new Types.ObjectId(doctorId) })
      .sort({ startAt: 1, _id: 1 })
      .lean<StoredConsultationSlotRecord[]>();
  },

  async findSlotById(slotId) {
    if (!Types.ObjectId.isValid(slotId)) return null;
    return ConsultationSlot.findById(slotId).lean<StoredConsultationSlotRecord | null>();
  },

  async findConflictingActiveSlot({ doctorId, startAt, endAt, excludeSlotId }) {
    const filter: Record<string, unknown> = {
      doctorId: new Types.ObjectId(doctorId),
      status: { $ne: 'cancelled' },
      startAt: { $lt: endAt },
      endAt: { $gt: startAt },
    };

    if (excludeSlotId && Types.ObjectId.isValid(excludeSlotId)) {
      filter._id = { $ne: new Types.ObjectId(excludeSlotId) };
    }

    return ConsultationSlot.findOne(filter).lean<StoredConsultationSlotRecord | null>();
  },

  async createSlot(payload) {
    const created = await ConsultationSlot.create({
      doctorId: new Types.ObjectId(payload.doctorId),
      doctorUserId: new Types.ObjectId(payload.doctorUserId),
      doctorName: payload.doctorName,
      clinicId: payload.clinicId,
      clinicName: payload.clinicName,
      clinicAddress: payload.clinicAddress,
      startAt: payload.startAt,
      endAt: payload.endAt,
      consultationFee: payload.consultationFee,
      consultationMode: payload.consultationMode,
      status: 'available',
    });
    return created.toObject() as unknown as StoredConsultationSlotRecord;
  },

  async updateSlot(slotId, payload) {
    if (!Types.ObjectId.isValid(slotId)) return null;
    return ConsultationSlot.findOneAndUpdate(
      { _id: new Types.ObjectId(slotId), status: 'available' },
      {
        $set: {
          startAt: payload.startAt,
          endAt: payload.endAt,
          consultationFee: payload.consultationFee,
          consultationMode: payload.consultationMode,
        },
      },
      { new: true, runValidators: true },
    ).lean<StoredConsultationSlotRecord | null>();
  },

  async deleteSlot(slotId) {
    if (!Types.ObjectId.isValid(slotId)) return false;
    const deleted = await ConsultationSlot.findOneAndDelete({
      _id: new Types.ObjectId(slotId),
      status: 'available',
    });
    return Boolean(deleted);
  },

  async runAtomicDoctorMutation<T>(doctorId: string, fn: () => Promise<T>): Promise<T> {
    return withDoctorScheduleLock(doctorId, async () => {
      if (mongoose.connection.readyState !== 1) {
        return fn();
      }

      const session = await mongoose.startSession();
      try {
        let output!: T;
        await session.withTransaction(async () => {
          output = await fn();
        });
        return output;
      } catch (error) {
        // Standalone MongoDB without replica set throws code 20 (IllegalOperation) for transactions;
        // the per-doctor mutex + unique partial index still guarantees concurrency safety.
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          (error as { code?: number }).code === 20
        ) {
          return fn();
        }
        throw error;
      } finally {
        await session.endSession();
      }
    });
  },
};

function isEffectiveHoldActive(slot: StoredConsultationSlotRecord, now: Date): boolean {
  if (slot.status !== 'held') return false;
  if (!slot.holdExpiresAt) return true;
  return toDate(slot.holdExpiresAt).getTime() > now.getTime();
}

function serializeOperatorSlot(slot: StoredConsultationSlotRecord, now: Date): ConsultationSlotDto {
  const startAtDate = toDate(slot.startAt);
  const isEditable = slot.status === 'available' && startAtDate.getTime() > now.getTime();

  return {
    id: typeof slot._id === 'string' ? slot._id : slot._id.toString(),
    doctorId: typeof slot.doctorId === 'string' ? slot.doctorId : slot.doctorId.toString(),
    doctorName: slot.doctorName,
    clinicId: slot.clinicId ?? null,
    clinicName: slot.clinicName ?? null,
    startAt: startAtDate.toISOString(),
    endAt: toDate(slot.endAt).toISOString(),
    consultationFee: slot.consultationFee,
    consultationMode: slot.consultationMode,
    status: slot.status,
    canEdit: isEditable,
    canDelete: slot.status === 'available',
    appointmentId: slot.appointmentId ? slot.appointmentId.toString() : null,
    holdExpiresAt: toNullableIso(slot.holdExpiresAt),
    createdAt: toIso(slot.createdAt),
    updatedAt: toIso(slot.updatedAt ?? slot.createdAt),
  };
}

function resolvePublicSlotStatus(
  slot: StoredConsultationSlotRecord,
  now: Date,
): PublicAppointmentSlotStatus {
  const startAtDate = toDate(slot.startAt);
  if (startAtDate.getTime() <= now.getTime()) {
    return 'expired';
  }
  if (slot.status === 'booked') {
    return 'booked';
  }
  if (slot.status === 'held') {
    return isEffectiveHoldActive(slot, now) ? 'unavailable' : 'available';
  }
  if (slot.status === 'cancelled') {
    return 'unavailable';
  }
  return 'available';
}

function serializePublicSlot(
  slot: StoredConsultationSlotRecord,
  now: Date,
): PublicAppointmentSlotDto {
  return {
    id: typeof slot._id === 'string' ? slot._id : slot._id.toString(),
    doctorId: typeof slot.doctorId === 'string' ? slot.doctorId : slot.doctorId.toString(),
    clinicId: slot.clinicId ?? null,
    clinicName: slot.clinicName ?? null,
    clinicAddress: slot.clinicAddress ?? null,
    startAt: toDate(slot.startAt).toISOString(),
    endAt: toDate(slot.endAt).toISOString(),
    consultationMode: slot.consultationMode,
    consultationFee: slot.consultationFee,
    status: resolvePublicSlotStatus(slot, now),
  };
}

function assertSlotEditableOrDeletable(slot: StoredConsultationSlotRecord, now: Date): void {
  if (slot.status === 'booked') {
    throw AppError.conflict(
      'Booked consultation slots cannot be modified or deleted.',
      ERROR_CODES.SLOT_ALREADY_BOOKED,
    );
  }
  if (slot.status === 'held' && isEffectiveHoldActive(slot, now)) {
    throw AppError.conflict(
      'This slot is currently held by a patient completing checkout and cannot be modified.',
      ERROR_CODES.SLOT_ON_HOLD,
    );
  }
  if (slot.status !== 'available') {
    throw AppError.conflict(
      'This consultation slot is no longer editable.',
      ERROR_CODES.SLOT_NO_LONGER_EDITABLE,
    );
  }
}

export interface SlotServiceDependencies {
  repo?: SlotRepository;
  getNow?: () => Date;
}

export function createSlotService(deps: SlotServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseSlotRepo;
  const getNow = deps.getNow ?? (() => new Date());

  async function requireApprovedDoctorContext(userId: string): Promise<ResolvedOperatorContext> {
    const context = await repo.resolveOperatorByUserId(userId);
    if (!context) {
      throw new AppError(
        403,
        'Submit and obtain approval for your professional profile before managing slots.',
        ERROR_CODES.OPERATOR_NOT_APPROVED,
      );
    }

    if (context.accountStatus === ACCOUNT_STATUS.SUSPENDED) {
      throw new AppError(
        403,
        'Your account is suspended and cannot manage consultation schedules.',
        ERROR_CODES.ACCOUNT_SUSPENDED,
      );
    }

    if (context.applicationStatus !== DOCTOR_APPLICATION_STATUS.APPROVED) {
      throw new AppError(
        403,
        'Your specialist application must be approved before managing consultation slots.',
        ERROR_CODES.OPERATOR_NOT_APPROVED,
      );
    }

    return context;
  }

  function runSerialized<T>(doctorId: string, fn: () => Promise<T>): Promise<T> {
    if (repo.runAtomicDoctorMutation) {
      return repo.runAtomicDoctorMutation(doctorId, fn);
    }
    return withDoctorScheduleLock(doctorId, fn);
  }

  async function checkOverlapAndThrow(params: {
    doctorId: string;
    startAt: Date;
    endAt: Date;
    excludeSlotId?: string;
  }): Promise<void> {
    const conflict = await repo.findConflictingActiveSlot(params);
    if (!conflict) return;

    const existingStart = toDate(conflict.startAt).getTime();
    const existingEnd = toDate(conflict.endAt).getTime();
    const isExactDuplicate =
      existingStart === params.startAt.getTime() && existingEnd === params.endAt.getTime();

    if (isExactDuplicate) {
      throw AppError.conflict(
        'An identical consultation slot already exists for this date and time.',
        ERROR_CODES.SLOT_ALREADY_EXISTS,
      );
    }

    throw AppError.conflict(
      'This time range overlaps with an existing consultation slot in your schedule.',
      ERROR_CODES.SLOT_OVERLAP,
    );
  }

  return {
    // ── Operator Schedule Management (/api/slots*) ──

    async listOperatorSlots(
      userId: string,
      query: SlotListQueryInput,
    ): Promise<{ data: ConsultationSlotDto[]; meta: PaginationMeta }> {
      const doctor = await requireApprovedDoctorContext(userId);
      const now = getNow();
      const allSlots = await repo.findSlotsByDoctor(doctor.doctorId);

      let rangeStart: Date | null = null;
      let rangeEnd: Date | null = null;

      if (query.date) {
        const bounds = parseDhakaDateBounds(query.date);
        rangeStart = bounds.startUtc;
        rangeEnd = bounds.endUtc;
      } else {
        if (query.dateFrom) {
          rangeStart = parseDhakaDateBounds(query.dateFrom).startUtc;
        }
        if (query.dateTo) {
          rangeEnd = parseDhakaDateBounds(query.dateTo).endUtc;
        }
      }

      const filtered = allSlots.filter((slot) => {
        const startAt = toDate(slot.startAt);
        if (rangeStart && startAt.getTime() < rangeStart.getTime()) return false;
        if (rangeEnd && startAt.getTime() > rangeEnd.getTime()) return false;
        if (query.consultationMode && slot.consultationMode !== query.consultationMode) {
          return false;
        }
        if (query.status && slot.status !== query.status) return false;
        return true;
      });

      filtered.sort((a, b) => {
        const aTime = toDate(a.startAt).getTime();
        const bTime = toDate(b.startAt).getTime();
        const aId = String(a._id);
        const bId = String(b._id);
        switch (query.sort) {
          case 'latest':
            return bTime - aTime || aId.localeCompare(bId);
          case 'fee_asc':
            return a.consultationFee - b.consultationFee || aTime - bTime || aId.localeCompare(bId);
          case 'fee_desc':
            return b.consultationFee - a.consultationFee || aTime - bTime || aId.localeCompare(bId);
          case 'earliest':
          default:
            return aTime - bTime || aId.localeCompare(bId);
        }
      });

      const total = filtered.length;
      const startIdx = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(startIdx, startIdx + query.limit);

      return {
        data: pageItems.map((slot) => serializeOperatorSlot(slot, now)),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
      };
    },

    async getScheduleSummary(
      userId: string,
      query: SlotSummaryQueryInput,
    ): Promise<ScheduleSummaryDto> {
      const doctor = await requireApprovedDoctorContext(userId);
      const now = getNow();
      const todayDhaka = formatUtcToDhakaDate(now);
      const allSlots = await repo.findSlotsByDoctor(doctor.doctorId);

      const rangeStart = query.dateFrom ? parseDhakaDateBounds(query.dateFrom).startUtc : null;
      const rangeEnd = query.dateTo ? parseDhakaDateBounds(query.dateTo).endUtc : null;

      let todaySlots = 0;
      let availableSlots = 0;
      let bookedSlots = 0;
      let heldSlots = 0;
      let upcomingConsultations = 0;

      for (const slot of allSlots) {
        if (slot.status === 'cancelled') continue;
        const startAt = toDate(slot.startAt);
        const slotDhakaDate = formatUtcToDhakaDate(startAt);

        if (slotDhakaDate === todayDhaka) {
          todaySlots += 1;
        }

        if (rangeStart && startAt.getTime() < rangeStart.getTime()) continue;
        if (rangeEnd && startAt.getTime() > rangeEnd.getTime()) continue;

        if (slot.status === 'available' && startAt.getTime() > now.getTime()) {
          availableSlots += 1;
        } else if (slot.status === 'booked') {
          bookedSlots += 1;
          if (startAt.getTime() >= now.getTime()) {
            upcomingConsultations += 1;
          }
        } else if (slot.status === 'held' && isEffectiveHoldActive(slot, now)) {
          heldSlots += 1;
        }
      }

      return {
        todaySlots,
        availableSlots,
        bookedSlots,
        upcomingConsultations,
        heldSlots,
      };
    },

    async getOperatorSlotById(userId: string, slotId: string): Promise<ConsultationSlotDto> {
      const doctor = await requireApprovedDoctorContext(userId);
      const slot = await repo.findSlotById(slotId);
      if (!slot) {
        throw AppError.notFound('Consultation slot not found.', ERROR_CODES.NOT_FOUND);
      }
      if (String(slot.doctorId) !== doctor.doctorId) {
        throw AppError.forbidden('You do not have permission to view another specialist slot.');
      }
      return serializeOperatorSlot(slot, getNow());
    },

    async createSlot(userId: string, input: SlotMutationInput): Promise<ConsultationSlotDto> {
      const doctor = await requireApprovedDoctorContext(userId);
      const now = getNow();

      if (
        doctor.consultationModes.length > 0 &&
        !doctor.consultationModes.includes(input.consultationMode)
      ) {
        throw AppError.badRequest(
          `Your approved profile does not support "${input.consultationMode}" consultations.`,
          ERROR_CODES.VALIDATION_ERROR,
        );
      }

      const { startAt, endAt } = parseDhakaSlotInterval({
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
      });

      if (startAt.getTime() <= now.getTime()) {
        throw AppError.badRequest(
          'Consultation slots must be scheduled in the future (Asia/Dhaka time).',
          ERROR_CODES.VALIDATION_ERROR,
        );
      }

      const created = await runSerialized(doctor.doctorId, async () => {
        await checkOverlapAndThrow({
          doctorId: doctor.doctorId,
          startAt,
          endAt,
        });

        try {
          return await repo.createSlot({
            doctorId: doctor.doctorId,
            doctorUserId: doctor.doctorUserId,
            doctorName: doctor.doctorName,
            clinicId: doctor.clinicId,
            clinicName: doctor.clinicName,
            clinicAddress: doctor.clinicAddress,
            startAt,
            endAt,
            consultationFee: input.consultationFee,
            consultationMode: input.consultationMode,
          });
        } catch (error) {
          if (isMongoDuplicateKeyError(error)) {
            throw AppError.conflict(
              'An identical consultation slot already exists for this date and time.',
              ERROR_CODES.SLOT_ALREADY_EXISTS,
            );
          }
          throw error;
        }
      });

      return serializeOperatorSlot(created, now);
    },

    async updateSlot(
      userId: string,
      slotId: string,
      input: SlotMutationInput,
    ): Promise<ConsultationSlotDto> {
      const doctor = await requireApprovedDoctorContext(userId);
      const now = getNow();

      if (
        doctor.consultationModes.length > 0 &&
        !doctor.consultationModes.includes(input.consultationMode)
      ) {
        throw AppError.badRequest(
          `Your approved profile does not support "${input.consultationMode}" consultations.`,
          ERROR_CODES.VALIDATION_ERROR,
        );
      }

      const { startAt, endAt } = parseDhakaSlotInterval({
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
      });

      if (startAt.getTime() <= now.getTime()) {
        throw AppError.badRequest(
          'Updated consultation slot must be scheduled in the future (Asia/Dhaka time).',
          ERROR_CODES.VALIDATION_ERROR,
        );
      }

      const updated = await runSerialized(doctor.doctorId, async () => {
        const existing = await repo.findSlotById(slotId);
        if (!existing) {
          throw AppError.notFound('Consultation slot not found.', ERROR_CODES.NOT_FOUND);
        }
        if (String(existing.doctorId) !== doctor.doctorId) {
          throw AppError.forbidden('You do not have permission to edit another specialist slot.');
        }

        assertSlotEditableOrDeletable(existing, now);

        await checkOverlapAndThrow({
          doctorId: doctor.doctorId,
          startAt,
          endAt,
          excludeSlotId: String(existing._id),
        });

        try {
          const saved = await repo.updateSlot(String(existing._id), {
            startAt,
            endAt,
            consultationFee: input.consultationFee,
            consultationMode: input.consultationMode,
          });
          if (!saved) {
            throw AppError.conflict(
              'Slot status changed before update could complete.',
              ERROR_CODES.SCHEDULE_CHANGED,
            );
          }
          return saved;
        } catch (error) {
          if (isMongoDuplicateKeyError(error)) {
            throw AppError.conflict(
              'An identical consultation slot already exists for this date and time.',
              ERROR_CODES.SLOT_ALREADY_EXISTS,
            );
          }
          throw error;
        }
      });

      return serializeOperatorSlot(updated, now);
    },

    async deleteSlot(userId: string, slotId: string): Promise<void> {
      const doctor = await requireApprovedDoctorContext(userId);
      const now = getNow();

      await runSerialized(doctor.doctorId, async () => {
        const existing = await repo.findSlotById(slotId);
        if (!existing) {
          throw AppError.notFound('Consultation slot not found.', ERROR_CODES.NOT_FOUND);
        }
        if (String(existing.doctorId) !== doctor.doctorId) {
          throw AppError.forbidden('You do not have permission to delete another specialist slot.');
        }

        assertSlotEditableOrDeletable(existing, now);

        const deleted = await repo.deleteSlot(String(existing._id));
        if (!deleted) {
          throw AppError.conflict(
            'Slot status changed before deletion could complete.',
            ERROR_CODES.SCHEDULE_CHANGED,
          );
        }
      });
    },

    // ── Public Doctor Availability (/api/doctors/:doctorId/availability*) ──

    async getPublicDoctorAvailability(
      doctorId: string,
      query: DoctorAvailabilityQueryInput,
    ): Promise<{ data: PublicAppointmentSlotDto[]; meta: DoctorAvailabilityMetaDto }> {
      const eligible = await repo.isPublicDoctorEligible(doctorId);
      if (!eligible) {
        throw AppError.notFound('Medical specialist not found.', ERROR_CODES.NOT_FOUND);
      }

      const { startUtc, endUtc } = parseDhakaDateBounds(query.date);
      const now = getNow();
      const allSlots = await repo.findSlotsByDoctor(doctorId);

      const nonCancelled = allSlots
        .filter((s) => s.status !== 'cancelled')
        .filter((s) => !query.mode || s.consultationMode === query.mode);

      const daySlots = nonCancelled
        .filter((s) => {
          const t = toDate(s.startAt).getTime();
          return t >= startUtc.getTime() && t <= endUtc.getTime();
        })
        .sort((a, b) => toDate(a.startAt).getTime() - toDate(b.startAt).getTime())
        .map((s) => serializePublicSlot(s, now));

      let nextAvailableDate: string | null = null;
      const futureAvailable = nonCancelled
        .filter((s) => {
          const startAt = toDate(s.startAt);
          return (
            startAt.getTime() > endUtc.getTime() && resolvePublicSlotStatus(s, now) === 'available'
          );
        })
        .sort((a, b) => toDate(a.startAt).getTime() - toDate(b.startAt).getTime());

      if (futureAvailable.length > 0) {
        nextAvailableDate = formatUtcToDhakaDate(toDate(futureAvailable[0]!.startAt));
      }

      return {
        data: daySlots,
        meta: {
          date: query.date,
          timezone: DOMAIN_CONVENTIONS.TIMEZONE,
          nextAvailableDate,
        },
      };
    },

    async getPublicDoctorSlotById(
      doctorId: string,
      slotId: string,
    ): Promise<PublicAppointmentSlotDto> {
      const eligible = await repo.isPublicDoctorEligible(doctorId);
      if (!eligible) {
        throw AppError.notFound('Medical specialist not found.', ERROR_CODES.NOT_FOUND);
      }

      const slot = await repo.findSlotById(slotId);
      if (!slot || String(slot.doctorId) !== doctorId || slot.status === 'cancelled') {
        throw AppError.notFound('Consultation slot not found.', ERROR_CODES.NOT_FOUND);
      }

      return serializePublicSlot(slot, getNow());
    },

    async getMonthlyAvailabilitySummary(
      doctorId: string,
      query: DoctorMonthlyAvailabilityQueryInput,
    ): Promise<DoctorMonthlyAvailabilityDto> {
      const eligible = await repo.isPublicDoctorEligible(doctorId);
      if (!eligible) {
        throw AppError.notFound('Medical specialist not found.', ERROR_CODES.NOT_FOUND);
      }

      const { startUtc, endUtc, month } = parseDhakaMonthBounds(query.month);
      const now = getNow();
      const allSlots = await repo.findSlotsByDoctor(doctorId);

      const dateStatusMap = new Map<string, { hasAvailable: boolean; hasAny: boolean }>();

      for (const slot of allSlots) {
        if (slot.status === 'cancelled') continue;
        if (query.mode && slot.consultationMode !== query.mode) continue;

        const startAt = toDate(slot.startAt);
        if (startAt.getTime() < startUtc.getTime() || startAt.getTime() > endUtc.getTime()) {
          continue;
        }

        const dateKey = formatUtcToDhakaDate(startAt);
        const current = dateStatusMap.get(dateKey) ?? { hasAvailable: false, hasAny: false };
        current.hasAny = true;
        if (resolvePublicSlotStatus(slot, now) === 'available') {
          current.hasAvailable = true;
        }
        dateStatusMap.set(dateKey, current);
      }

      const availableDates: string[] = [];
      const unavailableDates: string[] = [];

      for (const [dateKey, flags] of [...dateStatusMap.entries()].sort(([a], [b]) =>
        a.localeCompare(b),
      )) {
        if (flags.hasAvailable) {
          availableDates.push(dateKey);
        } else if (flags.hasAny) {
          unavailableDates.push(dateKey);
        }
      }

      return {
        month,
        availableDates,
        unavailableDates,
      };
    },
  };
}

export const slotService = createSlotService();
