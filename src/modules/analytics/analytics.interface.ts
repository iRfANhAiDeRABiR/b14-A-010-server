import type { AppointmentStatus, ConsultationMode } from '../../constants/app.constants.js';
import type { AppointmentRecordDto } from '../appointments/appointment.interface.js';

export type AnalyticsGroupBy = 'day' | 'week' | 'month';

export interface OperatorAnalyticsSummaryDto {
  totalRevenue: number;
  totalAppointments: number;
  completedAppointments: number;
  confirmedAppointments: number;
  pendingAppointments: number;
  cancelledAppointments: number;
  upcomingAppointments: number;
  averageRating: number | null;
  totalReviews: number;
  paidTransactions: number;
  currency: string;
}

export interface MonthlyRevenuePointDto {
  year: number;
  month: number;
  day?: number;
  label: string;
  revenue: number;
  paidTransactions: number;
}

export interface MonthlyAppointmentVolumePointDto {
  year: number;
  month: number;
  day?: number;
  label: string;
  totalAppointments: number;
  completedAppointments: number;
  cancelledAppointments: number;
}

export interface OperatorFeedbackItemDto {
  id: string;
  patientName: string;
  patientImage: string | null;
  rating: number;
  comment: string | null;
  reviewedAt: string;
  consultationMode?: ConsultationMode;
}

export interface MonthlyEarningsBreakdownRowDto {
  year: number;
  month: number;
  label: string;
  totalAppointments: number;
  completedAppointments: number;
  cancelledAppointments: number;
  paidTransactions: number;
  revenue: number;
  averageRating: number | null;
  reviewCount: number;
}

export interface OperatorAnalyticsDataDto {
  summary: OperatorAnalyticsSummaryDto;
  monthlyRevenue: MonthlyRevenuePointDto[];
  monthlyAppointments: MonthlyAppointmentVolumePointDto[];
  appointmentStatusDistribution: Array<{ status: AppointmentStatus; count: number }>;
  consultationModeDistribution: Array<{
    mode: ConsultationMode;
    count: number;
    includedStatusesLabel: string;
  }>;
  ratingDistribution: Array<{ rating: 1 | 2 | 3 | 4 | 5; count: number }>;
  recentFeedback: OperatorFeedbackItemDto[];
  monthlyBreakdown: MonthlyEarningsBreakdownRowDto[];
  comparison: {
    previousLabel: string;
    isPartialComparison: boolean;
    revenue: { current: number; previous: number | null };
    appointments: { current: number; previous: number | null };
    completed: { current: number; previous: number | null };
    averageRating: { current: number | null; previous: number | null };
  } | null;
  period: {
    dateFrom: string | null;
    dateTo: string | null;
    groupBy: AnalyticsGroupBy;
    timezone: string;
    isCompleteRange: boolean;
  };
}

export interface PatientAnalyticsDataDto {
  upcomingAppointments: number;
  completedAppointments: number;
  totalPaidAmount: number;
  savedSpecialists: number;
  pendingPayments: number;
  nextAppointment: AppointmentRecordDto | null;
  upcomingList: AppointmentRecordDto[];
  recentAppointments: AppointmentRecordDto[];
}

export interface AdminTopSpecialtyDto {
  departmentId: string | null;
  slug: string | null;
  name: string;
  appointmentCount: number;
  percentage: number;
}

export interface AdminAnalyticsDataDto {
  summary: {
    totalRevenue: number;
    revenueChangePercent: number | null;
    totalUsers: number;
    userGrowthPercent: number | null;
    activeAppointments: number;
    activeAppointmentsDefinition: string;
    totalDoctors: number;
    pendingDoctorApplications: number;
    unresolvedTickets: number;
    activeDepartments: number;
    suspendedUsers: number;
    currency: string;
  };
  topSpecialty: AdminTopSpecialtyDto | null;
  revenueTrend: Array<{
    period: string;
    label: string;
    revenue: number;
    verifiedPayments: number;
  }>;
  appointmentTrend: Array<{
    period: string;
    label: string;
    pending: number;
    confirmed: number;
    completed: number;
    cancelled: number;
    totalAppointments: number;
  }>;
  appointmentStatusDistribution: Array<{
    status: AppointmentStatus;
    count: number;
    percentage: number;
  }>;
  topSpecialties: AdminTopSpecialtyDto[];
  userGrowth: Array<{
    period: string;
    label: string;
    newUsers: number;
    newPatients: number;
    newOperators: number;
  }>;
  lastUpdatedAt: string;
}
