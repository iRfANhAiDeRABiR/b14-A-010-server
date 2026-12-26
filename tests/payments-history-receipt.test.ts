import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import type { AccountStatus, UserRole } from '../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import type { StoredAppointmentRecord } from '../src/modules/appointments/appointment.service.js';
import type {
  PaymentRepository,
  StoredPaymentRecord,
} from '../src/modules/payments/payment.service.js';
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
}

function createPaymentHistoryHarness() {
  const fixedNow = new Date('2026-12-27T08:00:00.000Z');
  const users = new Map<string, TestUser>();
  const appointments = new Map<string, StoredAppointmentRecord>();
  const payments = new Map<string, StoredPaymentRecord>();

  function addUser(name: string, email: string, role: UserRole) {
    const id = crypto.randomBytes(12).toString('hex');
    const user: TestUser = {
      _id: id,
      name,
      email,
      profileImage: null,
      role,
      accountStatus: 'active',
      professionalApplicationStatus: 'not-submitted',
      isVerified: false,
      tokenVersion: 0,
    };
    users.set(id, user);
    const token = generateAccessToken(
      { sub: id, role, tokenVersion: 0 },
      { secret: TEST_JWT_SECRET },
    );
    return { user, token };
  }

  const p1 = addUser('Nusrat Jahan', 'nusrat@test.com', 'patient');
  const p2 = addUser('Another Patient', 'other@test.com', 'patient');
  const admin = addUser('Finance Admin', 'admin@test.com', 'admin');

  const paidAptId = 'apt-paid-01';
  const unpaidAptId = 'apt-unpaid-02';

  appointments.set(paidAptId, {
    _id: paidAptId,
    appointmentReference: 'CS-APT-100001',
    slotId: 'slot-1',
    patientId: p1.user._id,
    patientName: p1.user.name,
    patientEmail: p1.user.email,
    doctorId: 'doc-1',
    doctorUserId: 'doc-u-1',
    doctorName: 'Dr. Ayesha Rahman',
    departmentId: 'dept-cardiology',
    departmentName: 'Cardiology',
    doctorQualifications: ['MBBS', 'FCPS'],
    doctorRegistrationNumber: 'BMDC-A-41290',
    doctorIsVerified: true,
    clinicName: 'CareSync Heart Center',
    clinicAddress: '18/F Panthapath, Dhaka',
    consultationMode: 'Online',
    consultationFee: 1500,
    currency: 'BDT',
    startAt: new Date('2026-12-28T04:00:00.000Z'),
    endAt: new Date('2026-12-28T04:30:00.000Z'),
    symptoms: 'Follow up.',
    appointmentStatus: 'Confirmed',
    paymentStatus: 'Paid',
    consultationProgress: 'Pending',
    attendance: 'Not Marked',
    paymentProcessing: false,
    hasPrescription: false,
    hasConsultationNotes: false,
    hasReview: false,
    version: 2,
  });

  appointments.set(unpaidAptId, {
    _id: unpaidAptId,
    appointmentReference: 'CS-APT-100002',
    slotId: 'slot-2',
    patientId: p1.user._id,
    patientName: p1.user.name,
    patientEmail: p1.user.email,
    doctorId: 'doc-2',
    doctorUserId: 'doc-u-2',
    doctorName: 'Dr. Tanvir Ahmed',
    departmentId: 'dept-neurology',
    departmentName: 'Neurology',
    doctorQualifications: ['MBBS'],
    doctorRegistrationNumber: 'BMDC-A-61204',
    doctorIsVerified: true,
    consultationMode: 'Online',
    consultationFee: 1200,
    currency: 'BDT',
    startAt: new Date('2026-12-29T04:00:00.000Z'),
    endAt: new Date('2026-12-29T04:30:00.000Z'),
    symptoms: 'Migraine.',
    appointmentStatus: 'Pending',
    paymentStatus: 'Unpaid',
    consultationProgress: 'Pending',
    attendance: 'Not Marked',
    reservationExpiresAt: new Date('2026-12-27T08:10:00.000Z'),
    paymentProcessing: false,
    hasPrescription: false,
    hasConsultationNotes: false,
    hasReview: false,
    version: 1,
  });

  // 1. Earlier failed attempt on paidAptId (must have latestAppointmentPaid: true, canRetry: false, and NOT add to totalPaidAmount)
  payments.set('pay-failed-old', {
    _id: 'pay-failed-old',
    transactionId: 'CS-SSL-20261227-FAIL01',
    paymentReference: 'CS-REF-FAIL01',
    invoiceNumber: null,
    appointmentId: paidAptId,
    appointmentReference: 'CS-APT-100001',
    patientId: p1.user._id,
    patientName: p1.user.name,
    patientEmail: p1.user.email,
    doctorId: 'doc-1',
    doctorName: 'Dr. Ayesha Rahman',
    doctorRegistrationNumber: 'BMDC-A-41290',
    departmentName: 'Cardiology',
    clinicName: 'CareSync Heart Center',
    clinicAddress: '18/F Panthapath, Dhaka',
    consultationMode: 'Online',
    appointmentStartAt: new Date('2026-12-28T04:00:00.000Z'),
    appointmentEndAt: new Date('2026-12-28T04:30:00.000Z'),
    amount: 1500,
    consultationFee: 1500,
    additionalCharges: [],
    totalPaid: 0,
    currency: 'BDT',
    paymentStatus: 'Unpaid',
    gatewayStatus: 'FAILED',
    paymentMethod: null,
    gatewayProvider: 'SSLCommerz',
    isSandbox: true,
    valId: null,
    bankTranId: null,
    createdAt: new Date('2026-12-27T04:00:00.000Z'),
  });

  // 2. Verified Paid transaction on paidAptId (in current Dhaka month: 2026-12)
  payments.set('pay-paid-curr', {
    _id: 'pay-paid-curr',
    transactionId: 'CS-SSL-20261227-PAID01',
    paymentReference: 'CS-REF-PAID01',
    invoiceNumber: 'INV-2026-849201',
    appointmentId: paidAptId,
    appointmentReference: 'CS-APT-100001',
    patientId: p1.user._id,
    patientName: p1.user.name,
    patientEmail: p1.user.email,
    doctorId: 'doc-1',
    doctorName: 'Dr. Ayesha Rahman',
    doctorRegistrationNumber: 'BMDC-A-41290',
    departmentName: 'Cardiology',
    clinicName: 'CareSync Heart Center',
    clinicAddress: '18/F Panthapath, Dhaka',
    consultationMode: 'Online',
    appointmentStartAt: new Date('2026-12-28T04:00:00.000Z'),
    appointmentEndAt: new Date('2026-12-28T04:30:00.000Z'),
    amount: 1500,
    consultationFee: 1500,
    additionalCharges: [],
    totalPaid: 1500,
    currency: 'BDT',
    paymentStatus: 'Paid',
    gatewayStatus: 'SUCCESS',
    paymentMethod: 'SSLCommerz (bKash)',
    gatewayProvider: 'SSLCommerz',
    isSandbox: true,
    valId: 'SECRET-VAL-ID',
    bankTranId: 'SECRET-BANK-TRAN',
    paidAt: new Date('2026-12-27T04:05:00.000Z'),
    issuedAt: new Date('2026-12-27T04:05:00.000Z'),
    createdAt: new Date('2026-12-27T04:04:00.000Z'),
  });

  // 3. Verified Paid transaction from previous month (2026-11)
  payments.set('pay-paid-prev', {
    _id: 'pay-paid-prev',
    transactionId: 'CS-SSL-20261115-PAID02',
    paymentReference: 'CS-REF-PAID02',
    invoiceNumber: 'INV-2026-550100',
    appointmentId: 'apt-old-99',
    appointmentReference: 'CS-APT-099999',
    patientId: p1.user._id,
    patientName: p1.user.name,
    patientEmail: p1.user.email,
    doctorId: 'doc-2',
    doctorName: 'Dr. Tanvir Ahmed',
    doctorRegistrationNumber: 'BMDC-A-61204',
    departmentName: 'Neurology',
    consultationMode: 'Online',
    appointmentStartAt: new Date('2026-11-16T04:00:00.000Z'),
    appointmentEndAt: new Date('2026-11-16T04:30:00.000Z'),
    amount: 1200,
    consultationFee: 1200,
    additionalCharges: [],
    totalPaid: 1200,
    currency: 'BDT',
    paymentStatus: 'Paid',
    gatewayStatus: 'SUCCESS',
    paymentMethod: 'SSLCommerz (VISA)',
    gatewayProvider: 'SSLCommerz',
    isSandbox: true,
    paidAt: new Date('2026-11-15T10:00:00.000Z'),
    issuedAt: new Date('2026-11-15T10:00:00.000Z'),
    createdAt: new Date('2026-11-15T09:58:00.000Z'),
  });

  const repo: PaymentRepository = {
    async findAppointmentById(id) {
      const a = appointments.get(id);
      return a ? { ...a } : null;
    },
    async findPaymentByIdempotencyKey() {
      return null;
    },
    async findPaymentByReference(ref) {
      return [...payments.values()].find((p) => p.paymentReference === ref) ?? null;
    },
    async findPaymentByTransactionId(tranId) {
      return [...payments.values()].find((p) => p.transactionId === tranId) ?? null;
    },
    async findPaymentByIdOrRefOrTran(identifier) {
      return (
        [...payments.values()].find(
          (p) =>
            String(p._id) === identifier ||
            p.paymentReference === identifier ||
            p.transactionId === identifier,
        ) ?? null
      );
    },
    async findPaymentsByPatient(patientId) {
      return [...payments.values()].filter((p) => String(p.patientId) === patientId);
    },
    async findAllPayments() {
      return [...payments.values()];
    },
    async findPendingAppointmentsByPatient(patientId) {
      return [...appointments.values()].filter(
        (a) =>
          String(a.patientId) === patientId &&
          a.appointmentStatus === 'Pending' &&
          a.paymentStatus === 'Unpaid',
      );
    },
    async createPayment(payload) {
      return { ...payload, _id: 'unused' };
    },
    async setAppointmentPaymentProcessing() {},
    async markPaymentVerifiedAndConfirmAppointment() {
      return null;
    },
    async markPaymentFailedOrCancelled() {
      return null;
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

  const historyServiceDeps = { repo, getNow: () => fixedNow };

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: false,
    paymentRouterOptions: { authenticateMiddleware, historyServiceDeps },
    adminRouterOptions: {
      authenticateMiddleware,
      transactionHistoryServiceDeps: historyServiceDeps,
    },
  });

  return { app, p1, p2, admin };
}

