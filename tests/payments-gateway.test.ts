import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import type { AccountStatus, UserRole } from '../src/constants/app.constants.js';
import { createAuthenticateMiddleware } from '../src/middlewares/authenticate.js';
import type { StoredAppointmentRecord } from '../src/modules/appointments/appointment.service.js';
import type {
  PaymentRepository,
  StoredPaymentRecord,
} from '../src/modules/payments/payment.service.js';
import type { SSLCommerzValidationResult } from '../src/utils/sslcommerz.js';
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

export function createPaymentTestHarness(options?: {
  validateTransaction?: (valId: string) => Promise<SSLCommerzValidationResult>;
  enableCsrfProtection?: boolean;
}) {
  const fixedNow = new Date('2026-12-27T04:02:00.000Z');
  const users = new Map<string, TestUser>();
  const appointments = new Map<string, StoredAppointmentRecord>();
  const payments = new Map<string, StoredPaymentRecord>();
  const bookedSlotIds = new Set<string>();

  function addUser(name: string, email: string, role: UserRole) {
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
    };
    users.set(id, user);
    const token = generateAccessToken(
      { sub: id, role, tokenVersion: 0 },
      { secret: TEST_JWT_SECRET },
    );
    return { user, token };
  }

  const p1 = addUser('Nusrat Jahan', 'nusrat@test.com', 'patient');
  const p2 = addUser('Other Patient', 'other@test.com', 'patient');
  const admin = addUser('Admin Auditor', 'admin@test.com', 'admin');

  const aptId = crypto.randomBytes(12).toString('hex');
  appointments.set(aptId, {
    _id: aptId,
    appointmentReference: 'CS-APT-849201',
    slotId: 'slot-pay-1',
    patientId: p1.user._id,
    patientName: p1.user.name,
    patientEmail: p1.user.email,
    patientPhone: '+8801711223344',
    doctorId: 'doc-prof-1',
    doctorUserId: 'doc-user-1',
    doctorName: 'Dr. Ayesha Rahman',
    departmentId: 'dept-cardiology',
    departmentName: 'Cardiology',
    doctorQualifications: ['MBBS', 'FCPS'],
    doctorRegistrationNumber: 'BMDC-A-41290',
    doctorIsVerified: true,
    clinicName: 'CareSync Heart Center',
    clinicAddress: '18/F Panthapath, Dhaka',
    clinicCity: 'Dhaka',
    consultationMode: 'Online',
    consultationFee: 1500,
    currency: 'BDT',
    startAt: new Date('2026-12-27T04:30:00.000Z'),
    endAt: new Date('2026-12-27T05:00:00.000Z'),
    symptoms: 'Routine cardiology follow-up.',
    appointmentStatus: 'Pending',
    paymentStatus: 'Unpaid',
    consultationProgress: 'Pending',
    attendance: 'Not Marked',
    reservationExpiresAt: new Date('2026-12-27T04:12:00.000Z'),
    paymentProcessing: false,
    hasPrescription: false,
    hasConsultationNotes: false,
    hasReview: false,
    version: 1,
    createdAt: new Date('2026-12-27T04:00:00.000Z'),
    updatedAt: new Date('2026-12-27T04:00:00.000Z'),
  });

  const repo: PaymentRepository = {
    async findAppointmentById(appointmentId) {
      const a = appointments.get(appointmentId);
      return a ? { ...a } : null;
    },
    async findPaymentByIdempotencyKey(patientId, idempotencyKey) {
      for (const p of payments.values()) {
        if (String(p.patientId) === patientId && p.idempotencyKey === idempotencyKey) {
          return { ...p };
        }
      }
      return null;
    },
    async findPaymentByReference(ref) {
      for (const p of payments.values()) {
        if (p.paymentReference === ref) return { ...p };
      }
      return null;
    },
    async findPaymentByTransactionId(tranId) {
      for (const p of payments.values()) {
        if (p.transactionId === tranId) return { ...p };
      }
      return null;
    },
    async findPaymentByIdOrRefOrTran(identifier) {
      for (const p of payments.values()) {
        if (
          String(p._id) === identifier ||
          p.paymentReference === identifier ||
          p.transactionId === identifier
        ) {
          return { ...p };
        }
      }
      return null;
    },
    async findPaymentsByPatient(patientId) {
      return [...payments.values()]
        .filter((p) => String(p.patientId) === patientId)
        .map((p) => ({ ...p }));
    },
    async findAllPayments() {
      return [...payments.values()].map((p) => ({ ...p }));
    },
    async findPendingAppointmentsByPatient(patientId) {
      return [...appointments.values()]
        .filter(
          (a) =>
            String(a.patientId) === patientId &&
            a.appointmentStatus === 'Pending' &&
            a.paymentStatus === 'Unpaid',
        )
        .map((a) => ({ ...a }));
    },
    async createPayment(payload) {
      const id = crypto.randomBytes(12).toString('hex');
      const created: StoredPaymentRecord = {
        ...payload,
        _id: id,
        createdAt: new Date(fixedNow),
        updatedAt: new Date(fixedNow),
      };
      payments.set(id, created);
      return { ...created };
    },
    async setAppointmentPaymentProcessing(appointmentId, processing) {
      const a = appointments.get(appointmentId);
      if (a) a.paymentProcessing = processing;
    },
    async markPaymentVerifiedAndConfirmAppointment({
      paymentId,
      appointmentId,
      slotId,
      invoiceNumber,
      valId,
      bankTranId,
      paymentMethod,
      paidAt,
      requiresReconciliation,
    }) {
      const p = payments.get(paymentId);
      if (!p) return null;
      p.paymentStatus = 'Paid';
      p.gatewayStatus = requiresReconciliation ? 'REQUIRES_RECONCILIATION' : 'SUCCESS';
      p.invoiceNumber = requiresReconciliation ? null : invoiceNumber;
      p.valId = valId;
      p.bankTranId = bankTranId ?? null;
      p.paymentMethod = paymentMethod;
      p.paidAt = paidAt;
      p.issuedAt = requiresReconciliation ? null : paidAt;
      p.totalPaid = p.amount;

      const apt = appointments.get(appointmentId);
      if (apt) {
        apt.paymentProcessing = false;
        if (!requiresReconciliation) {
          apt.appointmentStatus = 'Confirmed';
          apt.paymentStatus = 'Paid';
          apt.paymentId = paymentId;
          apt.paymentReference = p.paymentReference;
          apt.transactionId = p.transactionId;
          apt.paidAt = paidAt;
          apt.confirmedAt = paidAt;
          bookedSlotIds.add(slotId);
        }
      }
      return { ...p };
    },
    async markPaymentFailedOrCancelled({ paymentId, appointmentId, gatewayStatus }) {
      const p = payments.get(paymentId);
      if (!p) return null;
      if (p.paymentStatus === 'Unpaid') {
        p.gatewayStatus = gatewayStatus;
      }
      const apt = appointments.get(appointmentId);
      if (apt) apt.paymentProcessing = false;
      return { ...p };
    },
  };

  const initiateSession = vi.fn(async () => ({
    gatewayUrl: 'https://sandbox.sslcommerz.com/EasyCheckOut/test-session-123',
    sessionKey: 'ssl-session-123',
  }));

  const validateTransaction = vi.fn(async ({ valId }: { valId: string }) => {
    if (options?.validateTransaction) {
      return options.validateTransaction(valId);
    }
    const latest = [...payments.values()].at(-1)!;
    return {
      valid: true,
      status: 'VALID',
      tranId: latest.transactionId,
      valId,
      amount: latest.amount,
      currency: 'BDT',
      bankTranId: 'BANK-998877',
      cardType: 'bKash',
    };
  });

  const authenticateMiddleware = createAuthenticateMiddleware({
    findUserById: async (userId) => {
      const u = users.get(userId);
      return u ? { ...u } : null;
    },
    getJwtSecret: () => TEST_JWT_SECRET,
    getCookieName: () => 'caresync_access',
  });

  const app = createApp({
    isProduction: false,
    enableRateLimit: false,
    enableCsrfProtection: options?.enableCsrfProtection ?? true,
    allowedOrigins: ['http://localhost:3000'],
    paymentRouterOptions: {
      authenticateMiddleware,
      serviceDeps: {
        repo,
        getNow: () => fixedNow,
        getGatewayConfig: () => ({
          storeId: 'caresync_sandbox',
          storePassword: 'sandbox_secret_password',
          isLive: false,
        }),
        getUrls: () => ({
          clientUrl: 'http://localhost:3000',
          serverUrl: 'http://localhost:5000',
        }),
        initiateSession,
        validateTransaction,
      },
    },
  });

  return {
    app,
    aptId,
    p1,
    p2,
    admin,
    appointments,
    payments,
    bookedSlotIds,
    initiateSession,
    validateTransaction,
  };
}

