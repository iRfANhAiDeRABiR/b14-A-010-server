import { Types } from 'mongoose';

import {
  APPOINTMENT_STATUSES,
  CONSULTATION_MODES,
  DOMAIN_CONVENTIONS,
  ERROR_CODES,
  type AppointmentStatus,
  type ConsultationMode,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { formatUtcToDhakaDate, parseDhakaDateBounds } from '../../utils/dhakaTime.js';
import { Appointment } from '../appointments/appointment.model.js';
import {
  serializeAppointmentRecord,
  type StoredAppointmentRecord,
} from '../appointments/appointment.service.js';
import { Department } from '../departments/department.model.js';
import { DoctorProfile } from '../operator/operator.model.js';
import { Payment } from '../payments/payment.model.js';
import type { StoredPaymentRecord } from '../payments/payment.service.js';
import { Review } from '../reviews/review.model.js';
import { SavedSpecialist } from '../savedSpecialists/savedSpecialist.model.js';
import { SupportTicket } from '../support/support.model.js';
import { ACCOUNT_STATUS, DOCTOR_APPLICATION_STATUS, USER_ROLE } from '../users/user.constants.js';
import { User } from '../users/user.model.js';
import type {
  AdminAnalyticsDataDto,
  AdminTopSpecialtyDto,
  AnalyticsGroupBy,
  MonthlyAppointmentVolumePointDto,
  MonthlyEarningsBreakdownRowDto,
  MonthlyRevenuePointDto,
  OperatorAnalyticsDataDto,
  OperatorFeedbackItemDto,
  PatientAnalyticsDataDto,
} from './analytics.interface.js';
import type {
  AdminAnalyticsQueryInput,
  OperatorAnalyticsQueryInput,
} from './analytics.validation.js';

export interface StoredReviewRecord {
  _id: { toString(): string } | string;
  doctorId: { toString(): string } | string;
  patientName: string;
  patientAvatar?: string | null;
  consultationMode?: ConsultationMode;
  rating: number;
  comment?: string | null;
  isPublic: boolean;
  createdAt: Date | string;
}

export interface AnalyticsDateRange {
  startUtc: Date | null;
  endUtc: Date | null;
}

export interface AnalyticsRepository {
  resolveDoctorProfileId(doctorUserId: string): Promise<string | null>;

  // Operator pipelines (separate focused collections — never flat one-to-many join!)
  aggregateOperatorVerifiedRevenue(params: {
    doctorId: string;
    range: AnalyticsDateRange;
    groupBy: AnalyticsGroupBy;
  }): Promise<MonthlyRevenuePointDto[]>;
  aggregateOperatorAppointmentVolume(params: {
    doctorId: string;
    range: AnalyticsDateRange;
    groupBy: AnalyticsGroupBy;
  }): Promise<MonthlyAppointmentVolumePointDto[]>;
  aggregateOperatorStatusDistribution(params: {
    doctorId: string;
    range: AnalyticsDateRange;
  }): Promise<Array<{ status: AppointmentStatus; count: number }>>;
  aggregateOperatorModeDistribution(params: {
    doctorId: string;
    range: AnalyticsDateRange;
  }): Promise<Array<{ mode: ConsultationMode; count: number }>>;
  aggregateOperatorRatingStats(params: { doctorId: string; range: AnalyticsDateRange }): Promise<{
    averageRating: number | null;
    totalReviews: number;
    distribution: Array<{ rating: 1 | 2 | 3 | 4 | 5; count: number }>;
    recentFeedback: OperatorFeedbackItemDto[];
    monthlyRatings: Array<{
      year: number;
      month: number;
      averageRating: number;
      reviewCount: number;
    }>;
  }>;

  // Patient pipelines
  aggregatePatientTotalPaid(patientUserId: string): Promise<number>;
  findPatientAppointments(patientUserId: string): Promise<StoredAppointmentRecord[]>;
  countPatientSavedSpecialists(patientUserId: string): Promise<number>;

  // Admin pipelines
  aggregateAdminVerifiedRevenue(params: {
    range: AnalyticsDateRange;
    interval: AnalyticsGroupBy;
    timezone: string;
  }): Promise<{
    totalRevenue: number;
    trend: Array<{ period: string; label: string; revenue: number; verifiedPayments: number }>;
  }>;
  aggregateAdminAppointments(params: {
    range: AnalyticsDateRange;
    interval: AnalyticsGroupBy;
    timezone: string;
  }): Promise<{
    activeAppointments: number;
    statusDistribution: Array<{ status: AppointmentStatus; count: number; percentage: number }>;
    trend: Array<{
      period: string;
      label: string;
      pending: number;
      confirmed: number;
      completed: number;
      cancelled: number;
      totalAppointments: number;
    }>;
    topSpecialties: AdminTopSpecialtyDto[];
  }>;
  aggregateAdminUserGrowth(params: {
    range: AnalyticsDateRange;
    interval: AnalyticsGroupBy;
    timezone: string;
  }): Promise<{
    totalUsers: number;
    suspendedUsers: number;
    userGrowth: Array<{
      period: string;
      label: string;
      newUsers: number;
      newPatients: number;
      newOperators: number;
    }>;
  }>;
  getAdminOperationalCounts(): Promise<{
    totalDoctors: number;
    pendingDoctorApplications: number;
    activeDepartments: number;
    unresolvedTickets: number;
  }>;
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function formatBucketLabel(year: number, month: number, day?: number): string {
  const monthLabel = MONTH_SHORT_NAMES[Math.max(0, Math.min(11, month - 1))] ?? 'Jan';
  if (typeof day === 'number') {
    return `${monthLabel} ${day}, ${year}`;
  }
  return `${monthLabel} ${year}`;
}

export function formatPeriodKey(year: number, month: number, day?: number): string {
  const mm = String(month).padStart(2, '0');
  if (typeof day === 'number') {
    return `${year}-${mm}-${String(day).padStart(2, '0')}`;
  }
  return `${year}-${mm}`;
}

function buildDateFilter(range: AnalyticsDateRange): Record<string, Date> | undefined {
  const filter: Record<string, Date> = {};
  if (range.startUtc) filter.$gte = range.startUtc;
  if (range.endUtc) filter.$lte = range.endUtc;
  return Object.keys(filter).length > 0 ? filter : undefined;
}

function buildGroupIdExpression(
  dateField: string,
  groupBy: AnalyticsGroupBy,
  timezone: string = DOMAIN_CONVENTIONS.TIMEZONE,
): Record<string, unknown> {
  if (groupBy === 'day') {
    return {
      year: { $year: { date: `$${dateField}`, timezone } },
      month: { $month: { date: `$${dateField}`, timezone } },
      day: { $dayOfMonth: { date: `$${dateField}`, timezone } },
    };
  }
  return {
    year: { $year: { date: `$${dateField}`, timezone } },
    month: { $month: { date: `$${dateField}`, timezone } },
  };
}

export const mongooseAnalyticsRepo: AnalyticsRepository = {
  async resolveDoctorProfileId(doctorUserId) {
    if (!Types.ObjectId.isValid(doctorUserId)) return null;
    const profile = await DoctorProfile.findOne({ userId: doctorUserId })
      .select('_id')
      .lean<{ _id: Types.ObjectId } | null>();
    return profile ? profile._id.toString() : null;
  },

  // Pipeline 01 — Verified Revenue ($match -> $group -> $sort -> $project)
  async aggregateOperatorVerifiedRevenue({ doctorId, range, groupBy }) {
    const match: Record<string, unknown> = {
      doctorId: new Types.ObjectId(doctorId),
      paymentStatus: 'Paid',
      gatewayStatus: 'SUCCESS',
    };
    const dateCond = buildDateFilter(range);
    if (dateCond) match.paidAt = dateCond;

    const rows = await Payment.aggregate<{
      year: number;
      month: number;
      day?: number;
      revenue: number;
      paidTransactions: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: buildGroupIdExpression('paidAt', groupBy),
          revenue: { $sum: { $cond: [{ $gt: ['$totalPaid', 0] }, '$totalPaid', '$amount'] } },
          paidTransactions: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          ...(groupBy === 'day' ? { day: '$_id.day' } : {}),
          revenue: 1,
          paidTransactions: 1,
        },
      },
    ]);

    return rows.map((r) => ({
      ...r,
      label: formatBucketLabel(r.year, r.month, r.day),
    }));
  },

  // Pipeline 02 — Appointment Volume ($match -> $group -> $sort -> $project)
  async aggregateOperatorAppointmentVolume({ doctorId, range, groupBy }) {
    const match: Record<string, unknown> = { doctorId: new Types.ObjectId(doctorId) };
    const dateCond = buildDateFilter(range);
    if (dateCond) match.startAt = dateCond;

    const rows = await Appointment.aggregate<{
      year: number;
      month: number;
      day?: number;
      totalAppointments: number;
      completedAppointments: number;
      cancelledAppointments: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: buildGroupIdExpression('startAt', groupBy),
          totalAppointments: { $sum: 1 },
          completedAppointments: {
            $sum: { $cond: [{ $eq: ['$appointmentStatus', 'Completed'] }, 1, 0] },
          },
          cancelledAppointments: {
            $sum: { $cond: [{ $eq: ['$appointmentStatus', 'Cancelled'] }, 1, 0] },
          },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          ...(groupBy === 'day' ? { day: '$_id.day' } : {}),
          totalAppointments: 1,
          completedAppointments: 1,
          cancelledAppointments: 1,
        },
      },
    ]);

    return rows.map((r) => ({
      ...r,
      label: formatBucketLabel(r.year, r.month, r.day),
    }));
  },

  // Pipeline 04 — Status Distribution ($match -> $group -> $project)
  async aggregateOperatorStatusDistribution({ doctorId, range }) {
    const match: Record<string, unknown> = { doctorId: new Types.ObjectId(doctorId) };
    const dateCond = buildDateFilter(range);
    if (dateCond) match.startAt = dateCond;

    const rows = await Appointment.aggregate<{ status: AppointmentStatus; count: number }>([
      { $match: match },
      { $group: { _id: '$appointmentStatus', count: { $sum: 1 } } },
      { $project: { _id: 0, status: '$_id', count: 1 } },
    ]);

    const map = new Map(rows.map((r) => [r.status, r.count]));
    return APPOINTMENT_STATUSES.map((status) => ({ status, count: map.get(status) ?? 0 }));
  },

  // Pipeline 05 — Mode Distribution ($match -> $group -> $project)
  async aggregateOperatorModeDistribution({ doctorId, range }) {
    const match: Record<string, unknown> = {
      doctorId: new Types.ObjectId(doctorId),
      appointmentStatus: { $ne: 'Cancelled' },
    };
    const dateCond = buildDateFilter(range);
    if (dateCond) match.startAt = dateCond;

    const rows = await Appointment.aggregate<{ mode: ConsultationMode; count: number }>([
      { $match: match },
      { $group: { _id: '$consultationMode', count: { $sum: 1 } } },
      { $project: { _id: 0, mode: '$_id', count: 1 } },
    ]);

    const map = new Map(rows.map((r) => [r.mode, r.count]));
    return CONSULTATION_MODES.map((mode) => ({ mode, count: map.get(mode) ?? 0 }));
  },

  // Pipeline 03 — Patient Feedback & Rating Distribution ($match -> $group -> $project)
  async aggregateOperatorRatingStats({ doctorId, range }) {
    const match: Record<string, unknown> = {
      doctorId: new Types.ObjectId(doctorId),
      isPublic: true,
    };
    const dateCond = buildDateFilter(range);
    if (dateCond) match.createdAt = dateCond;

    const [summaryRows, starRows, monthlyRows, recentDocs] = await Promise.all([
      Review.aggregate<{ avgRating: number; totalReviews: number }>([
        { $match: match },
        { $group: { _id: null, avgRating: { $avg: '$rating' }, totalReviews: { $sum: 1 } } },
        { $project: { _id: 0, avgRating: 1, totalReviews: 1 } },
      ]),
      Review.aggregate<{ rating: number; count: number }>([
        { $match: match },
        { $group: { _id: '$rating', count: { $sum: 1 } } },
        { $project: { _id: 0, rating: '$_id', count: 1 } },
      ]),
      Review.aggregate<{ year: number; month: number; avgRating: number; reviewCount: number }>([
        { $match: match },
        {
          $group: {
            _id: buildGroupIdExpression('createdAt', 'month'),
            avgRating: { $avg: '$rating' },
            reviewCount: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1 } },
        {
          $project: {
            _id: 0,
            year: '$_id.year',
            month: '$_id.month',
            avgRating: 1,
            reviewCount: 1,
          },
        },
      ]),
      Review.find(match)
        .select('patientName patientAvatar rating comment consultationMode createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean<StoredReviewRecord[]>(),
    ]);

    const totalReviews = summaryRows[0]?.totalReviews ?? 0;
    const averageRating =
      totalReviews > 0 && typeof summaryRows[0]?.avgRating === 'number'
        ? Math.round(summaryRows[0].avgRating * 10) / 10
        : null;

    const starMap = new Map(starRows.map((s) => [s.rating, s.count]));
    const distribution = ([5, 4, 3, 2, 1] as const).map((rating) => ({
      rating,
      count: starMap.get(rating) ?? 0,
    }));

    return {
      averageRating,
      totalReviews,
      distribution,
      recentFeedback: recentDocs.map((r) => ({
        id: String(r._id),
        patientName: r.patientName,
        patientImage: r.patientAvatar ?? null,
        rating: r.rating,
        comment: r.comment ?? null,
        reviewedAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
        consultationMode: r.consultationMode,
      })),
      monthlyRatings: monthlyRows.map((m) => ({
        year: m.year,
        month: m.month,
        averageRating: Math.round(m.avgRating * 10) / 10,
        reviewCount: m.reviewCount,
      })),
    };
  },

  async aggregatePatientTotalPaid(patientUserId) {
    if (!Types.ObjectId.isValid(patientUserId)) return 0;
    const rows = await Payment.aggregate<{ total: number }>([
      {
        $match: {
          patientId: new Types.ObjectId(patientUserId),
          paymentStatus: 'Paid',
          gatewayStatus: 'SUCCESS',
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: { $cond: [{ $gt: ['$totalPaid', 0] }, '$totalPaid', '$amount'] } },
        },
      },
      { $project: { _id: 0, total: 1 } },
    ]);
    return rows[0]?.total ?? 0;
  },

  async findPatientAppointments(patientUserId) {
    if (!Types.ObjectId.isValid(patientUserId)) return [];
    return Appointment.find({ patientId: new Types.ObjectId(patientUserId) })
      .sort({ startAt: 1 })
      .lean<StoredAppointmentRecord[]>();
  },

  async countPatientSavedSpecialists(patientUserId) {
    if (!Types.ObjectId.isValid(patientUserId)) return 0;
    return SavedSpecialist.countDocuments({ patientId: new Types.ObjectId(patientUserId) });
  },

  async aggregateAdminVerifiedRevenue({ range, interval, timezone }) {
    const match: Record<string, unknown> = {
      paymentStatus: 'Paid',
      gatewayStatus: 'SUCCESS',
    };
    const dateCond = buildDateFilter(range);
    if (dateCond) match.paidAt = dateCond;

    const rows = await Payment.aggregate<{
      year: number;
      month: number;
      day?: number;
      revenue: number;
      verifiedPayments: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: buildGroupIdExpression('paidAt', interval, timezone),
          revenue: { $sum: { $cond: [{ $gt: ['$totalPaid', 0] }, '$totalPaid', '$amount'] } },
          verifiedPayments: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          ...(interval === 'day' ? { day: '$_id.day' } : {}),
          revenue: 1,
          verifiedPayments: 1,
        },
      },
    ]);

    const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);
    return {
      totalRevenue,
      trend: rows.map((r) => ({
        period: formatPeriodKey(r.year, r.month, r.day),
        label: formatBucketLabel(r.year, r.month, r.day),
        revenue: r.revenue,
        verifiedPayments: r.verifiedPayments,
      })),
    };
  },

  async aggregateAdminAppointments({ range, interval, timezone }) {
    const match: Record<string, unknown> = {};
    const dateCond = buildDateFilter(range);
    if (dateCond) match.startAt = dateCond;

    const [activeAppointments, statusRows, trendRows, specialtyRows] = await Promise.all([
      Appointment.countDocuments({ appointmentStatus: { $in: ['Pending', 'Confirmed'] } }),
      Appointment.aggregate<{ status: AppointmentStatus; count: number }>([
        { $match: match },
        { $group: { _id: '$appointmentStatus', count: { $sum: 1 } } },
        { $project: { _id: 0, status: '$_id', count: 1 } },
      ]),
      Appointment.aggregate<{
        year: number;
        month: number;
        day?: number;
        pending: number;
        confirmed: number;
        completed: number;
        cancelled: number;
        totalAppointments: number;
      }>([
        { $match: match },
        {
          $group: {
            _id: buildGroupIdExpression('startAt', interval, timezone),
            pending: { $sum: { $cond: [{ $eq: ['$appointmentStatus', 'Pending'] }, 1, 0] } },
            confirmed: { $sum: { $cond: [{ $eq: ['$appointmentStatus', 'Confirmed'] }, 1, 0] } },
            completed: { $sum: { $cond: [{ $eq: ['$appointmentStatus', 'Completed'] }, 1, 0] } },
            cancelled: { $sum: { $cond: [{ $eq: ['$appointmentStatus', 'Cancelled'] }, 1, 0] } },
            totalAppointments: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
        {
          $project: {
            _id: 0,
            year: '$_id.year',
            month: '$_id.month',
            ...(interval === 'day' ? { day: '$_id.day' } : {}),
            pending: 1,
            confirmed: 1,
            completed: 1,
            cancelled: 1,
            totalAppointments: 1,
          },
        },
      ]),
      Appointment.aggregate<{
        departmentId: string | null;
        slug: string | null;
        name: string;
        appointmentCount: number;
      }>([
        { $match: { ...match, appointmentStatus: { $ne: 'Cancelled' } } },
        {
          $group: {
            _id: '$departmentName',
            departmentId: { $first: '$departmentId' },
            slug: { $first: '$departmentSlug' },
            appointmentCount: { $sum: 1 },
          },
        },
        { $sort: { appointmentCount: -1, _id: 1 } },
        { $limit: 8 },
        {
          $project: {
            _id: 0,
            name: '$_id',
            departmentId: 1,
            slug: 1,
            appointmentCount: 1,
          },
        },
      ]),
    ]);

    const statusMap = new Map(statusRows.map((r) => [r.status, r.count]));
    const totalFiltered = statusRows.reduce((acc, r) => acc + r.count, 0);
    const statusDistribution = APPOINTMENT_STATUSES.map((status) => {
      const count = statusMap.get(status) ?? 0;
      const percentage = totalFiltered > 0 ? Math.round((count / totalFiltered) * 1000) / 10 : 0;
      return { status, count, percentage };
    });

    const totalSpecialtyBookings = specialtyRows.reduce((acc, s) => acc + s.appointmentCount, 0);
    const topSpecialties: AdminTopSpecialtyDto[] = specialtyRows.map((s) => ({
      departmentId: s.departmentId ?? null,
      slug: s.slug ?? null,
      name: s.name,
      appointmentCount: s.appointmentCount,
      percentage:
        totalSpecialtyBookings > 0
          ? Math.round((s.appointmentCount / totalSpecialtyBookings) * 1000) / 10
          : 0,
    }));

    return {
      activeAppointments,
      statusDistribution,
      trend: trendRows.map((r) => ({
        period: formatPeriodKey(r.year, r.month, r.day),
        label: formatBucketLabel(r.year, r.month, r.day),
        pending: r.pending,
        confirmed: r.confirmed,
        completed: r.completed,
        cancelled: r.cancelled,
        totalAppointments: r.totalAppointments,
      })),
      topSpecialties,
    };
  },

  async aggregateAdminUserGrowth({ range, interval, timezone }) {
    const match: Record<string, unknown> = {};
    const dateCond = buildDateFilter(range);
    if (dateCond) match.createdAt = dateCond;

    const [totalUsers, suspendedUsers, growthRows] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ accountStatus: ACCOUNT_STATUS.SUSPENDED }),
      User.aggregate<{
        year: number;
        month: number;
        day?: number;
        newUsers: number;
        newPatients: number;
        newOperators: number;
      }>([
        { $match: match },
        {
          $group: {
            _id: buildGroupIdExpression('createdAt', interval, timezone),
            newUsers: { $sum: 1 },
            newPatients: { $sum: { $cond: [{ $eq: ['$role', USER_ROLE.PATIENT] }, 1, 0] } },
            newOperators: { $sum: { $cond: [{ $eq: ['$role', USER_ROLE.OPERATOR] }, 1, 0] } },
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
        {
          $project: {
            _id: 0,
            year: '$_id.year',
            month: '$_id.month',
            ...(interval === 'day' ? { day: '$_id.day' } : {}),
            newUsers: 1,
            newPatients: 1,
            newOperators: 1,
          },
        },
      ]),
    ]);

    return {
      totalUsers,
      suspendedUsers,
      userGrowth: growthRows.map((r) => ({
        period: formatPeriodKey(r.year, r.month, r.day),
        label: formatBucketLabel(r.year, r.month, r.day),
        newUsers: r.newUsers,
        newPatients: r.newPatients,
        newOperators: r.newOperators,
      })),
    };
  },

  async getAdminOperationalCounts() {
    const [totalDoctors, pendingDoctorApplications, activeDepartments, unresolvedTickets] =
      await Promise.all([
        DoctorProfile.countDocuments({ applicationStatus: DOCTOR_APPLICATION_STATUS.APPROVED }),
        DoctorProfile.countDocuments({ applicationStatus: DOCTOR_APPLICATION_STATUS.PENDING }),
        Department.countDocuments({ isActive: true }),
        SupportTicket.countDocuments({ status: { $in: ['Open', 'In Progress'] } }),
      ]);

    return {
      totalDoctors,
      pendingDoctorApplications,
      activeDepartments,
      unresolvedTickets,
    };
  },
};

