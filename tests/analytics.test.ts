import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import type {
  AccountStatus,
  AppointmentStatus,
  ConsultationMode,
  UserRole,
} from '../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import { createRequireApprovedOperatorMiddleware } from '../src/middlewares/requireApprovedOperator.js';
import {
  formatBucketLabel,
  formatPeriodKey,
  type AnalyticsDateRange,
  type AnalyticsRepository,
  type StoredReviewRecord,
} from '../src/modules/analytics/analytics.service.js';
import type { StoredAppointmentRecord } from '../src/modules/appointments/appointment.service.js';
import type { StoredPaymentRecord } from '../src/modules/payments/payment.service.js';
import { formatUtcToDhakaDate } from '../src/utils/dhakaTime.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { TEST_JWT_SECRET } from './helpers/inMemoryAuthRepo.js';

interface TestUser {
  _id: string;
  name: string;
  email: string;
  profileImage: string | null;
  role: UserRole;
  accountStatus: AccountStatus;
  professionalApplicationStatus: 'not-submitted' | 'pending' | 'approved' | 'rejected';
  isVerified: boolean;
  tokenVersion: number;
  createdAt: Date;
}

function inRange(dateVal: Date | string, range: AnalyticsDateRange): boolean {
  const t = new Date(dateVal).getTime();
  if (range.startUtc && t < range.startUtc.getTime()) return false;
  if (range.endUtc && t > range.endUtc.getTime()) return false;
  return true;
}

function extractDhakaParts(dateVal: Date | string): { year: number; month: number; day: number } {
  const [y, m, d] = formatUtcToDhakaDate(new Date(dateVal)).split('-').map(Number);
  return { year: y!, month: m!, day: d! };
}