describe('SSLCommerz Sandbox Payment Gateway Integration (/api/payments)', () => {
  it('initiates payment, validates server-to-server callback across CSRF boundary, confirms appointment idempotently, and checks ownership', async () => {
    const harness = createPaymentTestHarness({ enableCsrfProtection: true });

    // Non-owner blocked from initiating payment
    const otherInit = await request(harness.app)
      .post('/api/payments/initiate')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`caresync_access=${harness.p2.token}`])
      .send({ appointmentId: harness.aptId });
    expect(otherInit.status).toBe(403);

    // Owner initiates payment session
    const initRes = await request(harness.app)
      .post('/api/payments/initiate')
      .set('Origin', 'http://localhost:3000')
      .set('Idempotency-Key', 'pay-idem-0001')
      .set('Cookie', [`caresync_access=${harness.p1.token}`])
      .send({ appointmentId: harness.aptId });

    expect(initRes.status).toBe(201);
    expect(initRes.body.data.gatewayUrl).toBe(
      'https://sandbox.sslcommerz.com/EasyCheckOut/test-session-123',
    );
    const paymentRef = initRes.body.data.paymentReference as string;
    const storedPayment = [...harness.payments.values()][0]!;

    // Simulate cross-site browser POST callback from SSLCommerz sandbox (must pass CSRF exemption!)
    const successRes = await request(harness.app)
      .post('/api/payments/success')
      .set('Origin', 'https://sandbox.sslcommerz.com')
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Cookie', [`caresync_access=${harness.p1.token}`])
      .type('form')
      .send({ tran_id: storedPayment.transactionId, val_id: 'VAL-123456' });

    expect(successRes.status).toBe(302);
    expect(successRes.headers.location).toBe(
      `http://localhost:3000/success?ref=${encodeURIComponent(paymentRef)}`,
    );
    expect(harness.validateTransaction).toHaveBeenCalledTimes(1);
    expect(harness.bookedSlotIds.has('slot-pay-1')).toBe(true);

    // Duplicate IPN delivery is idempotent and does NOT call validation API again
    const ipnRes = await request(harness.app)
      .post('/api/payments/ipn')
      .type('form')
      .send({ tran_id: storedPayment.transactionId, val_id: 'VAL-123456' });
    expect(ipnRes.status).toBe(200);
    expect(ipnRes.body.data.verified).toBe(true);
    expect(harness.validateTransaction).toHaveBeenCalledTimes(1);

    // Patient verifies authoritative status via GET /api/payments/status/:reference
    const statusRes = await request(harness.app)
      .get(`/api/payments/status/${paymentRef}`)
      .set('Cookie', [`caresync_access=${harness.p1.token}`]);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data).toMatchObject({
      paymentReference: paymentRef,
      paymentStatus: 'Paid',
      gatewayStatus: 'SUCCESS',
      appointmentStatus: 'Confirmed',
      amount: 1500,
      currency: 'BDT',
      canRetry: false,
    });

    // Another patient cannot inspect status (403)
    expect(
      (
        await request(harness.app)
          .get(`/api/payments/status/${paymentRef}`)
          .set('Cookie', [`caresync_access=${harness.p2.token}`])
      ).status,
    ).toBe(403);
  });

  it('rejects tampered validation amounts, supports fail/cancel retries, and marks late post-cancellation payments as REQUIRES_RECONCILIATION', async () => {
    // 1. Tampered amount test
    const tamperedHarness = createPaymentTestHarness({
      validateTransaction: async (valId) => {
        const latest = [...tamperedHarness.payments.values()][0]!;
        return {
          valid: true,
          status: 'VALID',
          tranId: latest.transactionId,
          valId,
          amount: 1, // tampered! Expected 1500
          currency: 'BDT',
        };
      },
    });

    const init1 = await request(tamperedHarness.app)
      .post('/api/payments/initiate')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`caresync_access=${tamperedHarness.p1.token}`])
      .send({ appointmentId: tamperedHarness.aptId });
    const ref1 = init1.body.data.paymentReference as string;
    const p1Rec = [...tamperedHarness.payments.values()][0]!;

    const tamperedCallback = await request(tamperedHarness.app)
      .post('/api/payments/success')
      .type('form')
      .send({ tran_id: p1Rec.transactionId, val_id: 'VAL-TAMPER' });
    expect(tamperedCallback.status).toBe(302);
    expect(tamperedCallback.headers.location).toBe(
      `http://localhost:3000/fail?ref=${encodeURIComponent(ref1)}`,
    );
    expect(tamperedHarness.appointments.get(tamperedHarness.aptId)?.paymentStatus).toBe('Unpaid');

    // 2. Cancel callback preserves active reservation hold for retry (canRetry: true)
    const cancelHarness = createPaymentTestHarness();
    const init2 = await request(cancelHarness.app)
      .post('/api/payments/initiate')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`caresync_access=${cancelHarness.p1.token}`])
      .send({ appointmentId: cancelHarness.aptId });
    const ref2 = init2.body.data.paymentReference as string;
    const p2Rec = [...cancelHarness.payments.values()][0]!;

    const cancelRes = await request(cancelHarness.app)
      .post('/api/payments/cancel')
      .type('form')
      .send({ tran_id: p2Rec.transactionId });
    expect(cancelRes.status).toBe(302);
    expect(cancelRes.headers.location).toBe(
      `http://localhost:3000/cancel?ref=${encodeURIComponent(ref2)}`,
    );

    const statusAfterCancel = await request(cancelHarness.app)
      .get(`/api/payments/status/${ref2}`)
      .set('Cookie', [`caresync_access=${cancelHarness.p1.token}`]);
    expect(statusAfterCancel.body.data).toMatchObject({
      paymentStatus: 'Unpaid',
      gatewayStatus: 'CANCELLED',
      canRetry: true,
    });

    // 3. Late payment arriving after appointment was already cancelled -> REQUIRES_RECONCILIATION without double-booking slot
    const lateHarness = createPaymentTestHarness();
    const init3 = await request(lateHarness.app)
      .post('/api/payments/initiate')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`caresync_access=${lateHarness.p1.token}`])
      .send({ appointmentId: lateHarness.aptId });
    const p3Rec = [...lateHarness.payments.values()][0]!;

    // Appointment cancelled before gateway IPN arrives
    lateHarness.appointments.get(lateHarness.aptId)!.appointmentStatus = 'Cancelled';

    const lateIpn = await request(lateHarness.app)
      .post('/api/payments/ipn')
      .type('form')
      .send({ tran_id: p3Rec.transactionId, val_id: 'VAL-LATE' });
    expect(lateIpn.status).toBe(200);
    expect(lateHarness.bookedSlotIds.size).toBe(0);

    const lateStatus = await request(lateHarness.app)
      .get(`/api/payments/status/${init3.body.data.paymentReference as string}`)
      .set('Cookie', [`caresync_access=${lateHarness.p1.token}`]);
    expect(lateStatus.body.data).toMatchObject({
      paymentStatus: 'Paid',
      gatewayStatus: 'REQUIRES_RECONCILIATION',
      appointmentStatus: 'Cancelled',
    });
  });
});
