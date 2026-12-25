import crypto from 'node:crypto';
import { Types } from 'mongoose';

import { getEnv } from '../../config/env.js';
import {
  DOMAIN_CONVENTIONS,
  ERROR_CODES,
  UPLOAD_LIMITS,
  type AttendanceStatus,
  type ConsultationMode,
  type ConsultationProgress,
  type UserRole,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import { formatUtcToDhakaDate, parseDhakaDateBounds } from '../../utils/dhakaTime.js';
import { validateCredentialUploadFile } from '../../utils/fileValidation.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { generatePrescriptionPdfBuffer } from '../../utils/prescriptionPdf.js';
import {
  createDiskPrivateStorage,
  type PrivateStorageProvider,
} from '../../utils/privateStorage.js';
import type {
  ClinicalNoteVisibility,
  EmbeddedClinicalNotes,
} from '../appointments/appointment.interface.js';
import { Appointment } from '../appointments/appointment.model.js';
import type { StoredAppointmentRecord } from '../appointments/appointment.service.js';
import { USER_ROLE } from '../users/user.constants.js';
import type {
  ConsultationNoteDocumentDto,
  ConsultationNotesTextDto,
  OperatorAppointmentQueueItemDto,
  OperatorConsultationDetailDto,
  OperatorQueueSummaryDto,
  PrescriptionMedicineEntry,
  PrescriptionRecordDto,
  PrescriptionStatus,
} from './consultation.interface.js';
import { ConsultationNoteAttachment, Prescription } from './consultation.model.js';
import type {
  IssuePrescriptionInput,
  OperatorQueueQueryInput,
  PrescriptionDraftInput,
  SaveConsultationNotesInput,
  UpdateAttendanceInput,
  UpdateProgressInput,
} from './consultation.validation.js';

export interface StoredPrescriptionRecord {
  _id: { toString(): string } | string;
  appointmentId: { toString(): string } | string;
  appointmentReference: string;
  prescriptionReference: string;
  status: PrescriptionStatus;
  patientId: { toString(): string } | string;
  patientName: string;
  doctorId: { toString(): string } | string;
  doctorUserId: { toString(): string } | string;
  doctorName: string;
  doctorProfessionalTitle?: string | null;
  doctorQualifications: string[];
  doctorRegistrationNumber?: string | null;
  departmentName?: string | null;
  clinicName?: string | null;
  consultationDate: Date | string;
  consultationMode: ConsultationMode;
  clinicalAssessment?: string | null;
  medicines: PrescriptionMedicineEntry[];
  additionalInstructions?: string | null;
  followUpDate?: string | null;
  followUpInstructions?: string | null;
  issuedAt?: Date | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface StoredConsultationNoteAttachmentRecord {
  _id: { toString(): string } | string;
  appointmentId: { toString(): string } | string;
  patientId: { toString(): string } | string;
  doctorId: { toString(): string } | string;
  doctorUserId: { toString(): string } | string;
  doctorName: string;
  displayName: string;
  storageKey?: string;
  mimeType: string;
  fileSize: number;
  summary?: string | null;
  visibility: ClinicalNoteVisibility;
  issuedAt: Date | string;
}

export interface ConsultationRepository {
  findDoctorAppointments(doctorUserId: string): Promise<StoredAppointmentRecord[]>;
  findAppointmentById(appointmentId: string): Promise<StoredAppointmentRecord | null>;
  findPreviousCompletedVisits(params: {
    doctorUserId: string;
    patientId: string;
    excludeAppointmentId: string;
  }): Promise<StoredAppointmentRecord[]>;
  updateAppointmentAttendance(params: {
    appointmentId: string;
    attendance: Exclude<AttendanceStatus, 'Not Marked'>;
    expectedVersion?: number;
  }): Promise<StoredAppointmentRecord | null>;
  updateAppointmentProgress(params: {
    appointmentId: string;
    consultationProgress: Exclude<ConsultationProgress, 'Pending'>;
    markAppointmentCompleted: boolean;
    timestamp: Date;
    expectedVersion?: number;
  }): Promise<StoredAppointmentRecord | null>;
  updateAppointmentClinicalNotes(params: {
    appointmentId: string;
    clinicalNotes: EmbeddedClinicalNotes;
    hasVisibleNotes: boolean;
  }): Promise<StoredAppointmentRecord | null>;
  markAppointmentPrescriptionIssued(params: {
    appointmentId: string;
    issuedAt: Date;
  }): Promise<void>;
  findPrescriptionByAppointmentId(appointmentId: string): Promise<StoredPrescriptionRecord | null>;
  upsertPrescription(
    appointmentId: string,
    payload: Omit<StoredPrescriptionRecord, '_id' | 'createdAt' | 'updatedAt'>,
  ): Promise<StoredPrescriptionRecord>;
  findAttachmentsByAppointmentId(
    appointmentId: string,
  ): Promise<StoredConsultationNoteAttachmentRecord[]>;
  findAttachmentWithStorageKey(
    appointmentId: string,
    noteId: string,
  ): Promise<StoredConsultationNoteAttachmentRecord | null>;
  createAttachment(
    payload: Omit<StoredConsultationNoteAttachmentRecord, '_id'>,
  ): Promise<StoredConsultationNoteAttachmentRecord>;
  deleteAttachment(appointmentId: string, noteId: string): Promise<boolean>;
}

const SAFE_ATTACHMENT_MIMES = new Set<string>(UPLOAD_LIMITS.CREDENTIAL_ALLOWED_MIME_TYPES);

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

function generatePrescriptionReference(): string {
  return `CS-RX-${crypto.randomInt(100000, 999999)}`;
}

const mongooseConsultationRepo: ConsultationRepository = {
  async findDoctorAppointments(doctorUserId) {
    if (!Types.ObjectId.isValid(doctorUserId)) return [];
    return Appointment.find({ doctorUserId: new Types.ObjectId(doctorUserId) })
      .sort({ startAt: 1, _id: 1 })
      .lean<StoredAppointmentRecord[]>();
  },

  async findAppointmentById(appointmentId) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    return Appointment.findById(appointmentId).lean<StoredAppointmentRecord | null>();
  },

  async findPreviousCompletedVisits({ doctorUserId, patientId, excludeAppointmentId }) {
    if (!Types.ObjectId.isValid(doctorUserId) || !Types.ObjectId.isValid(patientId)) return [];
    const filter: Record<string, unknown> = {
      doctorUserId: new Types.ObjectId(doctorUserId),
      patientId: new Types.ObjectId(patientId),
      appointmentStatus: 'Completed',
    };
    if (Types.ObjectId.isValid(excludeAppointmentId)) {
      filter._id = { $ne: new Types.ObjectId(excludeAppointmentId) };
    }
    return Appointment.find(filter)
      .sort({ completedAt: -1 })
      .limit(5)
      .lean<StoredAppointmentRecord[]>();
  },

  async updateAppointmentAttendance({ appointmentId, attendance, expectedVersion }) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    const filter: Record<string, unknown> = { _id: new Types.ObjectId(appointmentId) };
    if (expectedVersion !== undefined) filter.version = expectedVersion;

    return Appointment.findOneAndUpdate(
      filter,
      { $set: { attendance }, $inc: { version: 1 } },
      { new: true },
    ).lean<StoredAppointmentRecord | null>();
  },

  async updateAppointmentProgress({
    appointmentId,
    consultationProgress,
    markAppointmentCompleted,
    timestamp,
    expectedVersion,
  }) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    const filter: Record<string, unknown> = { _id: new Types.ObjectId(appointmentId) };
    if (expectedVersion !== undefined) filter.version = expectedVersion;

    const updateSet: Record<string, unknown> = { consultationProgress };
    if (consultationProgress === 'In-Progress') {
      updateSet.startedAt = timestamp;
    }
    if (markAppointmentCompleted) {
      updateSet.appointmentStatus = 'Completed';
      updateSet.completedAt = timestamp;
    }

    return Appointment.findOneAndUpdate(
      filter,
      { $set: updateSet, $inc: { version: 1 } },
      { new: true },
    ).lean<StoredAppointmentRecord | null>();
  },

  async updateAppointmentClinicalNotes({ appointmentId, clinicalNotes, hasVisibleNotes }) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    return Appointment.findByIdAndUpdate(
      appointmentId,
      {
        $set: {
          clinicalNotes,
          ...(hasVisibleNotes ? { hasConsultationNotes: true } : {}),
        },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean<StoredAppointmentRecord | null>();
  },

  async markAppointmentPrescriptionIssued({ appointmentId, issuedAt }) {
    if (!Types.ObjectId.isValid(appointmentId)) return;
    await Appointment.updateOne(
      { _id: new Types.ObjectId(appointmentId) },
      { $set: { hasPrescription: true, prescriptionIssuedAt: issuedAt }, $inc: { version: 1 } },
    );
  },

  async findPrescriptionByAppointmentId(appointmentId) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    return Prescription.findOne({
      appointmentId: new Types.ObjectId(appointmentId),
    }).lean<StoredPrescriptionRecord | null>();
  },

  async upsertPrescription(appointmentId, payload) {
    const doc = await Prescription.findOneAndUpdate(
      { appointmentId: new Types.ObjectId(appointmentId) },
      {
        $set: {
          ...payload,
          appointmentId: new Types.ObjectId(appointmentId),
          patientId: new Types.ObjectId(payload.patientId.toString()),
          doctorId: new Types.ObjectId(payload.doctorId.toString()),
          doctorUserId: new Types.ObjectId(payload.doctorUserId.toString()),
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean<StoredPrescriptionRecord>();
    return doc;
  },

  async findAttachmentsByAppointmentId(appointmentId) {
    if (!Types.ObjectId.isValid(appointmentId)) return [];
    return ConsultationNoteAttachment.find({
      appointmentId: new Types.ObjectId(appointmentId),
    })
      .sort({ issuedAt: -1 })
      .lean<StoredConsultationNoteAttachmentRecord[]>();
  },

  async findAttachmentWithStorageKey(appointmentId, noteId) {
    if (!Types.ObjectId.isValid(appointmentId) || !Types.ObjectId.isValid(noteId)) return null;
    return ConsultationNoteAttachment.findOne({
      _id: new Types.ObjectId(noteId),
      appointmentId: new Types.ObjectId(appointmentId),
    })
      .select('+storageKey')
      .lean<StoredConsultationNoteAttachmentRecord | null>();
  },

  async createAttachment(payload) {
    const created = await ConsultationNoteAttachment.create({
      appointmentId: new Types.ObjectId(payload.appointmentId.toString()),
      patientId: new Types.ObjectId(payload.patientId.toString()),
      doctorId: new Types.ObjectId(payload.doctorId.toString()),
      doctorUserId: new Types.ObjectId(payload.doctorUserId.toString()),
      doctorName: payload.doctorName,
      displayName: payload.displayName,
      storageKey: payload.storageKey,
      mimeType: payload.mimeType,
      fileSize: payload.fileSize,
      summary: payload.summary ?? null,
      visibility: payload.visibility,
      issuedAt: payload.issuedAt,
    });
    return created.toObject() as unknown as StoredConsultationNoteAttachmentRecord;
  },

  async deleteAttachment(appointmentId, noteId) {
    if (!Types.ObjectId.isValid(appointmentId) || !Types.ObjectId.isValid(noteId)) return false;
    const deleted = await ConsultationNoteAttachment.findOneAndDelete({
      _id: new Types.ObjectId(noteId),
      appointmentId: new Types.ObjectId(appointmentId),
    });
    return Boolean(deleted);
  },
};

function computeDaySummary(
  appointments: StoredAppointmentRecord[],
  dateStr: string,
): OperatorQueueSummaryDto {
  const { startUtc, endUtc } = parseDhakaDateBounds(dateStr);
  const dayItems = appointments.filter((a) => {
    const t = toDate(a.startAt).getTime();
    return t >= startUtc.getTime() && t <= endUtc.getTime() && a.appointmentStatus !== 'Cancelled';
  });

  const presentCount = dayItems.filter((a) => a.attendance === 'Present').length;
  const absentCount = dayItems.filter((a) => a.attendance === 'Absent').length;
  const inProgressCount = dayItems.filter((a) => a.consultationProgress === 'In-Progress').length;
  const completedCount = dayItems.filter(
    (a) => a.consultationProgress === 'Completed' || a.appointmentStatus === 'Completed',
  ).length;
  const waitingCount = dayItems.filter(
    (a) => a.attendance === 'Present' && a.consultationProgress === 'Pending',
  ).length;
  const remainingCount = Math.max(0, dayItems.length - completedCount - absentCount);

  return {
    date: dateStr,
    scheduledCount: dayItems.length,
    presentCount,
    inProgressCount,
    completedCount,
    absentCount,
    waitingCount,
    remainingCount,
  };
}

/**
 * Privacy-minimized queue item strictly omitting symptoms, medicalHistory, and clinicalNotes.
 */
function serializeQueueItem(
  apt: StoredAppointmentRecord,
  queuePosition: number,
): OperatorAppointmentQueueItemDto {
  const canMarkAttendance =
    apt.appointmentStatus === 'Confirmed' && apt.consultationProgress !== 'Completed';
  const canStartConsultation =
    apt.appointmentStatus === 'Confirmed' &&
    apt.paymentStatus === 'Paid' &&
    apt.consultationProgress === 'Pending' &&
    apt.attendance !== 'Absent';

  return {
    id: typeof apt._id === 'string' ? apt._id : apt._id.toString(),
    appointmentReference: apt.appointmentReference,
    slotId: typeof apt.slotId === 'string' ? apt.slotId : apt.slotId.toString(),
    patient: {
      id: typeof apt.patientId === 'string' ? apt.patientId : apt.patientId.toString(),
      name: apt.patientName,
      profileImage: apt.patientProfileImage ?? null,
    },
    consultationMode: apt.consultationMode,
    startAt: toIso(apt.startAt),
    endAt: toIso(apt.endAt),
    appointmentStatus: apt.appointmentStatus,
    paymentStatus: apt.paymentStatus,
    consultationProgress: apt.consultationProgress,
    attendance: apt.attendance ?? 'Not Marked',
    queuePosition,
    clinicName: apt.clinicName ?? null,
    canMarkAttendance,
    canStartConsultation,
    hasPrescription: Boolean(apt.hasPrescription),
    hasConsultationNotes: Boolean(apt.hasConsultationNotes),
    updatedAt: toIso(apt.updatedAt ?? apt.createdAt),
  };
}

function serializeConsultationDetail(
  apt: StoredAppointmentRecord,
  prescription: StoredPrescriptionRecord | null,
  previousVisits: StoredAppointmentRecord[],
): OperatorConsultationDetailDto {
  const isPaidActive = apt.paymentStatus === 'Paid' && apt.appointmentStatus !== 'Cancelled';
  const isCompleted =
    apt.appointmentStatus === 'Completed' || apt.consultationProgress === 'Completed';
  const canMarkAttendance = apt.appointmentStatus === 'Confirmed' && !isCompleted;
  const canStartConsultation =
    apt.appointmentStatus === 'Confirmed' &&
    apt.paymentStatus === 'Paid' &&
    apt.consultationProgress === 'Pending' &&
    apt.attendance !== 'Absent';
  const canCompleteConsultation =
    apt.appointmentStatus === 'Confirmed' && apt.consultationProgress === 'In-Progress';
  const isPrescriptionIssued = prescription?.status === 'issued';

  return {
    id: typeof apt._id === 'string' ? apt._id : apt._id.toString(),
    appointmentReference: apt.appointmentReference,
    slotId: typeof apt.slotId === 'string' ? apt.slotId : apt.slotId.toString(),
    version: apt.version ?? 1,
    doctor: {
      id: typeof apt.doctorId === 'string' ? apt.doctorId : apt.doctorId.toString(),
      name: apt.doctorName,
      qualifications: apt.doctorQualifications ?? [],
      registrationNumber: apt.doctorRegistrationNumber ?? null,
      departmentName: apt.departmentName ?? null,
      clinicId: apt.clinicId ?? null,
      clinicName: apt.clinicName ?? null,
      clinicAddress: apt.clinicAddress ?? null,
      clinicCity: apt.clinicCity ?? null,
    },
    patient: {
      id: typeof apt.patientId === 'string' ? apt.patientId : apt.patientId.toString(),
      name: apt.patientName,
      profileImage: apt.patientProfileImage ?? null,
      phone: apt.patientPhone ?? null,
    },
    consultationMode: apt.consultationMode,
    consultationFee: apt.consultationFee,
    currency: apt.currency || DOMAIN_CONVENTIONS.CURRENCY,
    startAt: toIso(apt.startAt),
    endAt: toIso(apt.endAt),
    appointmentStatus: apt.appointmentStatus,
    paymentStatus: apt.paymentStatus,
    consultationProgress: apt.consultationProgress,
    attendance: apt.attendance ?? 'Not Marked',
    symptoms: apt.symptoms,
    medicalHistory: apt.medicalHistory ?? '',
    previousVisits: previousVisits.map((v) => ({
      id: typeof v._id === 'string' ? v._id : v._id.toString(),
      appointmentReference: v.appointmentReference,
      visitedAt: toIso(v.completedAt ?? v.startAt),
      consultationMode: v.consultationMode,
      summary: v.clinicalNotes?.consultationSummary ?? 'Completed specialist consultation',
      doctorName: v.doctorName,
    })),
    hasPrescription: Boolean(apt.hasPrescription || isPrescriptionIssued),
    prescriptionStatus: prescription?.status ?? null,
    prescriptionIssuedAt: toNullableIso(apt.prescriptionIssuedAt ?? prescription?.issuedAt),
    hasConsultationNotes: Boolean(apt.hasConsultationNotes),
    clinicalNotes: apt.clinicalNotes
      ? {
          appointmentId: typeof apt._id === 'string' ? apt._id : apt._id.toString(),
          consultationSummary: apt.clinicalNotes.consultationSummary ?? '',
          ...(apt.clinicalNotes.clinicalObservations
            ? { clinicalObservations: apt.clinicalNotes.clinicalObservations }
            : {}),
          ...(apt.clinicalNotes.patientInstructions
            ? { patientInstructions: apt.clinicalNotes.patientInstructions }
            : {}),
          ...(apt.clinicalNotes.followUpNotes
            ? { followUpNotes: apt.clinicalNotes.followUpNotes }
            : {}),
          visibility: apt.clinicalNotes.visibility,
          updatedAt: toNullableIso(apt.clinicalNotes.updatedAt),
        }
      : null,
    createdAt: toIso(apt.createdAt),
    paidAt: toNullableIso(apt.paidAt),
    confirmedAt: toNullableIso(apt.confirmedAt),
    startedAt: toNullableIso(apt.startedAt),
    completedAt: toNullableIso(apt.completedAt),
    cancelledAt: toNullableIso(apt.cancelledAt),
    updatedAt: toIso(apt.updatedAt ?? apt.createdAt),
    permissions: {
      canMarkAttendance,
      canCorrectAttendance: canMarkAttendance,
      canStartConsultation,
      canCompleteConsultation,
      canAccessMeeting:
        apt.consultationMode === 'Online' &&
        apt.appointmentStatus === 'Confirmed' &&
        apt.paymentStatus === 'Paid',
      canWritePrescription: isPaidActive && !isPrescriptionIssued,
      canIssuePrescription: isPaidActive && !isPrescriptionIssued,
      canEditNotes: isPaidActive,
      canUploadDocuments: isPaidActive,
    },
  };
}

function serializePrescription(rx: StoredPrescriptionRecord): PrescriptionRecordDto {
  return {
    id: typeof rx._id === 'string' ? rx._id : rx._id.toString(),
    appointmentId:
      typeof rx.appointmentId === 'string' ? rx.appointmentId : rx.appointmentId.toString(),
    appointmentReference: rx.appointmentReference,
    prescriptionReference: rx.prescriptionReference,
    status: rx.status,
    issuedAt: toIso(rx.issuedAt ?? rx.updatedAt ?? rx.createdAt),
    updatedAt: toIso(rx.updatedAt ?? rx.createdAt),
    consultationDate: toIso(rx.consultationDate),
    consultationMode: rx.consultationMode,
    doctor: {
      id: typeof rx.doctorId === 'string' ? rx.doctorId : rx.doctorId.toString(),
      name: rx.doctorName,
      professionalTitle: rx.doctorProfessionalTitle ?? null,
      qualifications: rx.doctorQualifications ?? [],
      registrationNumber: rx.doctorRegistrationNumber ?? null,
      departmentName: rx.departmentName ?? null,
      clinicName: rx.clinicName ?? null,
    },
    patient: {
      name: rx.patientName,
    },
    diagnosisSummary: rx.clinicalAssessment ?? null,
    clinicalAssessment: rx.clinicalAssessment ?? null,
    medications: rx.medicines ?? [],
    clinicalInstructions: rx.additionalInstructions ?? null,
    additionalInstructions: rx.additionalInstructions ?? null,
    followUpDate: rx.followUpDate ?? null,
    followUpGuidance: rx.followUpInstructions ?? null,
    followUpInstructions: rx.followUpInstructions ?? null,
    downloadAvailable: rx.status === 'issued',
  };
}

function serializeAttachment(
  doc: StoredConsultationNoteAttachmentRecord,
  isCompletedAppointment: boolean,
): ConsultationNoteDocumentDto {
  return {
    id: typeof doc._id === 'string' ? doc._id : doc._id.toString(),
    appointmentId:
      typeof doc.appointmentId === 'string' ? doc.appointmentId : doc.appointmentId.toString(),
    displayName: doc.displayName,
    issuedAt: toIso(doc.issuedAt),
    mimeType: doc.mimeType,
    fileSize: doc.fileSize,
    doctorName: doc.doctorName,
    summary: doc.summary ?? null,
    visibility: doc.visibility,
    canDelete: doc.visibility === 'doctor_draft' && !isCompletedAppointment,
  };
}

function parseExpectedVersion(version?: number | string): number | undefined {
  if (version === undefined) return undefined;
  const parsed = typeof version === 'number' ? version : Number.parseInt(version, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : undefined;
}

export interface ConsultationServiceDependencies {
  repo?: ConsultationRepository;
  storage?: PrivateStorageProvider;
  getNow?: () => Date;
}

export function createConsultationService(deps: ConsultationServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseConsultationRepo;
  const storage = deps.storage ?? createDiskPrivateStorage(() => getEnv().privateUploadDir);
  const getNow = deps.getNow ?? (() => new Date());

  async function requireOwnedDoctorAppointment(
    doctorUserId: string,
    appointmentId: string,
  ): Promise<StoredAppointmentRecord> {
    const apt = await repo.findAppointmentById(appointmentId);
    if (!apt) {
      throw AppError.notFound('Appointment not found.', ERROR_CODES.NOT_FOUND);
    }
    if (String(apt.doctorUserId) !== doctorUserId) {
      throw AppError.forbidden('You do not have permission to access another specialist patient.');
    }
    return apt;
  }

  async function requireAssignedParticipant(
    callerUserId: string,
    callerRole: UserRole,
    appointmentId: string,
  ): Promise<{ appointment: StoredAppointmentRecord; isDoctor: boolean }> {
    const apt = await repo.findAppointmentById(appointmentId);
    if (!apt) {
      throw AppError.notFound('Appointment not found.', ERROR_CODES.NOT_FOUND);
    }
    const isDoctor = callerRole === USER_ROLE.OPERATOR && String(apt.doctorUserId) === callerUserId;
    const isPatient = callerRole === USER_ROLE.PATIENT && String(apt.patientId) === callerUserId;

    if (!isDoctor && !isPatient) {
      throw AppError.forbidden('You do not have permission to access these consultation records.');
    }
    return { appointment: apt, isDoctor };
  }

  return {
    // ── Operator Queue & Summary ──

    async listOperatorQueue(
      doctorUserId: string,
      query: OperatorQueueQueryInput,
    ): Promise<{
      data: OperatorAppointmentQueueItemDto[];
      meta: PaginationMeta;
      summary: OperatorQueueSummaryDto;
    }> {
      const now = getNow();
      const targetSummaryDate = query.date ?? formatUtcToDhakaDate(now);
      const allDoctorAppointments = await repo.findDoctorAppointments(doctorUserId);
      const summary = computeDaySummary(allDoctorAppointments, targetSummaryDate);

      let rangeStart: Date | null = null;
      let rangeEnd: Date | null = null;
      if (query.date) {
        const bounds = parseDhakaDateBounds(query.date);
        rangeStart = bounds.startUtc;
        rangeEnd = bounds.endUtc;
      } else {
        if (query.dateFrom) rangeStart = parseDhakaDateBounds(query.dateFrom).startUtc;
        if (query.dateTo) rangeEnd = parseDhakaDateBounds(query.dateTo).endUtc;
      }

      const searchLower = query.search?.trim().toLowerCase() ?? '';
      const filtered = allDoctorAppointments.filter((apt) => {
        const startAt = toDate(apt.startAt);
        if (rangeStart && startAt.getTime() < rangeStart.getTime()) return false;
        if (rangeEnd && startAt.getTime() > rangeEnd.getTime()) return false;
        if (query.appointmentStatus && apt.appointmentStatus !== query.appointmentStatus) {
          return false;
        }
        if (query.consultationProgress && apt.consultationProgress !== query.consultationProgress) {
          return false;
        }
        if (query.attendance && apt.attendance !== query.attendance) return false;
        if (query.mode && apt.consultationMode !== query.mode) return false;
        if (searchLower) {
          const hay = `${apt.patientName} ${apt.appointmentReference}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const diff = toDate(a.startAt).getTime() - toDate(b.startAt).getTime();
        return query.sort === 'latest' ? -diff : diff;
      });

      const total = filtered.length;
      const startIdx = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(startIdx, startIdx + query.limit);

      return {
        data: pageItems.map((apt, idx) => serializeQueueItem(apt, startIdx + idx + 1)),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
        summary,
      };
    },

    async getOperatorQueueSummary(
      doctorUserId: string,
      date?: string,
    ): Promise<OperatorQueueSummaryDto> {
      const targetDate = date ?? formatUtcToDhakaDate(getNow());
      const all = await repo.findDoctorAppointments(doctorUserId);
      return computeDaySummary(all, targetDate);
    },

    async getOperatorConsultationDetails(
      doctorUserId: string,
      appointmentId: string,
    ): Promise<OperatorConsultationDetailDto> {
      const apt = await requireOwnedDoctorAppointment(doctorUserId, appointmentId);
      const [prescription, previousVisits] = await Promise.all([
        repo.findPrescriptionByAppointmentId(String(apt._id)),
        repo.findPreviousCompletedVisits({
          doctorUserId,
          patientId: String(apt.patientId),
          excludeAppointmentId: String(apt._id),
        }),
      ]);

      return serializeConsultationDetail(apt, prescription, previousVisits);
    },

    // ── Attendance & Consultation Progress ──

    async updateAttendance(
      doctorUserId: string,
      appointmentId: string,
      input: UpdateAttendanceInput,
    ): Promise<OperatorConsultationDetailDto> {
      const apt = await requireOwnedDoctorAppointment(doctorUserId, appointmentId);

      if (apt.appointmentStatus === 'Cancelled' || apt.appointmentStatus === 'Completed') {
        throw AppError.conflict(
          `Attendance cannot be changed for a ${apt.appointmentStatus} appointment.`,
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      const expectedVersion = parseExpectedVersion(input.version);
      if (expectedVersion !== undefined && expectedVersion !== apt.version) {
        throw AppError.conflict(
          'This consultation record was modified concurrently. Please refresh and try again.',
          ERROR_CODES.VERSION_CONFLICT,
        );
      }

      const updated = await repo.updateAppointmentAttendance({
        appointmentId: String(apt._id),
        attendance: input.attendance,
        expectedVersion,
      });

      if (!updated) {
        throw AppError.conflict(
          'This consultation record was modified concurrently.',
          ERROR_CODES.VERSION_CONFLICT,
        );
      }

      const [prescription, previousVisits] = await Promise.all([
        repo.findPrescriptionByAppointmentId(String(updated._id)),
        repo.findPreviousCompletedVisits({
          doctorUserId,
          patientId: String(updated.patientId),
          excludeAppointmentId: String(updated._id),
        }),
      ]);

      return serializeConsultationDetail(updated, prescription, previousVisits);
    },

    async updateProgress(
      doctorUserId: string,
      appointmentId: string,
      input: UpdateProgressInput,
    ): Promise<OperatorConsultationDetailDto> {
      const apt = await requireOwnedDoctorAppointment(doctorUserId, appointmentId);
      const now = getNow();

      const expectedVersion = parseExpectedVersion(input.version);
      if (expectedVersion !== undefined && expectedVersion !== apt.version) {
        throw AppError.conflict(
          'This consultation record was modified concurrently. Please refresh and try again.',
          ERROR_CODES.VERSION_CONFLICT,
        );
      }

      if (input.consultationProgress === 'In-Progress') {
        if (apt.appointmentStatus !== 'Confirmed' || apt.paymentStatus !== 'Paid') {
          throw AppError.conflict(
            'Only confirmed, paid appointments can be started.',
            ERROR_CODES.INVALID_STATE_TRANSITION,
          );
        }
        if (apt.consultationProgress !== 'Pending') {
          throw AppError.conflict(
            `Consultation is already "${apt.consultationProgress}".`,
            ERROR_CODES.INVALID_STATE_TRANSITION,
          );
        }
        if (apt.attendance === 'Absent') {
          throw AppError.conflict(
            'Cannot start a consultation marked as Absent. Update attendance first.',
            ERROR_CODES.INVALID_STATE_TRANSITION,
          );
        }
      } else if (input.consultationProgress === 'Completed') {
        if (apt.consultationProgress !== 'In-Progress') {
          throw AppError.conflict(
            'Consultations must be started (In-Progress) before marking Completed.',
            ERROR_CODES.INVALID_STATE_TRANSITION,
          );
        }
      }

      const updated = await repo.updateAppointmentProgress({
        appointmentId: String(apt._id),
        consultationProgress: input.consultationProgress,
        markAppointmentCompleted: input.consultationProgress === 'Completed',
        timestamp: now,
        expectedVersion,
      });

      if (!updated) {
        throw AppError.conflict(
          'This consultation record was modified concurrently.',
          ERROR_CODES.VERSION_CONFLICT,
        );
      }

      const [prescription, previousVisits] = await Promise.all([
        repo.findPrescriptionByAppointmentId(String(updated._id)),
        repo.findPreviousCompletedVisits({
          doctorUserId,
          patientId: String(updated.patientId),
          excludeAppointmentId: String(updated._id),
        }),
      ]);

      return serializeConsultationDetail(updated, prescription, previousVisits);
    },

    // ── Digital Prescriptions ──

    async savePrescriptionDraft(
      doctorUserId: string,
      appointmentId: string,
      input: PrescriptionDraftInput,
    ): Promise<PrescriptionRecordDto> {
      const apt = await requireOwnedDoctorAppointment(doctorUserId, appointmentId);

      if (apt.paymentStatus !== 'Paid' || apt.appointmentStatus === 'Cancelled') {
        throw AppError.conflict(
          'Prescriptions can only be drafted for paid, non-cancelled consultations.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      const existing = await repo.findPrescriptionByAppointmentId(String(apt._id));
      if (existing?.status === 'issued') {
        throw AppError.conflict(
          'This digital prescription has already been issued and cannot be reverted to draft.',
          ERROR_CODES.PRESCRIPTION_ALREADY_ISSUED,
        );
      }

      const saved = await repo.upsertPrescription(String(apt._id), {
        appointmentId: String(apt._id),
        appointmentReference: apt.appointmentReference,
        prescriptionReference: existing?.prescriptionReference ?? generatePrescriptionReference(),
        status: 'draft',
        patientId: String(apt.patientId),
        patientName: apt.patientName,
        doctorId: String(apt.doctorId),
        doctorUserId: String(apt.doctorUserId),
        doctorName: apt.doctorName,
        doctorQualifications: apt.doctorQualifications ?? [],
        doctorRegistrationNumber: apt.doctorRegistrationNumber ?? null,
        departmentName: apt.departmentName,
        clinicName: apt.clinicName ?? null,
        consultationDate: toDate(apt.startAt),
        consultationMode: apt.consultationMode,
        clinicalAssessment: input.clinicalAssessment?.trim() || null,
        medicines: input.medicines,
        additionalInstructions: input.additionalInstructions?.trim() || null,
        followUpDate: input.followUpDate?.trim() || null,
        followUpInstructions: input.followUpInstructions?.trim() || null,
        issuedAt: null,
      });

      return serializePrescription(saved);
    },

    async issuePrescription(
      doctorUserId: string,
      appointmentId: string,
      input: IssuePrescriptionInput,
    ): Promise<PrescriptionRecordDto> {
      const apt = await requireOwnedDoctorAppointment(doctorUserId, appointmentId);
      const now = getNow();

      if (apt.paymentStatus !== 'Paid' || apt.appointmentStatus === 'Cancelled') {
        throw AppError.conflict(
          'Digital prescriptions can only be issued for paid, non-cancelled consultations.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      const existing = await repo.findPrescriptionByAppointmentId(String(apt._id));
      if (existing?.status === 'issued') {
        throw AppError.conflict(
          'A digital prescription has already been issued for this appointment.',
          ERROR_CODES.PRESCRIPTION_ALREADY_ISSUED,
        );
      }

      const issued = await repo.upsertPrescription(String(apt._id), {
        appointmentId: String(apt._id),
        appointmentReference: apt.appointmentReference,
        prescriptionReference: existing?.prescriptionReference ?? generatePrescriptionReference(),
        status: 'issued',
        patientId: String(apt.patientId),
        patientName: apt.patientName,
        doctorId: String(apt.doctorId),
        doctorUserId: String(apt.doctorUserId),
        doctorName: apt.doctorName,
        doctorQualifications: apt.doctorQualifications ?? [],
        doctorRegistrationNumber: apt.doctorRegistrationNumber ?? null,
        departmentName: apt.departmentName,
        clinicName: apt.clinicName ?? null,
        consultationDate: toDate(apt.startAt),
        consultationMode: apt.consultationMode,
        clinicalAssessment: input.clinicalAssessment?.trim() || null,
        medicines: input.medicines,
        additionalInstructions: input.additionalInstructions?.trim() || null,
        followUpDate: input.followUpDate?.trim() || null,
        followUpInstructions: input.followUpInstructions?.trim() || null,
        issuedAt: now,
      });

      await repo.markAppointmentPrescriptionIssued({
        appointmentId: String(apt._id),
        issuedAt: now,
      });

      return serializePrescription(issued);
    },

    async getPrescription(params: {
      callerUserId: string;
      callerRole: UserRole;
      appointmentId: string;
    }): Promise<PrescriptionRecordDto> {
      const { appointment, isDoctor } = await requireAssignedParticipant(
        params.callerUserId,
        params.callerRole,
        params.appointmentId,
      );

      const rx = await repo.findPrescriptionByAppointmentId(String(appointment._id));
      if (!rx || (!isDoctor && rx.status !== 'issued')) {
        throw AppError.notFound(
          'No digital prescription has been issued for this consultation yet.',
          ERROR_CODES.NOT_FOUND,
        );
      }

      return serializePrescription(rx);
    },

    async downloadPrescriptionPdf(params: {
      callerUserId: string;
      callerRole: UserRole;
      appointmentId: string;
    }): Promise<{ buffer: Buffer; filename: string }> {
      const dto = await this.getPrescription(params);
      if (dto.status !== 'issued') {
        throw AppError.conflict(
          'Issue the prescription before downloading the official PDF.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }
      const buffer = await generatePrescriptionPdfBuffer(dto);
      const safeRef = (dto.prescriptionReference || dto.appointmentReference).replace(
        /[^a-zA-Z0-9_-]/g,
        '',
      );
      return {
        buffer,
        filename: `CareSync-Prescription-${safeRef}.pdf`,
      };
    },

    // ── Consultation Notes & Private Attachments ──

    async saveConsultationNotes(
      doctorUserId: string,
      appointmentId: string,
      input: SaveConsultationNotesInput,
    ): Promise<ConsultationNotesTextDto> {
      const apt = await requireOwnedDoctorAppointment(doctorUserId, appointmentId);
      const now = getNow();

      if (apt.paymentStatus !== 'Paid' || apt.appointmentStatus === 'Cancelled') {
        throw AppError.conflict(
          'Consultation notes can only be saved for paid, non-cancelled appointments.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      const notes: EmbeddedClinicalNotes = {
        consultationSummary: input.consultationSummary.trim(),
        ...(input.clinicalObservations?.trim()
          ? { clinicalObservations: input.clinicalObservations.trim() }
          : {}),
        ...(input.patientInstructions?.trim()
          ? { patientInstructions: input.patientInstructions.trim() }
          : {}),
        ...(input.followUpNotes?.trim() ? { followUpNotes: input.followUpNotes.trim() } : {}),
        visibility: input.visibility,
        updatedAt: now,
      };

      await repo.updateAppointmentClinicalNotes({
        appointmentId: String(apt._id),
        clinicalNotes: notes,
        hasVisibleNotes: input.visibility === 'patient_visible',
      });

      return {
        appointmentId: String(apt._id),
        consultationSummary: notes.consultationSummary ?? '',
        ...(notes.clinicalObservations ? { clinicalObservations: notes.clinicalObservations } : {}),
        ...(notes.patientInstructions ? { patientInstructions: notes.patientInstructions } : {}),
        ...(notes.followUpNotes ? { followUpNotes: notes.followUpNotes } : {}),
        visibility: notes.visibility,
        updatedAt: now.toISOString(),
      };
    },

    async uploadConsultationAttachment(params: {
      doctorUserId: string;
      appointmentId: string;
      file: Express.Multer.File | undefined;
      summary?: string;
      visibility: ClinicalNoteVisibility;
    }): Promise<ConsultationNoteDocumentDto> {
      const apt = await requireOwnedDoctorAppointment(params.doctorUserId, params.appointmentId);
      const now = getNow();

      if (apt.paymentStatus !== 'Paid' || apt.appointmentStatus === 'Cancelled') {
        throw AppError.conflict(
          'Attachments can only be uploaded for paid, non-cancelled appointments.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      const validated = validateCredentialUploadFile(params.file);
      const { storageKey } = await storage.saveDocument({
        buffer: validated.buffer,
        mimeType: validated.mimeType,
      });

      const created = await repo.createAttachment({
        appointmentId: String(apt._id),
        patientId: String(apt.patientId),
        doctorId: String(apt.doctorId),
        doctorUserId: String(apt.doctorUserId),
        doctorName: apt.doctorName,
        displayName: validated.fileName,
        storageKey,
        mimeType: validated.mimeType,
        fileSize: validated.fileSize,
        summary: params.summary?.trim() || null,
        visibility: params.visibility,
        issuedAt: now,
      });

      if (params.visibility === 'patient_visible' && !apt.hasConsultationNotes) {
        await repo.updateAppointmentClinicalNotes({
          appointmentId: String(apt._id),
          clinicalNotes: apt.clinicalNotes ?? {
            consultationSummary: params.summary?.trim() || 'Consultation attachment added.',
            visibility: 'patient_visible',
            updatedAt: now,
          },
          hasVisibleNotes: true,
        });
      }

      return serializeAttachment(created, apt.appointmentStatus === 'Completed');
    },

    async deleteConsultationAttachment(
      doctorUserId: string,
      appointmentId: string,
      noteId: string,
    ): Promise<void> {
      const apt = await requireOwnedDoctorAppointment(doctorUserId, appointmentId);

      const doc = await repo.findAttachmentWithStorageKey(String(apt._id), noteId);
      if (!doc) {
        throw AppError.notFound('Consultation attachment not found.', ERROR_CODES.NOT_FOUND);
      }

      if (doc.visibility !== 'doctor_draft' || apt.appointmentStatus === 'Completed') {
        throw AppError.conflict(
          'Only draft attachments on active consultations can be deleted.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      await repo.deleteAttachment(String(apt._id), noteId);
      if (doc.storageKey) {
        await storage.deleteDocument(doc.storageKey).catch(() => undefined);
      }
    },

    async listConsultationNotes(params: {
      callerUserId: string;
      callerRole: UserRole;
      appointmentId: string;
    }): Promise<ConsultationNoteDocumentDto[]> {
      const { appointment, isDoctor } = await requireAssignedParticipant(
        params.callerUserId,
        params.callerRole,
        params.appointmentId,
      );

      const docs = await repo.findAttachmentsByAppointmentId(String(appointment._id));
      const isCompleted = appointment.appointmentStatus === 'Completed';

      // Strictly hide doctor_draft files from patients!
      const visible = isDoctor ? docs : docs.filter((d) => d.visibility === 'patient_visible');
      return visible.map((d) => serializeAttachment(d, isCompleted));
    },

    async downloadConsultationNote(params: {
      callerUserId: string;
      callerRole: UserRole;
      appointmentId: string;
      noteId: string;
    }): Promise<{ buffer: Buffer; mimeType: string; fileName: string; fileSize: number }> {
      const { appointment, isDoctor } = await requireAssignedParticipant(
        params.callerUserId,
        params.callerRole,
        params.appointmentId,
      );

      const doc = await repo.findAttachmentWithStorageKey(String(appointment._id), params.noteId);
      if (!doc || !doc.storageKey || (!isDoctor && doc.visibility !== 'patient_visible')) {
        throw AppError.notFound('Consultation note document not found.', ERROR_CODES.NOT_FOUND);
      }

      if (!SAFE_ATTACHMENT_MIMES.has(doc.mimeType)) {
        throw new AppError(
          415,
          'Unsupported document MIME type.',
          ERROR_CODES.UNSUPPORTED_DOCUMENT_TYPE,
        );
      }

      let buffer: Buffer;
      try {
        buffer = await storage.readDocument(doc.storageKey);
      } catch {
        throw AppError.notFound(
          'Consultation document binary not found in secure storage.',
          ERROR_CODES.NOT_FOUND,
        );
      }

      return {
        buffer,
        mimeType: doc.mimeType,
        fileName: doc.displayName,
        fileSize: buffer.byteLength,
      };
    },
  };
}

export const consultationService = createConsultationService();