function resolveDateRange(dateFrom?: string, dateTo?: string): AnalyticsDateRange {
  const startUtc = dateFrom ? parseDhakaDateBounds(dateFrom).startUtc : null;
  const endUtc = dateTo ? parseDhakaDateBounds(dateTo).endUtc : null;
  if (startUtc && endUtc && startUtc.getTime() > endUtc.getTime()) {
    throw AppError.badRequest('Start date cannot be after end date.', ERROR_CODES.VALIDATION_ERROR);
  }
  return { startUtc, endUtc };
}

function buildPreviousDateRange(range: AnalyticsDateRange): AnalyticsDateRange | null {
  if (!range.startUtc || !range.endUtc) return null;
  const spanMs = range.endUtc.getTime() - range.startUtc.getTime() + 1;
  return {
    startUtc: new Date(range.startUtc.getTime() - spanMs),
    endUtc: new Date(range.startUtc.getTime() - 1),
  };
}

export interface AnalyticsServiceDependencies {
  repo?: AnalyticsRepository;
  getNow?: () => Date;
}

export function createAnalyticsService(deps: AnalyticsServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseAnalyticsRepo;
  const getNow = deps.getNow ?? (() => new Date());

  return {
    async getOperatorAnalytics(
      doctorUserId: string,
      query: OperatorAnalyticsQueryInput,
    ): Promise<OperatorAnalyticsDataDto> {
      const doctorId = await repo.resolveDoctorProfileId(doctorUserId);
      if (!doctorId) {
        throw new AppError(
          403,
          'Approved specialist profile is required to view analytics.',
          ERROR_CODES.OPERATOR_NOT_APPROVED,
        );
      }

      const range = resolveDateRange(query.dateFrom, query.dateTo);
      const previousRange = buildPreviousDateRange(range);

      const [monthlyRevenue, monthlyAppointments, statusDist, modeDist, ratingStats] =
        await Promise.all([
          repo.aggregateOperatorVerifiedRevenue({ doctorId, range, groupBy: query.groupBy }),
          repo.aggregateOperatorAppointmentVolume({ doctorId, range, groupBy: query.groupBy }),
          repo.aggregateOperatorStatusDistribution({ doctorId, range }),
          repo.aggregateOperatorModeDistribution({ doctorId, range }),
          repo.aggregateOperatorRatingStats({ doctorId, range }),
        ]);

      const totalRevenue = monthlyRevenue.reduce((sum, p) => sum + p.revenue, 0);
      const paidTransactions = monthlyRevenue.reduce((sum, p) => sum + p.paidTransactions, 0);
      const statusCountMap = new Map(statusDist.map((s) => [s.status, s.count]));
      const completedAppointments = statusCountMap.get('Completed') ?? 0;
      const confirmedAppointments = statusCountMap.get('Confirmed') ?? 0;
      const pendingAppointments = statusCountMap.get('Pending') ?? 0;
      const cancelledAppointments = statusCountMap.get('Cancelled') ?? 0;
      const totalAppointments =
        completedAppointments + confirmedAppointments + pendingAppointments + cancelledAppointments;

      // Merge monthly breakdown table across revenue, appointments, and ratings
      const breakdownMap = new Map<string, MonthlyEarningsBreakdownRowDto>();
      const ensureMonthRow = (year: number, month: number): MonthlyEarningsBreakdownRowDto => {
        const key = `${year}-${String(month).padStart(2, '0')}`;
        let row = breakdownMap.get(key);
        if (!row) {
          row = {
            year,
            month,
            label: formatBucketLabel(year, month),
            totalAppointments: 0,
            completedAppointments: 0,
            cancelledAppointments: 0,
            paidTransactions: 0,
            revenue: 0,
            averageRating: null,
            reviewCount: 0,
          };
          breakdownMap.set(key, row);
        }
        return row;
      };

      for (const rev of monthlyRevenue) {
        const row = ensureMonthRow(rev.year, rev.month);
        row.revenue += rev.revenue;
        row.paidTransactions += rev.paidTransactions;
      }
      for (const vol of monthlyAppointments) {
        const row = ensureMonthRow(vol.year, vol.month);
        row.totalAppointments += vol.totalAppointments;
        row.completedAppointments += vol.completedAppointments;
        row.cancelledAppointments += vol.cancelledAppointments;
      }
      for (const mr of ratingStats.monthlyRatings) {
        const row = ensureMonthRow(mr.year, mr.month);
        row.averageRating = mr.averageRating;
        row.reviewCount = mr.reviewCount;
      }

      const monthlyBreakdown = [...breakdownMap.values()].sort(
        (a, b) => a.year - b.year || a.month - b.month,
      );

      let comparison: OperatorAnalyticsDataDto['comparison'] = null;
      if (previousRange) {
        const [prevRev, prevStatus, prevRatings] = await Promise.all([
          repo.aggregateOperatorVerifiedRevenue({
            doctorId,
            range: previousRange,
            groupBy: 'month',
          }),
          repo.aggregateOperatorStatusDistribution({ doctorId, range: previousRange }),
          repo.aggregateOperatorRatingStats({ doctorId, range: previousRange }),
        ]);

        const prevRevenueTotal = prevRev.reduce((s, r) => s + r.revenue, 0);
        const prevCompleted = prevStatus.find((s) => s.status === 'Completed')?.count ?? 0;
        const prevTotalApts = prevStatus.reduce((s, r) => s + r.count, 0);

        comparison = {
          previousLabel: `${formatUtcToDhakaDate(previousRange.startUtc!)} to ${formatUtcToDhakaDate(previousRange.endUtc!)}`,
          isPartialComparison: false,
          revenue: { current: totalRevenue, previous: prevRevenueTotal },
          appointments: { current: totalAppointments, previous: prevTotalApts },
          completed: { current: completedAppointments, previous: prevCompleted },
          averageRating: {
            current: ratingStats.averageRating,
            previous: prevRatings.averageRating,
          },
        };
      }

      return {
        summary: {
          totalRevenue,
          totalAppointments,
          completedAppointments,
          confirmedAppointments,
          pendingAppointments,
          cancelledAppointments,
          upcomingAppointments: confirmedAppointments,
          averageRating: ratingStats.averageRating,
          totalReviews: ratingStats.totalReviews,
          paidTransactions,
          currency: DOMAIN_CONVENTIONS.CURRENCY,
        },
        monthlyRevenue,
        monthlyAppointments,
        appointmentStatusDistribution: statusDist,
        consultationModeDistribution: modeDist.map((m) => ({
          ...m,
          includedStatusesLabel: 'Confirmed, Completed & Pending',
        })),
        ratingDistribution: ratingStats.distribution,
        recentFeedback: ratingStats.recentFeedback,
        monthlyBreakdown,
        comparison,
        period: {
          dateFrom: query.dateFrom ?? null,
          dateTo: query.dateTo ?? null,
          groupBy: query.groupBy,
          timezone: DOMAIN_CONVENTIONS.TIMEZONE,
          isCompleteRange: Boolean(query.dateFrom && query.dateTo),
        },
      };
    },

    async getPatientAnalytics(patientUserId: string): Promise<PatientAnalyticsDataDto> {
      const now = getNow();
      const [totalPaidAmount, appointments, savedSpecialists] = await Promise.all([
        repo.aggregatePatientTotalPaid(patientUserId),
        repo.findPatientAppointments(patientUserId),
        repo.countPatientSavedSpecialists(patientUserId),
      ]);

      const activePending = appointments.filter(
        (a) =>
          a.appointmentStatus === 'Pending' &&
          a.paymentStatus === 'Unpaid' &&
          (!a.reservationExpiresAt || new Date(a.reservationExpiresAt).getTime() > now.getTime()),
      );
      const confirmed = appointments.filter((a) => a.appointmentStatus === 'Confirmed');
      const completed = appointments.filter((a) => a.appointmentStatus === 'Completed');

      const upcomingOrdered = [...confirmed, ...activePending].sort(
        (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
      );

      // Next appointment prefers earliest Confirmed first, else earliest active Pending
      const confirmedSorted = [...confirmed].sort(
        (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
      );
      const nextRaw = confirmedSorted[0] ?? upcomingOrdered[0] ?? null;

      const recentOrdered = [...appointments]
        .sort(
          (a, b) =>
            new Date(b.createdAt ?? b.startAt).getTime() -
            new Date(a.createdAt ?? a.startAt).getTime(),
        )
        .slice(0, 5);

      return {
        upcomingAppointments: upcomingOrdered.length,
        completedAppointments: completed.length,
        totalPaidAmount,
        savedSpecialists,
        pendingPayments: activePending.length,
        nextAppointment: nextRaw ? serializeAppointmentRecord(nextRaw, now) : null,
        upcomingList: upcomingOrdered.slice(0, 5).map((a) => serializeAppointmentRecord(a, now)),
        recentAppointments: recentOrdered.map((a) => serializeAppointmentRecord(a, now)),
      };
    },

    async getAdminAnalytics(query: AdminAnalyticsQueryInput): Promise<AdminAnalyticsDataDto> {
      const now = getNow();
      const range = resolveDateRange(query.startDate, query.endDate);
      const previousRange = buildPreviousDateRange(range);
      const timezone = query.timezone || DOMAIN_CONVENTIONS.TIMEZONE;

      const [revenueAgg, appointmentAgg, userAgg, opCounts] = await Promise.all([
        repo.aggregateAdminVerifiedRevenue({ range, interval: query.interval, timezone }),
        repo.aggregateAdminAppointments({ range, interval: query.interval, timezone }),
        repo.aggregateAdminUserGrowth({ range, interval: query.interval, timezone }),
        repo.getAdminOperationalCounts(),
      ]);

      let revenueChangePercent: number | null = null;
      let userGrowthPercent: number | null = null;

      if (previousRange) {
        const [prevRev, prevUsers] = await Promise.all([
          repo.aggregateAdminVerifiedRevenue({
            range: previousRange,
            interval: 'month',
            timezone,
          }),
          repo.aggregateAdminUserGrowth({
            range: previousRange,
            interval: 'month',
            timezone,
          }),
        ]);

        if (prevRev.totalRevenue > 0) {
          revenueChangePercent =
            Math.round(
              ((revenueAgg.totalRevenue - prevRev.totalRevenue) / prevRev.totalRevenue) * 1000,
            ) / 10;
        }
        const currNewUsers = userAgg.userGrowth.reduce((s, u) => s + u.newUsers, 0);
        const prevNewUsers = prevUsers.userGrowth.reduce((s, u) => s + u.newUsers, 0);
        if (prevNewUsers > 0) {
          userGrowthPercent =
            Math.round(((currNewUsers - prevNewUsers) / prevNewUsers) * 1000) / 10;
        }
      }

      return {
        summary: {
          totalRevenue: revenueAgg.totalRevenue,
          revenueChangePercent,
          totalUsers: userAgg.totalUsers,
          userGrowthPercent,
          activeAppointments: appointmentAgg.activeAppointments,
          activeAppointmentsDefinition: 'Pending & Confirmed appointments',
          totalDoctors: opCounts.totalDoctors,
          pendingDoctorApplications: opCounts.pendingDoctorApplications,
          unresolvedTickets: opCounts.unresolvedTickets,
          activeDepartments: opCounts.activeDepartments,
          suspendedUsers: userAgg.suspendedUsers,
          currency: DOMAIN_CONVENTIONS.CURRENCY,
        },
        topSpecialty: appointmentAgg.topSpecialties[0] ?? null,
        revenueTrend: revenueAgg.trend,
        appointmentTrend: appointmentAgg.trend,
        appointmentStatusDistribution: appointmentAgg.statusDistribution,
        topSpecialties: appointmentAgg.topSpecialties,
        userGrowth: userAgg.userGrowth,
        lastUpdatedAt: now.toISOString(),
      };
    },
  };
}

export type { StoredPaymentRecord };
