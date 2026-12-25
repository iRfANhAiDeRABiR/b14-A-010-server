import { Types } from 'mongoose';

import { ERROR_CODES, type ConsultationMode } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { Appointment } from '../appointments/appointment.model.js';
import type { StoredAppointmentRecord } from '../appointments/appointment.service.js';
import { DoctorProfile } from '../operator/operator.model.js';
import { Review } from './review.model.js';
import type { CreateReviewInput, DoctorReviewsQueryInput } from './review.validation.js';

export interface StoredPatientReview {
  _id: { toString(): string } | string;
  appointmentId: { toString(): string } | string;
  doctorId: { toString(): string } | string;
  patientId: { toString(): string } | string;
  patientName: string;
  patientAvatar?: string | null;
  departmentName?: string | null;
  consultationMode?: ConsultationMode;
  rating: number;
  comment: string;
  isPublic: boolean;
  isVerifiedConsultation: boolean;
  createdAt: Date | string;
}

export interface CreatedReviewDto {
  id: string;
  appointmentId: string;
  doctorId: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface PublicDoctorReviewItemDto {
  id: string;
  patientName: string;
  patientAvatar: string | null;
  rating: number;
  comment: string;
  createdAt: string;
  isVerifiedConsultation: boolean;
}

export interface DoctorReviewSummaryDto {
  averageRating: number | null;
  totalReviews: number;
  distribution: Array<{ stars: 1 | 2 | 3 | 4 | 5; count: number; percentage: number }>;
}

export interface ReviewRepository {
  findAppointmentById(appointmentId: string): Promise<StoredAppointmentRecord | null>;
  findReviewByAppointmentId(appointmentId: string): Promise<StoredPatientReview | null>;
  createReview(
    payload: Omit<StoredPatientReview, '_id' | 'createdAt'>,
  ): Promise<StoredPatientReview>;
  markAppointmentReviewed(appointmentId: string): Promise<void>;
  findPublicReviewsByDoctor(doctorId: string): Promise<StoredPatientReview[]>;
  updateDoctorRatingSummary(
    doctorId: string,
    stats: { averageRating: number | null; totalReviews: number },
  ): Promise<void>;
}

const mongooseReviewRepo: ReviewRepository = {
  async findAppointmentById(appointmentId) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    return Appointment.findById(appointmentId).lean<StoredAppointmentRecord | null>();
  },

  async findReviewByAppointmentId(appointmentId) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    return Review.findOne({
      appointmentId: new Types.ObjectId(appointmentId),
    }).lean<StoredPatientReview | null>();
  },

  async createReview(payload) {
    const created = await Review.create({
      ...payload,
      appointmentId: new Types.ObjectId(payload.appointmentId.toString()),
      doctorId: new Types.ObjectId(payload.doctorId.toString()),
      patientId: new Types.ObjectId(payload.patientId.toString()),
    });
    return created.toObject() as unknown as StoredPatientReview;
  },

  async markAppointmentReviewed(appointmentId) {
    if (!Types.ObjectId.isValid(appointmentId)) return;
    await Appointment.updateOne(
      { _id: new Types.ObjectId(appointmentId) },
      { $set: { hasReview: true } },
    );
  },

  async findPublicReviewsByDoctor(doctorId) {
    if (!Types.ObjectId.isValid(doctorId)) return [];
    return Review.find({
      doctorId: new Types.ObjectId(doctorId),
      isPublic: true,
    })
      .sort({ createdAt: -1 })
      .lean<StoredPatientReview[]>();
  },

  async updateDoctorRatingSummary(doctorId, stats) {
    if (!Types.ObjectId.isValid(doctorId)) return;
    await DoctorProfile.updateOne(
      { _id: new Types.ObjectId(doctorId) },
      { $set: { averageRating: stats.averageRating, totalReviews: stats.totalReviews } },
    );
  },
};

function anonymizePatientDisplayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || 'Verified Patient';
  const lastInitial = parts[parts.length - 1]![0]?.toUpperCase() ?? '';
  return `${parts[0]} ${lastInitial}.`;
}