function createStep08AnalyticsHarness() {
  const fixedNow = new Date('2026-12-27T08:00:00.000Z');
  const users = new Map<string, TestUser>();

  function addUser(name: string, email: string, role: UserRole, createdAt: Date) {
    const id = crypto.randomBytes(12).toString('hex');
    const user: TestUser = {
      _id: id,
      name,
      email,
      profileImage: null,
      role,
      accountStatus: 'active',
      professionalApplicationStatus: role === 'operator' ? 'approved' : 'not-submitted',
      isVerified: role === 'operator',
      tokenVersion: 0,
      createdAt,
    };
    users.set(id, user);
    const token = generateAccessToken(
      { sub: id, role, tokenVersion: 0 },
      { secret: TEST_JWT_SECRET },
    );
    return { user, token };
  }

  const doc = addUser(
    'Dr. Farhana Rahman',
    'farhana@test.com',
    'operator',
    new Date('2026-10-01T00:00:00Z'),
  );
  const patient = addUser(
    'Nusrat Jahan',
    'nusrat@test.com',
    'patient',
    new Date('2026-11-10T00:00:00Z'),
  );
  const admin = addUser(
    'Analytics Admin',
    'admin@test.com',
    'admin',
    new Date('2026-10-01T00:00:00Z'),
  );

  const doctorProfileId = 'doc-profile-analytics-1';

  const payments: StoredPaymentRecord[] = [
    {
      _id: 'pay-nov-1',
      transactionId: 'TX-NOV-1',
      paymentReference: 'REF-NOV-1',
      invoiceNumber: 'INV-2026-1',
      appointmentId: 'apt-nov-1',
      appointmentReference: 'CS-APT-1',
      patientId: patient.user._id,
      patientName: patient.user.name,
      patientEmail: patient.user.email,
      doctorId: doctorProfileId,
      doctorName: doc.user.name,
      departmentName: 'Cardiology',
      consultationMode: 'Online',
      appointmentStartAt: new Date('2026-11-15T04:00:00Z'),
      appointmentEndAt: new Date('2026-11-15T04:30:00Z'),
      amount: 1200,
      consultationFee: 1200,
      additionalCharges: [],
      totalPaid: 1200,
      currency: 'BDT',
      paymentStatus: 'Paid',
      gatewayStatus: 'SUCCESS',
      gatewayProvider: 'SSLCommerz',
      isSandbox: true,
      paidAt: new Date('2026-11-14T10:00:00Z'),
      createdAt: new Date('2026-11-14T10:00:00Z'),
    },
    {
      _id: 'pay-dec-1',
      transactionId: 'TX-DEC-1',
      paymentReference: 'REF-DEC-1',
      invoiceNumber: 'INV-2026-2',
      appointmentId: 'apt-dec-1',
      appointmentReference: 'CS-APT-2',
      patientId: patient.user._id,
      patientName: patient.user.name,
      patientEmail: patient.user.email,
      doctorId: doctorProfileId,
      doctorName: doc.user.name,
      departmentName: 'Cardiology',
      consultationMode: 'Online',
      appointmentStartAt: new Date('2026-12-20T04:00:00Z'),
      appointmentEndAt: new Date('2026-12-20T04:30:00Z'),
      amount: 1800,
      consultationFee: 1800,
      additionalCharges: [],
      totalPaid: 1800,
      currency: 'BDT',
      paymentStatus: 'Paid',
      gatewayStatus: 'SUCCESS',
      gatewayProvider: 'SSLCommerz',
      isSandbox: true,
      paidAt: new Date('2026-12-19T10:00:00Z'),
      createdAt: new Date('2026-12-19T10:00:00Z'),
    },
    {
      // Failed payment MUST be excluded from all verified revenue totals!
      _id: 'pay-dec-failed',
      transactionId: 'TX-DEC-FAIL',
      paymentReference: 'REF-DEC-FAIL',
      invoiceNumber: null,
      appointmentId: 'apt-dec-2',
      appointmentReference: 'CS-APT-3',
      patientId: patient.user._id,
      patientName: patient.user.name,
      patientEmail: patient.user.email,
      doctorId: doctorProfileId,
      doctorName: doc.user.name,
      departmentName: 'Cardiology',
      consultationMode: 'In-Person',
      appointmentStartAt: new Date('2026-12-28T04:00:00Z'),
      appointmentEndAt: new Date('2026-12-28T04:30:00Z'),
      amount: 5000,
      consultationFee: 5000,
      additionalCharges: [],
      totalPaid: 0,
      currency: 'BDT',
      paymentStatus: 'Unpaid',
      gatewayStatus: 'FAILED',
      gatewayProvider: 'SSLCommerz',
      isSandbox: true,
      createdAt: new Date('2026-12-25T10:00:00Z'),
    },
  ];

  const appointments: StoredAppointmentRecord[] = [
    {
      _id: 'apt-nov-1',
      appointmentReference: 'CS-APT-1',
      slotId: 's1',
      patientId: patient.user._id,
      patientName: patient.user.name,
      patientEmail: patient.user.email,
      doctorId: doctorProfileId,
      doctorUserId: doc.user._id,
      doctorName: doc.user.name,
      departmentId: 'dept-cardio',
      departmentName: 'Cardiology',
      departmentSlug: 'cardiology',
      doctorQualifications: ['MBBS'],
      doctorIsVerified: true,
      consultationMode: 'Online',
      consultationFee: 1200,
      currency: 'BDT',
      startAt: new Date('2026-11-15T04:00:00Z'),
      endAt: new Date('2026-11-15T04:30:00Z'),
      symptoms: 'Checkup',
      appointmentStatus: 'Completed',
      paymentStatus: 'Paid',
      consultationProgress: 'Completed',
      attendance: 'Present',
      paymentProcessing: false,
      hasPrescription: true,
      hasConsultationNotes: true,
      hasReview: true,
      version: 3,
      createdAt: new Date('2026-11-14T09:50:00Z'),
    },
    {
      _id: 'apt-dec-1',
      appointmentReference: 'CS-APT-2',
      slotId: 's2',
      patientId: patient.user._id,
      patientName: patient.user.name,
      patientEmail: patient.user.email,
      doctorId: doctorProfileId,
      doctorUserId: doc.user._id,
      doctorName: doc.user.name,
      departmentId: 'dept-cardio',
      departmentName: 'Cardiology',
      departmentSlug: 'cardiology',
      doctorQualifications: ['MBBS'],
      doctorIsVerified: true,
      consultationMode: 'Online',
      consultationFee: 1800,
      currency: 'BDT',
      startAt: new Date('2026-12-28T04:00:00Z'),
      endAt: new Date('2026-12-28T04:30:00Z'),
      symptoms: 'Follow-up',
      appointmentStatus: 'Confirmed',
      paymentStatus: 'Paid',
      consultationProgress: 'Pending',
      attendance: 'Not Marked',
      paymentProcessing: false,
      hasPrescription: false,
      hasConsultationNotes: false,
      hasReview: false,
      version: 2,
      createdAt: new Date('2026-12-19T09:50:00Z'),
    },
    {
      _id: 'apt-dec-2',
      appointmentReference: 'CS-APT-3',
      slotId: 's3',
      patientId: patient.user._id,
      patientName: patient.user.name,
      patientEmail: patient.user.email,
      doctorId: doctorProfileId,
      doctorUserId: doc.user._id,
      doctorName: doc.user.name,
      departmentId: 'dept-neuro',
      departmentName: 'Neurology',
      departmentSlug: 'neurology',
      doctorQualifications: ['MBBS'],
      doctorIsVerified: true,
      consultationMode: 'In-Person',
      consultationFee: 1500,
      currency: 'BDT',
      startAt: new Date('2026-12-29T04:00:00Z'),
      endAt: new Date('2026-12-29T04:30:00Z'),
      symptoms: 'Headache',
      appointmentStatus: 'Pending',
      paymentStatus: 'Unpaid',
      consultationProgress: 'Pending',
      attendance: 'Not Marked',
      reservationExpiresAt: new Date('2026-12-27T08:10:00Z'),
      paymentProcessing: false,
      hasPrescription: false,
      hasConsultationNotes: false,
      hasReview: false,
      version: 1,
      createdAt: new Date('2026-12-27T07:55:00Z'),
    },
  ];

  const reviews: StoredReviewRecord[] = [
    {
      _id: 'rev-1',
      doctorId: doctorProfileId,
      patientName: 'Nusrat J.',
      rating: 5,
      comment: 'Very thorough and reassuring.',
      consultationMode: 'Online',
      isPublic: true,
      createdAt: new Date('2026-11-16T08:00:00Z'),
    },
    {
      _id: 'rev-2',
      doctorId: doctorProfileId,
      patientName: 'Mahmud A.',
      rating: 4,
      comment: 'Clear follow-up plan.',
      consultationMode: 'Online',
      isPublic: true,
      createdAt: new Date('2026-12-20T08:00:00Z'),
    },
  ];

  const repo: AnalyticsRepository = {
    async resolveDoctorProfileId(doctorUserId) {
      return doctorUserId === doc.user._id ? doctorProfileId : null;
    },
    async aggregateOperatorVerifiedRevenue({ doctorId, range, groupBy }) {
      const buckets = new Map<
        string,
        { year: number; month: number; day?: number; revenue: number; paidTransactions: number }
      >();
      for (const p of payments) {
        if (
          String(p.doctorId) !== doctorId ||
          p.paymentStatus !== 'Paid' ||
          p.gatewayStatus !== 'SUCCESS' ||
          !p.paidAt
        )
          continue;
        if (!inRange(p.paidAt, range)) continue;
        const parts = extractDhakaParts(p.paidAt);
        const key =
          groupBy === 'day'
            ? `${parts.year}-${parts.month}-${parts.day}`
            : `${parts.year}-${parts.month}`;
        const cur = buckets.get(key) ?? {
          year: parts.year,
          month: parts.month,
          ...(groupBy === 'day' ? { day: parts.day } : {}),
          revenue: 0,
          paidTransactions: 0,
        };
        cur.revenue += p.totalPaid || p.amount;
        cur.paidTransactions += 1;
        buckets.set(key, cur);
      }
      return [...buckets.values()]
        .sort((a, b) => a.year - b.year || a.month - b.month || (a.day ?? 0) - (b.day ?? 0))
        .map((b) => ({ ...b, label: formatBucketLabel(b.year, b.month, b.day) }));
    },
    async aggregateOperatorAppointmentVolume({ doctorId, range, groupBy }) {
      const buckets = new Map<
        string,
        {
          year: number;
          month: number;
          day?: number;
          totalAppointments: number;
          completedAppointments: number;
          cancelledAppointments: number;
        }
      >();
      for (const a of appointments) {
        if (String(a.doctorId) !== doctorId || !inRange(a.startAt, range)) continue;
        const parts = extractDhakaParts(a.startAt);
        const key =
          groupBy === 'day'
            ? `${parts.year}-${parts.month}-${parts.day}`
            : `${parts.year}-${parts.month}`;
        const cur = buckets.get(key) ?? {
          year: parts.year,
          month: parts.month,
          ...(groupBy === 'day' ? { day: parts.day } : {}),
          totalAppointments: 0,
          completedAppointments: 0,
          cancelledAppointments: 0,
        };
        cur.totalAppointments += 1;
        if (a.appointmentStatus === 'Completed') cur.completedAppointments += 1;
        if (a.appointmentStatus === 'Cancelled') cur.cancelledAppointments += 1;
        buckets.set(key, cur);
      }
      return [...buckets.values()]
        .sort((a, b) => a.year - b.year || a.month - b.month || (a.day ?? 0) - (b.day ?? 0))
        .map((b) => ({ ...b, label: formatBucketLabel(b.year, b.month, b.day) }));
    },
    async aggregateOperatorStatusDistribution({ doctorId, range }) {
      const statuses: AppointmentStatus[] = ['Pending', 'Confirmed', 'Completed', 'Cancelled'];
      return statuses.map((status) => ({
        status,
        count: appointments.filter(
          (a) =>
            String(a.doctorId) === doctorId &&
            a.appointmentStatus === status &&
            inRange(a.startAt, range),
        ).length,
      }));
    },
    async aggregateOperatorModeDistribution({ doctorId, range }) {
      const modes: ConsultationMode[] = ['Online', 'In-Person'];
      return modes.map((mode) => ({
        mode,
        count: appointments.filter(
          (a) =>
            String(a.doctorId) === doctorId &&
            a.appointmentStatus !== 'Cancelled' &&
            a.consultationMode === mode &&
            inRange(a.startAt, range),
        ).length,
      }));
    },
    async aggregateOperatorRatingStats({ doctorId, range }) {
      const matched = reviews.filter(
        (r) => String(r.doctorId) === doctorId && r.isPublic && inRange(r.createdAt, range),
      );
      const totalReviews = matched.length;
      const averageRating =
        totalReviews > 0
          ? Math.round((matched.reduce((s, r) => s + r.rating, 0) / totalReviews) * 10) / 10
          : null;
      const distribution = ([5, 4, 3, 2, 1] as const).map((rating) => ({
        rating,
        count: matched.filter((r) => r.rating === rating).length,
      }));
      return {
        averageRating,
        totalReviews,
        distribution,
        recentFeedback: matched.map((r) => ({
          id: String(r._id),
          patientName: r.patientName,
          patientImage: r.patientAvatar ?? null,
          rating: r.rating,
          comment: r.comment ?? null,
          reviewedAt: new Date(r.createdAt).toISOString(),
          consultationMode: r.consultationMode,
        })),
        monthlyRatings: [],
      };
    },
    async aggregatePatientTotalPaid(patientUserId) {
      return payments
        .filter(
          (p) =>
            String(p.patientId) === patientUserId &&
            p.paymentStatus === 'Paid' &&
            p.gatewayStatus === 'SUCCESS',
        )
        .reduce((sum, p) => sum + (p.totalPaid || p.amount), 0);
    },
    async findPatientAppointments(patientUserId) {
      return appointments.filter((a) => String(a.patientId) === patientUserId);
    },
    async countPatientSavedSpecialists() {
      return 3;
    },
    async aggregateAdminVerifiedRevenue({ range, interval }) {
      const paid = payments.filter(
        (p) =>
          p.paymentStatus === 'Paid' &&
          p.gatewayStatus === 'SUCCESS' &&
          p.paidAt &&
          inRange(p.paidAt, range),
      );
      const totalRevenue = paid.reduce((s, p) => s + (p.totalPaid || p.amount), 0);
      const map = new Map<
        string,
        { year: number; month: number; day?: number; revenue: number; verifiedPayments: number }
      >();
      for (const p of paid) {
        const parts = extractDhakaParts(p.paidAt!);
        const key =
          interval === 'day'
            ? formatPeriodKey(parts.year, parts.month, parts.day)
            : formatPeriodKey(parts.year, parts.month);
        const cur = map.get(key) ?? {
          year: parts.year,
          month: parts.month,
          ...(interval === 'day' ? { day: parts.day } : {}),
          revenue: 0,
          verifiedPayments: 0,
        };
        cur.revenue += p.totalPaid || p.amount;
        cur.verifiedPayments += 1;
        map.set(key, cur);
      }
      return {
        totalRevenue,
        trend: [...map.entries()].map(([period, b]) => ({
          period,
          label: formatBucketLabel(b.year, b.month, b.day),
          revenue: b.revenue,
          verifiedPayments: b.verifiedPayments,
        })),
      };
    },
    async aggregateAdminAppointments({ range }) {
      const matched = appointments.filter((a) => inRange(a.startAt, range));
      const activeAppointments = appointments.filter(
        (a) => a.appointmentStatus === 'Pending' || a.appointmentStatus === 'Confirmed',
      ).length;
      const total = matched.length;
      const statusDistribution = (['Pending', 'Confirmed', 'Completed', 'Cancelled'] as const).map(
        (status) => {
          const count = matched.filter((a) => a.appointmentStatus === status).length;
          return {
            status,
            count,
            percentage: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
          };
        },
      );
      const deptMap = new Map<string, number>();
      for (const a of matched) {
        if (a.appointmentStatus === 'Cancelled') continue;
        deptMap.set(a.departmentName, (deptMap.get(a.departmentName) ?? 0) + 1);
      }
      const totalSpec = [...deptMap.values()].reduce((s, n) => s + n, 0);
      const topSpecialties = [...deptMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([name, appointmentCount]) => ({
          departmentId: name.toLowerCase(),
          slug: name.toLowerCase(),
          name,
          appointmentCount,
          percentage: totalSpec > 0 ? Math.round((appointmentCount / totalSpec) * 1000) / 10 : 0,
        }));
      return { activeAppointments, statusDistribution, trend: [], topSpecialties };
    },
    async aggregateAdminUserGrowth({ range }) {
      const all = [...users.values()];
      const matched = all.filter((u) => inRange(u.createdAt, range));
      return {
        totalUsers: all.length,
        suspendedUsers: 0,
        userGrowth:
          matched.length > 0
            ? [
                {
                  period: '2026-12',
                  label: 'Dec 2026',
                  newUsers: matched.length,
                  newPatients: 1,
                  newOperators: 1,
                },
              ]
            : [],
      };
    },
    async getAdminOperationalCounts() {
      return {
        totalDoctors: 7,
        pendingDoctorApplications: 2,
        activeDepartments: 8,
        unresolvedTickets: 0,
      };
    },
  };

  const authenticateMiddleware = createAuthenticateMiddleware({
    findUserById: async (userId) => {
      const u = users.get(userId);
      return u ? { ...u } : null;
    },
    getJwtSecret: () => TEST_JWT_SECRET,
    getCookieName: () => 'caresync_access',
  });

  const requireApprovedOperatorMiddleware = createRequireApprovedOperatorMiddleware({
    isOperatorApprovedInDb: async (userId) => userId === doc.user._id,
  });

  const analyticsDeps = { repo, getNow: () => fixedNow };

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    analyticsRouterOptions: {
      authenticateMiddleware,
      requireApprovedOperatorMiddleware,
      serviceDeps: analyticsDeps,
    },
    adminRouterOptions: {
      authenticateMiddleware,
      analyticsServiceDeps: analyticsDeps,
    },
  });

  return { app, doc, patient, admin };
}

