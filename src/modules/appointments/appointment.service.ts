import crypto from 'node:crypto';
import { Types } from 'mongoose';

import {
  DOMAIN_CONVENTIONS,
  ERROR_CODES,
  type AppointmentStatus,
  type AttendanceStatus,
  type ConsultationMode,
  type ConsultationProgress,
  type PaymentStatus,
  type SlotStatus,
  type UserRole,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import { parseDhakaDateBounds } from '../../utils/dhakaTime.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { DoctorProfile } from '../operator/operator.model.js';
import { ConsultationSlot } from '../slots/slot.model.js';
import { withDoctorScheduleLock } from '../slots/slot.service.js';
import { ACCOUNT_STATUS, DOCTOR_APPLICATION_STATUS, USER_ROLE } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type {
  AdminAppointmentDetailsDto,
  AdminAppointmentDto,
  AdminAppointmentSummaryDto,
  AdminAppointmentTimelineItemDto,
  AppointmentGroupCountsDto,
  AppointmentMeetingAccessDto,
  AppointmentRecordDto,
  EmbeddedClinicalNotes,
} from './appointment.interface.js';
import { Appointment } from './appointment.model.js';
import type {
  AdminAppointmentsQueryInput,
  CreateAppointmentInput,
  PatientAppointmentsQueryInput,
} from './appointment.validation.js';

export const RESERVATION_HOLD_MS = 10 * 60 * 1000; // 10 minutes
const MEETING_JOIN_EARLY_WINDOW_MS = 15 * 60 * 1000; // 15 minutes before start
const MEETING_JOIN_LATE_GRACE_MS = 30 * 60 * 1000; // 30 minutes after end

export interface StoredAppointmentRecord {
  _id: { toString(): string } | string;
  appointmentReference: string;
  idempotencyKey?: string | null;
  slotId: { toString(): string } | string;
  patientId: { toString(): string } | string;
  patientName: string;
  patientEmail: string;
  patientPhone?: string | null;
  patientProfileImage?: string | null;
  doctorId: { toString(): string } | string;
  doctorUserId: { toString(): string } | string;
  doctorName: string;
  departmentId: string;
  departmentName: string;
  departmentSlug?: string | null;
  doctorProfileImage?: string | null;
  doctorQualifications: string[];
  doctorRegistrationNumber?: string | null;
  doctorIsVerified: boolean;
  clinicId?: string | null;
  clinicName?: string | null;
  clinicCity?: string | null;
  clinicAddress?: string | null;
  consultationMode: ConsultationMode;
  consultationFee: number;
  currency: string;
  startAt: Date | string;
  endAt: Date | string;
  symptoms: string;
  medicalHistory?: string | null;
  appointmentStatus: AppointmentStatus;
  paymentStatus: PaymentStatus;
  consultationProgress: ConsultationProgress;
  attendance: AttendanceStatus;
  reservationExpiresAt?: Date | string | null;
  paymentId?: { toString(): string } | string | null;
  paymentReference?: string | null;
  transactionId?: string | null;
  paymentProcessing: boolean;
  paidAt?: Date | string | null;
  confirmedAt?: Date | string | null;
  startedAt?: Date | string | null;
  completedAt?: Date | string | null;
  cancelledAt?: Date | string | null;
  prescriptionIssuedAt?: Date | string | null;
  hasPrescription: boolean;
  hasConsultationNotes: boolean;
  hasReview: boolean;
  meetingUrl?: string | null;
  clinicalNotes?: EmbeddedClinicalNotes | null;
  version: number;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface BookingSlotCandidate {
  id: string;
  doctorId: string;
  doctorUserId: string;
  doctorName: string;
  departmentId: string;
  departmentName: string;
  departmentSlug: string | null;
  doctorProfileImage: string | null;
  doctorQualifications: string[];
  doctorRegistrationNumber: string | null;
  doctorIsVerified: boolean;
  doctorIsEligible: boolean;
  clinicId: string | null;
  clinicName: string | null;
  clinicCity: string | null;
  clinicAddress: string | null;
  consultationMode: ConsultationMode;
  consultationFee: number;
  startAt: Date;
  endAt: Date;
  status: SlotStatus;
  appointmentId: string | null;
  holdExpiresAt: Date | null;
}

export interface PatientSnapshot {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  profileImage: string | null;
}

export interface AppointmentRepository {
  findPatientById(patientId: string): Promise<PatientSnapshot | null>;
  findBookingSlotCandidate(slotId: string): Promise<BookingSlotCandidate | null>;
  findByPatientAndIdempotencyKey(
    patientId: string,
    idempotencyKey: string,
  ): Promise<StoredAppointmentRecord | null>;
  findOverlappingActiveAppointment(params: {
    doctorId: string;
    startAt: Date;
    endAt: Date;
    now: Date;
  }): Promise<StoredAppointmentRecord | null>;
  expireStaleReservationsForSlot(slotId: string, now: Date): Promise<void>;
  atomicallyHoldSlotAndCreateAppointment(params: {
    slotId: string;
    holdExpiresAt: Date;
    now: Date;
    appointment: Omit<StoredAppointmentRecord, '_id' | 'createdAt' | 'updatedAt'>;
  }): Promise<StoredAppointmentRecord | null>;
  findAppointmentsByPatient(patientId: string): Promise<StoredAppointmentRecord[]>;
  findAllAppointments(): Promise<StoredAppointmentRecord[]>;
  findAppointmentById(appointmentId: string): Promise<StoredAppointmentRecord | null>;
  cancelPendingAppointmentAndReleaseSlot(params: {
    appointmentId: string;
    slotId: string;
    cancelledAt: Date;
  }): Promise<StoredAppointmentRecord | null>;
  expireAppointmentIfStale(
    appointmentId: string,
    now: Date,
  ): Promise<StoredAppointmentRecord | null>;
}

function toDate(val: Date | string): Date {
  return val instanceof Date ? val : new Date(val);
}

function toIso(val?: Date | string | null): string {
  if (!val) return new Date().toISOString();
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function toNullableIso(val?: Date | string | null): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export function generateAppointmentReference(): string {
  const num = crypto.randomInt(100000, 999999);
  return `CS-APT-${num}`;
}

function isAppointmentReservationExpired(apt: StoredAppointmentRecord, now: Date): boolean {
  return (
    apt.appointmentStatus === 'Pending' &&
    apt.paymentStatus === 'Unpaid' &&
    !apt.paymentProcessing &&
    Boolean(apt.reservationExpiresAt) &&
    toDate(apt.reservationExpiresAt!).getTime() <= now.getTime()
  );
}

const mongooseAppointmentRepo: AppointmentRepository = {
  async findPatientById(patientId) {
    if (!Types.ObjectId.isValid(patientId)) return null;
    const user = await User.findById(patientId).select('name email phone profileImage').lean<{
      _id: Types.ObjectId;
      name: string;
      email: string;
      phone?: string | null;
      profileImage?: string | null;
    } | null>();
    if (!user) return null;
    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone ?? null,
      profileImage: user.profileImage ?? null,
    };
  },

  async findBookingSlotCandidate(slotId) {
    if (!Types.ObjectId.isValid(slotId)) return null;
    const slot = await ConsultationSlot.findById(slotId).lean();
    if (!slot) return null;

    const [profile, docUser] = await Promise.all([
      DoctorProfile.findById(slot.doctorId).lean(),
      User.findById(slot.doctorUserId).select('name profileImage role accountStatus').lean(),
    ]);

    if (!profile || !docUser) return null;

    const doctorIsEligible =
      profile.applicationStatus === DOCTOR_APPLICATION_STATUS.APPROVED &&
      docUser.role === USER_ROLE.OPERATOR &&
      docUser.accountStatus === ACCOUNT_STATUS.ACTIVE;

    return {
      id: slot._id.toString(),
      doctorId: profile._id.toString(),
      doctorUserId: docUser._id.toString(),
      doctorName: docUser.name,
      departmentId: profile.departmentId,
      departmentName: profile.departmentName ?? profile.departmentId,
      departmentSlug: profile.departmentName
        ? profile.departmentName.toLowerCase().replace(/[^a-z0-9]+/g, '-')
        : null,
      doctorProfileImage: docUser.profileImage ?? null,
      doctorQualifications: (profile.qualifications ?? []).map((q) => q.degree),
      doctorRegistrationNumber: profile.registrationNumber ?? null,
      doctorIsVerified: Boolean(profile.isVerified),
      doctorIsEligible,
      clinicId: slot.clinicId ?? profile.clinicId ?? null,
      clinicName: slot.clinicName ?? profile.clinicName ?? null,
      clinicCity: profile.city ?? null,
      clinicAddress: slot.clinicAddress ?? profile.clinicAddress ?? null,
      consultationMode: slot.consultationMode,
      consultationFee: slot.consultationFee,
      startAt: toDate(slot.startAt),
      endAt: toDate(slot.endAt),
      status: slot.status,
      appointmentId: slot.appointmentId ? slot.appointmentId.toString() : null,
      holdExpiresAt: slot.holdExpiresAt ? toDate(slot.holdExpiresAt) : null,
    };
  },

  async findByPatientAndIdempotencyKey(patientId, idempotencyKey) {
    if (!Types.ObjectId.isValid(patientId)) return null;
    return Appointment.findOne({
      patientId: new Types.ObjectId(patientId),
      idempotencyKey,
    }).lean<StoredAppointmentRecord | null>();
  },

  async findOverlappingActiveAppointment({ doctorId, startAt, endAt, now }) {
    if (!Types.ObjectId.isValid(doctorId)) return null;
    return Appointment.findOne({
      doctorId: new Types.ObjectId(doctorId),
      startAt: { $lt: endAt },
      endAt: { $gt: startAt },
      $or: [
        { appointmentStatus: 'Confirmed' },
        {
          appointmentStatus: 'Pending',
          $or: [{ paymentProcessing: true }, { reservationExpiresAt: { $gt: now } }],
        },
      ],
    }).lean<StoredAppointmentRecord | null>();
  },

  async expireStaleReservationsForSlot(slotId, now) {
    if (!Types.ObjectId.isValid(slotId)) return;
    const stale = await Appointment.find({
      slotId: new Types.ObjectId(slotId),
      appointmentStatus: 'Pending',
      paymentStatus: 'Unpaid',
      paymentProcessing: false,
      reservationExpiresAt: { $lte: now },
    }).lean<StoredAppointmentRecord[]>();

    for (const apt of stale) {
      const aptObjectId = new Types.ObjectId(apt._id.toString());
      await Appointment.updateOne(
        { _id: aptObjectId, appointmentStatus: 'Pending', paymentStatus: 'Unpaid' },
        { $set: { appointmentStatus: 'Cancelled', cancelledAt: now }, $inc: { version: 1 } },
      );
      // Compare-and-set release: ONLY release if slot still points to this exact expired appointment
      await ConsultationSlot.updateOne(
        { _id: new Types.ObjectId(slotId), status: 'held', appointmentId: aptObjectId },
        { $set: { status: 'available', appointmentId: null, holdExpiresAt: null } },
      );
    }
  },

  async atomicallyHoldSlotAndCreateAppointment({ slotId, holdExpiresAt, now, appointment }) {
    const newAppointmentObjectId = new Types.ObjectId();

    const reservedSlot = await ConsultationSlot.findOneAndUpdate(
      {
        _id: new Types.ObjectId(slotId),
        $or: [{ status: 'available' }, { status: 'held', holdExpiresAt: { $lte: now } }],
      },
      {
        $set: {
          status: 'held',
          holdExpiresAt,
          appointmentId: newAppointmentObjectId,
        },
      },
      { new: true },
    );

    if (!reservedSlot) {
      return null;
    }

    try {
      const created = await Appointment.create({
        ...appointment,
        _id: newAppointmentObjectId,
        slotId: new Types.ObjectId(slotId),
        patientId: new Types.ObjectId(appointment.patientId.toString()),
        doctorId: new Types.ObjectId(appointment.doctorId.toString()),
        doctorUserId: new Types.ObjectId(appointment.doctorUserId.toString()),
        paymentId:
          appointment.paymentId && Types.ObjectId.isValid(appointment.paymentId.toString())
            ? new Types.ObjectId(appointment.paymentId.toString())
            : null,
      });
      return created.toObject() as unknown as StoredAppointmentRecord;
    } catch (error) {
      // Roll back slot hold safely if appointment creation failed (e.g., duplicate key)
      await ConsultationSlot.updateOne(
        { _id: new Types.ObjectId(slotId), appointmentId: newAppointmentObjectId },
        { $set: { status: 'available', appointmentId: null, holdExpiresAt: null } },
      );
      throw error;
    }
  },

  async findAppointmentsByPatient(patientId) {
    if (!Types.ObjectId.isValid(patientId)) return [];
    return Appointment.find({ patientId: new Types.ObjectId(patientId) })
      .sort({ startAt: -1 })
      .lean<StoredAppointmentRecord[]>();
  },

  async findAllAppointments() {
    return Appointment.find({}).sort({ createdAt: -1 }).lean<StoredAppointmentRecord[]>();
  },

  async findAppointmentById(appointmentId) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    return Appointment.findById(appointmentId).lean<StoredAppointmentRecord | null>();
  },

  async cancelPendingAppointmentAndReleaseSlot({ appointmentId, slotId, cancelledAt }) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    const updated = await Appointment.findOneAndUpdate(
      {
        _id: new Types.ObjectId(appointmentId),
        appointmentStatus: 'Pending',
        paymentStatus: 'Unpaid',
        paymentProcessing: false,
        consultationProgress: 'Pending',
      },
      {
        $set: { appointmentStatus: 'Cancelled', cancelledAt },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean<StoredAppointmentRecord | null>();

    if (!updated) return null;

    if (Types.ObjectId.isValid(slotId)) {
      await ConsultationSlot.updateOne(
        {
          _id: new Types.ObjectId(slotId),
          appointmentId: new Types.ObjectId(appointmentId),
        },
        { $set: { status: 'available', appointmentId: null, holdExpiresAt: null } },
      );
    }

    return updated;
  },

  async expireAppointmentIfStale(appointmentId, now) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    const updated = await Appointment.findOneAndUpdate(
      {
        _id: new Types.ObjectId(appointmentId),
        appointmentStatus: 'Pending',
        paymentStatus: 'Unpaid',
        paymentProcessing: false,
        reservationExpiresAt: { $lte: now },
      },
      {
        $set: { appointmentStatus: 'Cancelled', cancelledAt: now },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean<StoredAppointmentRecord | null>();

    if (updated) {
      await ConsultationSlot.updateOne(
        {
          _id: new Types.ObjectId(updated.slotId.toString()),
          status: 'held',
          appointmentId: new Types.ObjectId(appointmentId),
        },
        { $set: { status: 'available', appointmentId: null, holdExpiresAt: null } },
      );
    }

    return updated;
  },
};

function canJoinMeeting(apt: StoredAppointmentRecord, now: Date): boolean {
  if (
    apt.consultationMode !== 'Online' ||
    apt.appointmentStatus !== 'Confirmed' ||
    apt.paymentStatus !== 'Paid'
  ) {
    return false;
  }
  if (apt.consultationProgress === 'In-Progress') return true;
  if (apt.consultationProgress === 'Completed') return false;

  const startMs = toDate(apt.startAt).getTime();
  const endMs = toDate(apt.endAt).getTime();
  return (
    now.getTime() >= startMs - MEETING_JOIN_EARLY_WINDOW_MS &&
    now.getTime() <= endMs + MEETING_JOIN_LATE_GRACE_MS
  );
}

export function serializeAppointmentRecord(
  apt: StoredAppointmentRecord,
  now: Date,
): AppointmentRecordDto {
  const id = typeof apt._id === 'string' ? apt._id : apt._id.toString();
  const canCancel =
    apt.appointmentStatus === 'Pending' &&
    apt.paymentStatus === 'Unpaid' &&
    !apt.paymentProcessing &&
    apt.consultationProgress === 'Pending';

  const canReview = apt.appointmentStatus === 'Completed' && !apt.hasReview;

  return {
    id,
    appointmentReference: apt.appointmentReference,
    slotId: typeof apt.slotId === 'string' ? apt.slotId : apt.slotId.toString(),
    doctor: {
      id: typeof apt.doctorId === 'string' ? apt.doctorId : apt.doctorId.toString(),
      name: apt.doctorName,
      departmentName: apt.departmentName,
      ...(apt.departmentSlug ? { departmentSlug: apt.departmentSlug } : {}),
      profileImage: apt.doctorProfileImage ?? null,
      qualifications: apt.doctorQualifications ?? [],
      registrationNumber: apt.doctorRegistrationNumber ?? null,
      isVerified: Boolean(apt.doctorIsVerified),
      clinicId: apt.clinicId ?? null,
      clinicName: apt.clinicName ?? null,
      clinicCity: apt.clinicCity ?? null,
      clinicAddress: apt.clinicAddress ?? null,
    },
    patient: {
      id: typeof apt.patientId === 'string' ? apt.patientId : apt.patientId.toString(),
      name: apt.patientName,
      email: apt.patientEmail,
      phone: apt.patientPhone ?? null,
    },
    appointmentStatus: apt.appointmentStatus,
    paymentStatus: apt.paymentStatus,
    consultationProgress: apt.consultationProgress,
    attendance: apt.attendance ?? 'Not Marked',
    consultationMode: apt.consultationMode,
    consultationFee: apt.consultationFee,
    currency: apt.currency || DOMAIN_CONVENTIONS.CURRENCY,
    startAt: toIso(apt.startAt),
    endAt: toIso(apt.endAt),
    clinicId: apt.clinicId ?? null,
    clinicName: apt.clinicName ?? null,
    clinicAddress: apt.clinicAddress ?? null,
    clinicCity: apt.clinicCity ?? null,
    symptoms: apt.symptoms,
    medicalHistory: apt.medicalHistory ?? '',
    reservationExpiresAt: toNullableIso(apt.reservationExpiresAt),
    serverTime: now.toISOString(),
    paymentId: apt.paymentId ? apt.paymentId.toString() : null,
    paymentReference: apt.paymentReference ?? null,
    transactionId: apt.transactionId ?? null,
    paymentProcessing: Boolean(apt.paymentProcessing),
    paidAt: toNullableIso(apt.paidAt),
    confirmedAt: toNullableIso(apt.confirmedAt),
    startedAt: toNullableIso(apt.startedAt),
    completedAt: toNullableIso(apt.completedAt),
    cancelledAt: toNullableIso(apt.cancelledAt),
    prescriptionIssuedAt: toNullableIso(apt.prescriptionIssuedAt),
    hasPrescription: Boolean(apt.hasPrescription),
    hasConsultationNotes: Boolean(apt.hasConsultationNotes),
    hasReview: Boolean(apt.hasReview),
    canCancel,
    canJoin: canJoinMeeting(apt, now),
    canReview,
    version: apt.version ?? 1,
    createdAt: toIso(apt.createdAt),
    updatedAt: toIso(apt.updatedAt ?? apt.createdAt),
  };
}

/**
 * Strictly omits clinical privacy fields (symptoms, medicalHistory, notes, meetingUrl)
 * from Administrator operational monitoring endpoints.
 */
function serializeAdminAppointment(apt: StoredAppointmentRecord): AdminAppointmentDto {
  const doctorId = typeof apt.doctorId === 'string' ? apt.doctorId : apt.doctorId.toString();
  const patientId = typeof apt.patientId === 'string' ? apt.patientId : apt.patientId.toString();
  const departmentSlug =
    apt.departmentSlug ??
    (apt.departmentName ? apt.departmentName.toLowerCase().replace(/[^a-z0-9]+/g, '-') : null);

  return {
    id: typeof apt._id === 'string' ? apt._id : apt._id.toString(),
    bookingReference: apt.appointmentReference,
    appointmentReference: apt.appointmentReference,
    patient: {
      id: patientId,
      name: apt.patientName,
      email: apt.patientEmail ?? null,
      profileImage: apt.patientProfileImage ?? null,
    },
    doctor: {
      id: doctorId,
      name: apt.doctorName,
      profileImage: apt.doctorProfileImage ?? null,
      professionalTitle: apt.doctorQualifications?.[0] ?? null,
      specialty: apt.departmentName,
      registrationNumber: apt.doctorRegistrationNumber ?? null,
      clinicName: apt.clinicName ?? null,
      isVerified: Boolean(apt.doctorIsVerified),
    },
    department: {
      id: apt.departmentId,
      name: apt.departmentName,
      slug: departmentSlug,
    },
    patientName: apt.patientName,
    patientEmail: apt.patientEmail,
    doctorId,
    doctorName: apt.doctorName,
    departmentName: apt.departmentName,
    clinicName: apt.clinicName ?? null,
    consultationMode: apt.consultationMode,
    fee: apt.consultationFee,
    consultationFee: apt.consultationFee,
    currency: apt.currency || DOMAIN_CONVENTIONS.CURRENCY,
    startAt: toIso(apt.startAt),
    endAt: toIso(apt.endAt),
    appointmentStatus: apt.appointmentStatus,
    paymentStatus: apt.paymentStatus,
    consultationProgress: apt.consultationProgress,
    attendance: apt.attendance ?? 'Not Marked',
    transactionId: apt.transactionId ?? null,
    createdAt: toIso(apt.createdAt),
  };
}

function serializeAdminAppointmentDetails(
  apt: StoredAppointmentRecord,
): AdminAppointmentDetailsDto {
  const timeline: AdminAppointmentTimelineItemDto[] = [
    { type: 'created', label: 'Booking created', timestamp: toIso(apt.createdAt) },
  ];
  if (apt.paidAt) {
    timeline.push({ type: 'paid', label: 'Payment verified', timestamp: toIso(apt.paidAt) });
  }
  if (apt.confirmedAt) {
    timeline.push({
      type: 'confirmed',
      label: 'Appointment confirmed',
      timestamp: toIso(apt.confirmedAt),
    });
  }
  if (apt.startedAt) {
    timeline.push({
      type: 'started',
      label: 'Consultation started',
      timestamp: toIso(apt.startedAt),
    });
  }
  if (apt.completedAt) {
    timeline.push({
      type: 'completed',
      label: 'Consultation completed',
      timestamp: toIso(apt.completedAt),
    });
  }
  if (apt.cancelledAt) {
    timeline.push({
      type: 'cancelled',
      label: 'Appointment cancelled',
      timestamp: toIso(apt.cancelledAt),
    });
  }

  return {
    ...serializeAdminAppointment(apt),
    serviceFee: 0,
    totalPayable: apt.consultationFee,
    transactionReference: apt.paymentReference ?? apt.transactionId ?? null,
    timeline,
    paidAt: toNullableIso(apt.paidAt),
    confirmedAt: toNullableIso(apt.confirmedAt),
    startedAt: toNullableIso(apt.startedAt),
    completedAt: toNullableIso(apt.completedAt),
    cancelledAt: toNullableIso(apt.cancelledAt),
  };
}

export interface AppointmentServiceDependencies {
  repo?: AppointmentRepository;
  getNow?: () => Date;
}

export function createAppointmentService(deps: AppointmentServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseAppointmentRepo;
  const getNow = deps.getNow ?? (() => new Date());

  async function reconcileIfExpired(
    apt: StoredAppointmentRecord,
    now: Date,
  ): Promise<StoredAppointmentRecord> {
    if (!isAppointmentReservationExpired(apt, now)) {
      return apt;
    }
    const expired = await repo.expireAppointmentIfStale(String(apt._id), now);
    return expired ?? apt;
  }

  return {
    async createReservation(params: {
      patientUserId: string;
      input: CreateAppointmentInput;
      idempotencyKey?: string;
    }): Promise<{ appointment: AppointmentRecordDto; replayed: boolean }> {
      const now = getNow();
      const trimmedKey = params.idempotencyKey?.trim();

      if (trimmedKey && (trimmedKey.length < 8 || trimmedKey.length > 128)) {
        throw AppError.badRequest(
          'Idempotency-Key header must be between 8 and 128 characters.',
          ERROR_CODES.VALIDATION_ERROR,
        );
      }

      if (trimmedKey) {
        const existingByKey = await repo.findByPatientAndIdempotencyKey(
          params.patientUserId,
          trimmedKey,
        );
        if (existingByKey) {
          if (String(existingByKey.slotId) !== params.input.slotId) {
            throw AppError.conflict(
              'This Idempotency-Key was already used for a different consultation slot.',
              ERROR_CODES.IDEMPOTENCY_CONFLICT,
            );
          }
          const reconciled = await reconcileIfExpired(existingByKey, now);
          return {
            appointment: serializeAppointmentRecord(reconciled, now),
            replayed: true,
          };
        }
      }

      const [patient, initialCandidate] = await Promise.all([
        repo.findPatientById(params.patientUserId),
        repo.findBookingSlotCandidate(params.input.slotId),
      ]);

      if (!patient) {
        throw AppError.notFound('Patient account not found.', ERROR_CODES.USER_NOT_FOUND);
      }
      if (!initialCandidate || !initialCandidate.doctorIsEligible) {
        throw AppError.notFound(
          'Selected consultation slot or specialist is not available.',
          ERROR_CODES.NOT_FOUND,
        );
      }

      const created = await withDoctorScheduleLock(initialCandidate.doctorId, async () => {
        // Re-check idempotency inside lock to prevent parallel double-click races
        if (trimmedKey) {
          const racedKey = await repo.findByPatientAndIdempotencyKey(
            params.patientUserId,
            trimmedKey,
          );
          if (racedKey) {
            if (String(racedKey.slotId) !== params.input.slotId) {
              throw AppError.conflict(
                'This Idempotency-Key was already used for a different consultation slot.',
                ERROR_CODES.IDEMPOTENCY_CONFLICT,
              );
            }
            return { record: racedKey, replayed: true };
          }
        }

        // Expire any stale unpaid holds on this slot safely before re-reading
        await repo.expireStaleReservationsForSlot(params.input.slotId, now);

        const candidate = await repo.findBookingSlotCandidate(params.input.slotId);
        if (!candidate || !candidate.doctorIsEligible) {
          throw AppError.notFound(
            'Selected consultation slot or specialist is no longer available.',
            ERROR_CODES.NOT_FOUND,
          );
        }

        if (candidate.startAt.getTime() <= now.getTime()) {
          throw AppError.conflict(
            'This consultation slot has already passed.',
            ERROR_CODES.SLOT_UNAVAILABLE,
          );
        }

        if (candidate.status === 'booked') {
          throw AppError.conflict(
            'This appointment slot has already been booked by another patient.',
            ERROR_CODES.SLOT_ALREADY_BOOKED,
          );
        }
        if (
          candidate.status === 'held' &&
          (!candidate.holdExpiresAt || candidate.holdExpiresAt.getTime() > now.getTime())
        ) {
          throw AppError.conflict(
            'This appointment slot is currently reserved by another patient completing checkout.',
            ERROR_CODES.SLOT_ON_HOLD,
          );
        }
        if (candidate.status !== 'available' && candidate.status !== 'held') {
          throw AppError.conflict(
            'This appointment slot is no longer available.',
            ERROR_CODES.SLOT_UNAVAILABLE,
          );
        }

        const overlapping = await repo.findOverlappingActiveAppointment({
          doctorId: candidate.doctorId,
          startAt: candidate.startAt,
          endAt: candidate.endAt,
          now,
        });
        if (overlapping) {
          throw AppError.conflict(
            'This appointment slot overlaps with an already reserved consultation.',
            ERROR_CODES.SLOT_ALREADY_BOOKED,
          );
        }

        const holdExpiresAt = new Date(now.getTime() + RESERVATION_HOLD_MS);

        const reserved = await repo.atomicallyHoldSlotAndCreateAppointment({
          slotId: candidate.id,
          holdExpiresAt,
          now,
          appointment: {
            appointmentReference: generateAppointmentReference(),
            idempotencyKey: trimmedKey ?? null,
            slotId: candidate.id,
            patientId: patient.id,
            patientName: patient.name,
            patientEmail: patient.email,
            patientPhone: patient.phone,
            patientProfileImage: patient.profileImage,
            doctorId: candidate.doctorId,
            doctorUserId: candidate.doctorUserId,
            doctorName: candidate.doctorName,
            departmentId: candidate.departmentId,
            departmentName: candidate.departmentName,
            departmentSlug: candidate.departmentSlug,
            doctorProfileImage: candidate.doctorProfileImage,
            doctorQualifications: candidate.doctorQualifications,
            doctorRegistrationNumber: candidate.doctorRegistrationNumber,
            doctorIsVerified: candidate.doctorIsVerified,
            clinicId: candidate.clinicId,
            clinicName: candidate.clinicName,
            clinicCity: candidate.clinicCity,
            clinicAddress: candidate.clinicAddress,
            consultationMode: candidate.consultationMode,
            consultationFee: candidate.consultationFee,
            currency: DOMAIN_CONVENTIONS.CURRENCY,
            startAt: candidate.startAt,
            endAt: candidate.endAt,
            symptoms: params.input.symptoms.trim(),
            medicalHistory: params.input.medicalHistory?.trim() || null,
            appointmentStatus: 'Pending',
            paymentStatus: 'Unpaid',
            consultationProgress: 'Pending',
            attendance: 'Not Marked',
            reservationExpiresAt: holdExpiresAt,
            paymentId: null,
            paymentReference: null,
            transactionId: null,
            paymentProcessing: false,
            paidAt: null,
            confirmedAt: null,
            startedAt: null,
            completedAt: null,
            cancelledAt: null,
            prescriptionIssuedAt: null,
            hasPrescription: false,
            hasConsultationNotes: false,
            hasReview: false,
            meetingUrl: null,
            clinicalNotes: null,
            version: 1,
          },
        });

        if (!reserved) {
          throw AppError.conflict(
            'This appointment slot was just taken by another patient.',
            ERROR_CODES.SLOT_ALREADY_BOOKED,
          );
        }

        return { record: reserved, replayed: false };
      });

      return {
        appointment: serializeAppointmentRecord(created.record, now),
        replayed: created.replayed,
      };
    },

    async listPatientAppointments(
      patientUserId: string,
      query: PatientAppointmentsQueryInput,
    ): Promise<{
      data: AppointmentRecordDto[];
      meta: PaginationMeta;
      counts: AppointmentGroupCountsDto;
    }> {
      const now = getNow();
      const rawList = await repo.findAppointmentsByPatient(patientUserId);
      const list = await Promise.all(rawList.map((a) => reconcileIfExpired(a, now)));

      const counts: AppointmentGroupCountsDto = {
        all: list.length,
        upcoming: list.filter((a) => a.appointmentStatus === 'Confirmed').length,
        pending_payment: list.filter(
          (a) => a.appointmentStatus === 'Pending' && a.paymentStatus === 'Unpaid',
        ).length,
        completed: list.filter((a) => a.appointmentStatus === 'Completed').length,
        cancelled: list.filter((a) => a.appointmentStatus === 'Cancelled').length,
      };

      const rangeStart = query.dateFrom ? parseDhakaDateBounds(query.dateFrom).startUtc : null;
      const rangeEnd = query.dateTo ? parseDhakaDateBounds(query.dateTo).endUtc : null;
      const searchLower = query.search?.trim().toLowerCase() ?? '';

      const filtered = list.filter((apt) => {
        if (query.group === 'upcoming' && apt.appointmentStatus !== 'Confirmed') return false;
        if (
          query.group === 'pending_payment' &&
          !(apt.appointmentStatus === 'Pending' && apt.paymentStatus === 'Unpaid')
        ) {
          return false;
        }
        if (query.group === 'completed' && apt.appointmentStatus !== 'Completed') return false;
        if (query.group === 'cancelled' && apt.appointmentStatus !== 'Cancelled') return false;

        if (query.status && apt.appointmentStatus !== query.status) return false;
        if (query.paymentStatus && apt.paymentStatus !== query.paymentStatus) return false;
        if (query.mode && apt.consultationMode !== query.mode) return false;

        const startAt = toDate(apt.startAt);
        if (rangeStart && startAt.getTime() < rangeStart.getTime()) return false;
        if (rangeEnd && startAt.getTime() > rangeEnd.getTime()) return false;

        if (searchLower) {
          const hay = [
            apt.doctorName,
            apt.departmentName,
            apt.appointmentReference,
            apt.clinicName ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const aStart = toDate(a.startAt).getTime();
        const bStart = toDate(b.startAt).getTime();
        const aCreated = toDate(a.createdAt ?? a.startAt).getTime();
        const bCreated = toDate(b.createdAt ?? b.startAt).getTime();
        if (query.sort === 'recent') return bCreated - aCreated;
        if (query.sort === 'oldest') return aCreated - bCreated;
        return aStart - bStart;
      });

      const total = filtered.length;
      const startIdx = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(startIdx, startIdx + query.limit);

      return {
        data: pageItems.map((apt) => serializeAppointmentRecord(apt, now)),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
        counts,
      };
    },

    async getPatientAppointmentById(
      patientUserId: string,
      appointmentId: string,
    ): Promise<AppointmentRecordDto> {
      const now = getNow();
      const raw = await repo.findAppointmentById(appointmentId);
      if (!raw) {
        throw AppError.notFound('Appointment not found.', ERROR_CODES.NOT_FOUND);
      }
      if (String(raw.patientId) !== patientUserId) {
        throw AppError.forbidden('You do not have permission to view this appointment.');
      }

      const reconciled = await reconcileIfExpired(raw, now);
      return serializeAppointmentRecord(reconciled, now);
    },

    async cancelPatientAppointment(
      patientUserId: string,
      appointmentId: string,
    ): Promise<AppointmentRecordDto> {
      const now = getNow();
      const existing = await repo.findAppointmentById(appointmentId);
      if (!existing) {
        throw AppError.notFound('Appointment not found.', ERROR_CODES.NOT_FOUND);
      }
      if (String(existing.patientId) !== patientUserId) {
        throw AppError.forbidden('You do not have permission to cancel this appointment.');
      }

      if (existing.paymentStatus === 'Paid' || existing.appointmentStatus === 'Confirmed') {
        throw AppError.conflict(
          'Confirmed paid appointments cannot be cancelled directly from this workflow.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }
      if (existing.paymentProcessing) {
        throw AppError.conflict(
          'Payment verification is currently in progress for this appointment.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }
      if (existing.appointmentStatus !== 'Pending' || existing.consultationProgress !== 'Pending') {
        throw AppError.conflict(
          `Cannot cancel an appointment with status "${existing.appointmentStatus}".`,
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      const cancelled = await withDoctorScheduleLock(String(existing.doctorId), async () => {
        return repo.cancelPendingAppointmentAndReleaseSlot({
          appointmentId: String(existing._id),
          slotId: String(existing.slotId),
          cancelledAt: now,
        });
      });

      if (!cancelled) {
        throw AppError.conflict(
          'Appointment status changed before cancellation could complete.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      return serializeAppointmentRecord(cancelled, now);
    },

    async getAppointmentMeetingAccess(params: {
      callerUserId: string;
      callerRole: UserRole;
      appointmentId: string;
    }): Promise<AppointmentMeetingAccessDto> {
      const now = getNow();
      const raw = await repo.findAppointmentById(params.appointmentId);
      if (!raw) {
        throw AppError.notFound('Appointment not found.', ERROR_CODES.NOT_FOUND);
      }

      const isAssignedPatient =
        params.callerRole === USER_ROLE.PATIENT && String(raw.patientId) === params.callerUserId;
      const isAssignedDoctor =
        params.callerRole === USER_ROLE.OPERATOR &&
        String(raw.doctorUserId) === params.callerUserId;

      if (!isAssignedPatient && !isAssignedDoctor) {
        throw AppError.forbidden(
          'Only the assigned patient or specialist may access this consultation room.',
        );
      }

      if (raw.consultationMode !== 'Online') {
        return {
          available: false,
          status: 'unavailable',
          meetingUrl: null,
          providerName: null,
          availableFrom: null,
          message: 'This appointment is scheduled as an In-Person clinic visit.',
        };
      }

      if (raw.appointmentStatus === 'Completed' || raw.consultationProgress === 'Completed') {
        return {
          available: false,
          status: 'completed',
          meetingUrl: null,
          providerName: 'CareSync Telehealth',
          availableFrom: null,
          message: 'This online consultation has already been completed.',
        };
      }

      if (raw.appointmentStatus !== 'Confirmed' || raw.paymentStatus !== 'Paid') {
        return {
          available: false,
          status: 'unavailable',
          meetingUrl: null,
          providerName: 'CareSync Telehealth',
          availableFrom: null,
          message: 'Complete payment confirmation before joining the consultation room.',
        };
      }

      const startAt = toDate(raw.startAt);
      const endAt = toDate(raw.endAt);
      const availableFrom = new Date(startAt.getTime() - MEETING_JOIN_EARLY_WINDOW_MS);
      const safeMeetingUrl =
        raw.meetingUrl && raw.meetingUrl.startsWith('https://')
          ? raw.meetingUrl
          : `https://meet.caresync.health/room/${encodeURIComponent(raw.appointmentReference)}`;

      if (raw.consultationProgress === 'In-Progress') {
        return {
          available: true,
          status: 'in_progress',
          meetingUrl: safeMeetingUrl,
          providerName: 'CareSync Telehealth',
          availableFrom: availableFrom.toISOString(),
          message: 'Your specialist consultation is currently in progress.',
        };
      }

      if (now.getTime() < availableFrom.getTime()) {
        return {
          available: false,
          status: 'not_yet_available',
          meetingUrl: null,
          providerName: 'CareSync Telehealth',
          availableFrom: availableFrom.toISOString(),
          message: 'The consultation room opens 15 minutes before the scheduled start time.',
        };
      }

      if (now.getTime() > endAt.getTime() + MEETING_JOIN_LATE_GRACE_MS) {
        return {
          available: false,
          status: 'unavailable',
          meetingUrl: null,
          providerName: 'CareSync Telehealth',
          availableFrom: availableFrom.toISOString(),
          message: 'The scheduled consultation window has ended.',
        };
      }

      return {
        available: true,
        status: 'available',
        meetingUrl: safeMeetingUrl,
        providerName: 'CareSync Telehealth',
        availableFrom: availableFrom.toISOString(),
        message: 'Your online consultation room is open and ready to join.',
      };
    },

    // ── Admin Global Appointment Monitoring (/api/admin/appointments*) ──

    async listAdminAppointments(query: AdminAppointmentsQueryInput): Promise<{
      data: AdminAppointmentDto[];
      meta: PaginationMeta;
      summary: AdminAppointmentSummaryDto;
    }> {
      const now = getNow();
      const rawAll = await repo.findAllAppointments();
      const all = await Promise.all(rawAll.map((a) => reconcileIfExpired(a, now)));

      const summary: AdminAppointmentSummaryDto = {
        total: all.length,
        pending: all.filter((a) => a.appointmentStatus === 'Pending').length,
        confirmed: all.filter((a) => a.appointmentStatus === 'Confirmed').length,
        completed: all.filter((a) => a.appointmentStatus === 'Completed').length,
        cancelled: all.filter((a) => a.appointmentStatus === 'Cancelled').length,
      };

      const startBound = query.startDate ? parseDhakaDateBounds(query.startDate).startUtc : null;
      const endBound = query.endDate ? parseDhakaDateBounds(query.endDate).endUtc : null;
      const searchLower = query.search?.trim().toLowerCase() ?? '';
      const deptLower = query.department?.trim().toLowerCase() ?? '';

      const filtered = all.filter((apt) => {
        if (query.status && apt.appointmentStatus !== query.status) return false;
        if (query.paymentStatus && apt.paymentStatus !== query.paymentStatus) return false;
        if (query.consultationType && apt.consultationMode !== query.consultationType) return false;
        if (deptLower) {
          const matchesDept =
            apt.departmentName.toLowerCase() === deptLower ||
            (apt.departmentSlug ?? '').toLowerCase() === deptLower ||
            apt.departmentId.toLowerCase() === deptLower;
          if (!matchesDept) return false;
        }
        const startAt = toDate(apt.startAt);
        if (startBound && startAt.getTime() < startBound.getTime()) return false;
        if (endBound && startAt.getTime() > endBound.getTime()) return false;
        if (searchLower) {
          const hay = [
            apt.appointmentReference,
            apt.patientName,
            apt.patientEmail,
            apt.doctorName,
            apt.departmentName,
            apt.transactionId ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const aCreated = toDate(a.createdAt ?? a.startAt).getTime();
        const bCreated = toDate(b.createdAt ?? b.startAt).getTime();
        const aStart = toDate(a.startAt).getTime();
        const bStart = toDate(b.startAt).getTime();
        switch (query.sort) {
          case 'oldest':
            return aCreated - bCreated;
          case 'date_asc':
            return aStart - bStart;
          case 'date_desc':
            return bStart - aStart;
          case 'fee_desc':
            return b.consultationFee - a.consultationFee || bCreated - aCreated;
          case 'fee_asc':
            return a.consultationFee - b.consultationFee || bCreated - aCreated;
          case 'newest':
          default:
            return bCreated - aCreated;
        }
      });

      const total = filtered.length;
      const startIdx = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(startIdx, startIdx + query.limit);

      return {
        data: pageItems.map(serializeAdminAppointment),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
        summary,
      };
    },

    async getAdminAppointmentDetails(appointmentId: string): Promise<AdminAppointmentDetailsDto> {
      const now = getNow();
      const raw = await repo.findAppointmentById(appointmentId);
      if (!raw) {
        throw AppError.notFound('Appointment not found.', ERROR_CODES.NOT_FOUND);
      }
      const reconciled = await reconcileIfExpired(raw, now);
      return serializeAdminAppointmentDetails(reconciled);
    },
  };
}

export const appointmentService = createAppointmentService();