describe('Patient Payment History, Official PDFKit Receipts & Admin Transaction Auditing', () => {
  it('calculates verified patient payment summary accurately and lists history without exposing failed attempts as debt', async () => {
    const harness = createPaymentHistoryHarness();

    const summaryRes = await request(harness.app)
      .get('/api/payments/summary')
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);

    expect(summaryRes.status).toBe(200);
    // 1500 (Dec) + 1200 (Nov) = 2700 total; failed 1500 excluded; currentMonth = 1500; 1 active pending apt
    expect(summaryRes.body.data).toEqual({
      totalPaidAmount: 2700,
      paidTransactionCount: 2,
      pendingPaymentCount: 1,
      currentMonthPaidAmount: 1500,
      currency: 'BDT',
    });

    const listRes = await request(harness.app)
      .get('/api/payments?sort=newest&page=1&limit=10')
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(3);

    const failedAttempt = (
      listRes.body.data as Array<{ id: string; latestAppointmentPaid: boolean; canRetry: boolean }>
    ).find((x) => x.id === 'pay-failed-old');
    expect(failedAttempt?.latestAppointmentPaid).toBe(true);
    expect(failedAttempt?.canRetry).toBe(false);

    // Detail lookup works by transactionId and omits gateway internals (valId, bankTranId)
    const detailRes = await request(harness.app)
      .get('/api/payments/CS-SSL-20261227-PAID01')
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.invoiceNumber).toBe('INV-2026-849201');
    expect(detailRes.body.data.valId).toBeUndefined();
    expect(detailRes.body.data.bankTranId).toBeUndefined();

    // Another patient blocked (403)
    expect(
      (
        await request(harness.app)
          .get('/api/payments/pay-paid-curr')
          .set('Cookie', [`caresync_access=${harness.p2.token}`])
      ).status,
    ).toBe(403);
  });

  it('serves immutable consultation invoices and authentic PDFKit receipts for Paid records while rejecting Unpaid records with 409', async () => {
    const harness = createPaymentHistoryHarness();

    // Unpaid/failed transaction -> 409 UNPAID_TRANSACTION
    const unpaidInvoice = await request(harness.app)
      .get('/api/payments/pay-failed-old/invoice')
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(unpaidInvoice.status).toBe(409);
    expect(unpaidInvoice.body.code).toBe('UNPAID_TRANSACTION');

    // Paid transaction -> immutable invoice snapshot
    const invoiceRes = await request(harness.app)
      .get('/api/payments/pay-paid-curr/invoice')
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(invoiceRes.status).toBe(200);
    expect(invoiceRes.body.data).toMatchObject({
      invoiceNumber: 'INV-2026-849201',
      transactionId: 'CS-SSL-20261227-PAID01',
      doctorRegistrationNumber: 'BMDC-A-41290',
      consultationFee: 1500,
      totalPaid: 1500,
      paymentStatus: 'Paid',
      isSandbox: true,
    });

    // Official PDF receipt download for assigned patient
    const pdfRes = await request(harness.app)
      .get('/api/payments/pay-paid-curr/receipt')
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['content-disposition']).toContain('CareSync-Invoice-INV-2026-849201.pdf');
    expect(pdfRes.headers['x-content-type-options']).toBe('nosniff');
    expect(pdfRes.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(pdfRes.body).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Other patient cannot download receipt (403)
    expect(
      (
        await request(harness.app)
          .get('/api/payments/pay-paid-curr/receipt')
          .set('Cookie', [`caresync_access=${harness.p2.token}`])
      ).status,
    ).toBe(403);

    // Admin can audit transactions & download verified receipts cleanly
    const adminList = await request(harness.app)
      .get('/api/admin/transactions')
      .set('Cookie', [`caresync_access=${harness.admin.token}`]);
    expect(adminList.status).toBe(200);
    expect(adminList.body.summary).toEqual({
      totalVerifiedRevenue: 2700,
      successfulCount: 2,
      pendingCount: 0,
      failedCount: 1,
      cancelledCount: 0,
      refundedCount: 0,
      currency: 'BDT',
    });
    expect(adminList.body.data[0]).toMatchObject({
      transactionId: 'CS-SSL-20261227-PAID01',
      bookingReference: 'CS-APT-100001',
      transactionStatus: 'Successful',
      gatewayOutcome: 'SUCCESS',
      verificationStatus: 'Server Verified',
      patient: { id: harness.p1.user._id, name: 'Nusrat Jahan', email: 'nusrat@test.com' },
      doctor: { id: 'doc-1', name: 'Dr. Ayesha Rahman', department: 'Cardiology' },
    });
    expect(adminList.body.data[0].valId).toBeUndefined();
    expect(adminList.body.data[0].bankTranId).toBeUndefined();

    const adminDetail = await request(harness.app)
      .get('/api/admin/transactions/pay-paid-curr')
      .set('Cookie', [`caresync_access=${harness.admin.token}`]);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body.data).toMatchObject({
      bookingReference: 'CS-APT-100001',
      transactionStatus: 'Successful',
      gatewayReference: 'CS-REF-PAID01',
      serviceFee: 0,
      discount: 0,
      appointmentStatus: 'Confirmed',
      patient: { name: 'Nusrat Jahan' },
      doctor: { name: 'Dr. Ayesha Rahman', department: 'Cardiology' },
    });
    expect(Array.isArray(adminDetail.body.data.timeline)).toBe(true);
    expect(adminDetail.body.data.timeline.length).toBeGreaterThanOrEqual(2);
    expect(adminDetail.body.data.valId).toBeUndefined();
    expect(adminDetail.body.data.bankTranId).toBeUndefined();

    const adminReceipt = await request(harness.app)
      .get('/api/payments/pay-paid-curr/receipt')
      .set('Cookie', [`caresync_access=${harness.admin.token}`]);
    expect(adminReceipt.status).toBe(200);
    expect(Buffer.from(adminReceipt.body).subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });
});