describe('MongoDB Aggregation & Role-Based Analytics (Challenge 01)', () => {
  it('aggregates operator verified revenue, appointment volume, ratings, and period comparisons without cross-collection multiplication', async () => {
    const harness = createStep08AnalyticsHarness();

    // Patient blocked from operator analytics
    expect(
      (
        await request(harness.app)
          .get('/api/analytics/operator')
          .set('Cookie', [`caresync_access=${harness.patient.token}`])
      ).status,
    ).toBe(403);

    // Full range operator analytics (ignores any spoofed doctorId query param)
    const res = await request(harness.app)
      .get('/api/analytics/operator?doctorId=spoofed&groupBy=month')
      .set('Cookie', [`caresync_access=${harness.doc.token}`]);

    expect(res.status).toBe(200);
    expect(res.body.data.summary).toMatchObject({
      // 1200 (Nov) + 1800 (Dec) = 3000; failed 5000 excluded; NOT multiplied by 2 reviews!
      totalRevenue: 3000,
      paidTransactions: 2,
      totalAppointments: 3,
      completedAppointments: 1,
      confirmedAppointments: 1,
      pendingAppointments: 1,
      averageRating: 4.5,
      totalReviews: 2,
      currency: 'BDT',
    });
    expect(res.body.data.monthlyRevenue).toHaveLength(2);
    expect(res.body.data.monthlyBreakdown).toHaveLength(2);

    // Date-bounded period comparison (December vs November)
    const decRes = await request(harness.app)
      .get('/api/analytics/operator?dateFrom=2026-12-01&dateTo=2026-12-31')
      .set('Cookie', [`caresync_access=${harness.doc.token}`]);
    expect(decRes.status).toBe(200);
    expect(decRes.body.data.summary.totalRevenue).toBe(1800);
    expect(decRes.body.data.comparison.revenue).toEqual({ current: 1800, previous: 1200 });

    // Invalid dateFrom > dateTo returns 400
    const badRange = await request(harness.app)
      .get('/api/analytics/operator?dateFrom=2026-12-31&dateTo=2026-12-01')
      .set('Cookie', [`caresync_access=${harness.doc.token}`]);
    expect(badRange.status).toBe(400);
  });

  it('serves patient overview analytics and admin platform-wide analytics with strict RBAC', async () => {
    const harness = createStep08AnalyticsHarness();

    // Patient analytics
    const patRes = await request(harness.app)
      .get('/api/analytics/patient')
      .set('Cookie', [`caresync_access=${harness.patient.token}`]);
    expect(patRes.status).toBe(200);
    expect(patRes.body.data).toMatchObject({
      upcomingAppointments: 2,
      completedAppointments: 1,
      totalPaidAmount: 3000,
      savedSpecialists: 3,
      pendingPayments: 1,
    });
    expect(patRes.body.data.nextAppointment.id).toBe('apt-dec-1'); // Confirmed prioritized first

    // Admin analytics blocked for non-admin
    expect(
      (
        await request(harness.app)
          .get('/api/admin/analytics')
          .set('Cookie', [`caresync_access=${harness.doc.token}`])
      ).status,
    ).toBe(403);

    // Admin platform-wide analytics
    const adminRes = await request(harness.app)
      .get('/api/admin/analytics?startDate=2026-12-01&endDate=2026-12-31&interval=month')
      .set('Cookie', [`caresync_access=${harness.admin.token}`]);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.summary).toMatchObject({
      totalRevenue: 1800,
      revenueChangePercent: 50, // (1800 - 1200) / 1200 * 100 = +50%
      totalUsers: 3,
      activeAppointments: 2,
      totalDoctors: 7,
      pendingDoctorApplications: 2,
      activeDepartments: 8,
      currency: 'BDT',
    });
    expect(adminRes.body.data.topSpecialty).toMatchObject({
      name: 'Cardiology',
      appointmentCount: 1,
    });
  });
});
