import mongoose from 'mongoose';

import { Appointment } from '../appointments/appointment.model.js';
import type { PublicDepartmentDto } from '../departments/department.interface.js';
import {
  createDepartmentService,
  type DepartmentServiceDependencies,
} from '../departments/department.service.js';
import type { PublicDoctorDto } from '../doctors/doctor.interface.js';
import { createDoctorService, type DoctorServiceDependencies } from '../doctors/doctor.service.js';
import { Review } from '../reviews/review.model.js';

export interface HomepageMetricsDto {
  completedConsultations: number;
  verifiedDoctors: number;
  activeDepartments: number;
  satisfactionPercentage: number | null;
  averageRating: number | null;
  ratingCount: number;
}

export interface PublicTestimonialDto {
  id: string;
  displayName: string;
  avatar: string | null;
  rating: number;
  comment: string;
  department: string | null;
  verifiedConsultation: boolean;
  createdAt: string | null;
}

export interface HomepageOverviewDto {
  metrics: HomepageMetricsDto;
  testimonials: PublicTestimonialDto[];
  featuredDoctors: PublicDoctorDto[];
  departments: PublicDepartmentDto[];
}

export interface HomepageMetricsProvider {
  getCompletedConsultationsCount(): Promise<number>;
  getPublicReviewStats(): Promise<{
    ratingCount: number;
    averageRating: number | null;
    satisfiedCount: number;
  }>;
  getPublicTestimonials(): Promise<PublicTestimonialDto[]>;
}

const defaultMetricsProvider: HomepageMetricsProvider = {
  async getCompletedConsultationsCount() {
    if (mongoose.connection.readyState !== 1) return 0;
    return Appointment.countDocuments({ appointmentStatus: 'Completed' });
  },
  async getPublicReviewStats() {
    if (mongoose.connection.readyState !== 1) {
      return { ratingCount: 0, averageRating: null, satisfiedCount: 0 };
    }
    const [stats] = await Review.aggregate<{
      ratingCount: number;
      averageRating: number;
      satisfiedCount: number;
    }>([
      { $match: { isPublic: true } },
      {
        $group: {
          _id: null,
          ratingCount: { $sum: 1 },
          averageRating: { $avg: '$rating' },
          satisfiedCount: { $sum: { $cond: [{ $gte: ['$rating', 4] }, 1, 0] } },
        },
      },
      { $project: { _id: 0, ratingCount: 1, averageRating: 1, satisfiedCount: 1 } },
    ]);

    return {
      ratingCount: stats?.ratingCount ?? 0,
      averageRating: stats?.ratingCount ? stats.averageRating : null,
      satisfiedCount: stats?.satisfiedCount ?? 0,
    };
  },
  async getPublicTestimonials() {
    if (mongoose.connection.readyState !== 1) return [];
    const docs = await Review.find({ isPublic: true, comment: { $ne: '' } })
      .select(
        'patientName patientAvatar rating comment departmentName isVerifiedConsultation createdAt',
      )
      .sort({ rating: -1, createdAt: -1 })
      .limit(6)
      .lean();

    return docs.map((d) => ({
      id: d._id.toString(),
      displayName: d.patientName,
      avatar: d.patientAvatar ?? null,
      rating: d.rating,
      comment: d.comment,
      department: d.departmentName ?? null,
      verifiedConsultation: Boolean(d.isVerifiedConsultation),
      createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : null,
    }));
  },
};

export interface HomeServiceDependencies {
  doctorServiceDeps?: DoctorServiceDependencies;
  departmentServiceDeps?: DepartmentServiceDependencies;
  metricsProvider?: HomepageMetricsProvider;
}

export function createHomeService(deps: HomeServiceDependencies = {}) {
  const doctorService = createDoctorService(deps.doctorServiceDeps);
  const departmentService = createDepartmentService(deps.departmentServiceDeps);
  const metricsProvider = deps.metricsProvider ?? defaultMetricsProvider;

  return {
    async getHomepageOverview(): Promise<HomepageOverviewDto> {
      const [
        featuredDoctors,
        departments,
        allVerifiedResult,
        completedConsultations,
        reviewStats,
        testimonials,
      ] = await Promise.all([
        doctorService.getFeaturedDoctors(4),
        departmentService.getPublicDepartments(),
        doctorService.getFeaturedDoctors(1000),
        metricsProvider.getCompletedConsultationsCount(),
        metricsProvider.getPublicReviewStats(),
        metricsProvider.getPublicTestimonials(),
      ]);

      // Contract rule: never fabricate satisfactionPercentage or averageRating when ratingCount === 0
      const ratingCount = Math.max(0, Math.floor(reviewStats.ratingCount));
      const averageRating =
        ratingCount > 0 && reviewStats.averageRating !== null
          ? Math.round(reviewStats.averageRating * 10) / 10
          : null;
      const satisfactionPercentage =
        ratingCount > 0 ? Math.round((reviewStats.satisfiedCount / ratingCount) * 1000) / 10 : null;

      return {
        metrics: {
          completedConsultations: Math.max(0, Math.floor(completedConsultations)),
          verifiedDoctors: allVerifiedResult.length,
          activeDepartments: departments.length,
          satisfactionPercentage,
          averageRating,
          ratingCount,
        },
        testimonials,
        featuredDoctors,
        departments,
      };
    },
  };
}