function computeSummary(reviews: StoredPatientReview[]): DoctorReviewSummaryDto {
  const totalReviews = reviews.length;
  const averageRating =
    totalReviews > 0
      ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / totalReviews) * 10) / 10
      : null;

  const distribution = ([5, 4, 3, 2, 1] as const).map((stars) => {
    const count = reviews.filter((r) => r.rating === stars).length;
    const percentage = totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0;
    return { stars, count, percentage };
  });

  return { averageRating, totalReviews, distribution };
}

export interface ReviewServiceDependencies {
  repo?: ReviewRepository;
}

export function createReviewService(deps: ReviewServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseReviewRepo;

  return {
    async submitAppointmentReview(params: {
      patientUserId: string;
      appointmentId: string;
      input: CreateReviewInput;
    }): Promise<CreatedReviewDto> {
      const appointment = await repo.findAppointmentById(params.appointmentId);
      if (!appointment) {
        throw AppError.notFound('Appointment not found.', ERROR_CODES.NOT_FOUND);
      }
      if (String(appointment.patientId) !== params.patientUserId) {
        throw AppError.forbidden('You can only submit reviews for your own consultations.');
      }
      if (appointment.appointmentStatus !== 'Completed') {
        throw AppError.conflict(
          'Reviews can only be submitted after your consultation has been completed.',
          ERROR_CODES.INVALID_STATE_TRANSITION,
        );
      }

      const existing = await repo.findReviewByAppointmentId(String(appointment._id));
      if (existing || appointment.hasReview) {
        throw AppError.conflict(
          'A review has already been submitted for this appointment.',
          ERROR_CODES.DUPLICATE_RESOURCE,
        );
      }

      const created = await repo.createReview({
        appointmentId: String(appointment._id),
        doctorId: String(appointment.doctorId),
        patientId: String(appointment.patientId),
        patientName: anonymizePatientDisplayName(appointment.patientName),
        patientAvatar: appointment.patientProfileImage ?? null,
        departmentName: appointment.departmentName,
        consultationMode: appointment.consultationMode,
        rating: params.input.rating,
        comment: params.input.comment.trim(),
        isPublic: true,
        isVerifiedConsultation: true,
      });

      await repo.markAppointmentReviewed(String(appointment._id));

      // Recompute authoritative doctor rating stats immediately
      const allDoctorReviews = await repo.findPublicReviewsByDoctor(String(appointment.doctorId));
      const summary = computeSummary(allDoctorReviews);
      await repo.updateDoctorRatingSummary(String(appointment.doctorId), {
        averageRating: summary.averageRating,
        totalReviews: summary.totalReviews,
      });

      return {
        id: String(created._id),
        appointmentId: String(created.appointmentId),
        doctorId: String(created.doctorId),
        rating: created.rating,
        comment: created.comment,
        createdAt:
          created.createdAt instanceof Date
            ? created.createdAt.toISOString()
            : String(created.createdAt),
      };
    },

    async listDoctorReviews(
      doctorId: string,
      query: DoctorReviewsQueryInput,
    ): Promise<{
      data: PublicDoctorReviewItemDto[];
      meta: PaginationMeta;
      summary: DoctorReviewSummaryDto;
    }> {
      const all = await repo.findPublicReviewsByDoctor(doctorId);
      const summary = computeSummary(all);

      const sorted = [...all].sort((a, b) => {
        const aTime = new Date(a.createdAt).getTime();
        const bTime = new Date(b.createdAt).getTime();
        if (query.sort === 'highest') return b.rating - a.rating || bTime - aTime;
        if (query.sort === 'lowest') return a.rating - b.rating || bTime - aTime;
        return bTime - aTime;
      });

      const total = sorted.length;
      const start = (query.page - 1) * query.limit;
      const pageItems = sorted.slice(start, start + query.limit);

      return {
        data: pageItems.map((r) => ({
          id: String(r._id),
          patientName: r.patientName,
          patientAvatar: r.patientAvatar ?? null,
          rating: r.rating,
          comment: r.comment,
          createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
          isVerifiedConsultation: Boolean(r.isVerifiedConsultation),
        })),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
        summary,
      };
    },
  };
}
