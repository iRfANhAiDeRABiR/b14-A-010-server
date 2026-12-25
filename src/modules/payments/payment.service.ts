import crypto from 'node:crypto';
import { Types } from 'mongoose';

import { getEnv } from '../../config/env.js';
import {
  DOMAIN_CONVENTIONS,
  ERROR_CODES,
  type ConsultationMode,
  type PaymentGatewayStatus,
  type PaymentStatus,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import { formatUtcToDhakaDate } from '../../utils/dhakaTime.js';
import {
  initiateSSLCommerzSession,
  validateSSLCommerzTransaction,
  type SSLCommerzConfig,
  type SSLCommerzInitRequest,
  type SSLCommerzInitResult,
  type SSLCommerzValidationResult,
} from '../../utils/sslcommerz.js';
import { Appointment } from '../appointments/appointment.model.js';
import type { StoredAppointmentRecord } from '../appointments/appointment.service.js';
import { ConsultationSlot } from '../slots/slot.model.js';
import { withDoctorScheduleLock } from '../slots/slot.service.js';
import type {
  InitiatePaymentResultDto,
  InvoiceAdditionalCharge,
  PaymentStatusDto,
} from './payment.interface.js';
import { Payment } from './payment.model.js';

export interface StoredPaymentRecord {
  _id: { toString(): string } | string;
  transactionId: string;
  paymentReference: string;
  invoiceNumber?: string | null;
  appointmentId: { toString(): string } | string;
  appointmentReference: string;
  patientId: { toString(): string } | string;
  patientName: string;
  patientEmail: string;
  doctorId: { toString(): string } | string;
  doctorName: string;
  doctorRegistrationNumber?: string | null;
  departmentName: string;
  doctorProfileImage?: string | null;
  clinicName?: string | null;
  clinicAddress?: string | null;
  consultationMode: ConsultationMode;
  appointmentStartAt: Date | string;
  appointmentEndAt: Date | string;
  amount: number;
  consultationFee: number;
  additionalCharges: InvoiceAdditionalCharge[];
  totalPaid: number;
  currency: string;
  paymentStatus: PaymentStatus;
  gatewayStatus: PaymentGatewayStatus;
  paymentMethod?: string | null;
  gatewayProvider: string;
  isSandbox: boolean;
  valId?: string | null;
  bankTranId?: string | null;
  idempotencyKey?: string | null;
  paidAt?: Date | string | null;
  issuedAt?: Date | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface PaymentRepository {
  findAppointmentById(appointmentId: string): Promise<StoredAppointmentRecord | null>;
  findPaymentByIdempotencyKey(
    patientId: string,
    idempotencyKey: string,
  ): Promise<StoredPaymentRecord | null>;
  findPaymentByReference(paymentReference: string): Promise<StoredPaymentRecord | null>;
  findPaymentByTransactionId(transactionId: string): Promise<StoredPaymentRecord | null>;
  findPaymentByIdOrRefOrTran(identifier: string): Promise<StoredPaymentRecord | null>;
  findPaymentsByPatient(patientId: string): Promise<StoredPaymentRecord[]>;
  findAllPayments(): Promise<StoredPaymentRecord[]>;
  findPendingAppointmentsByPatient(patientId: string): Promise<StoredAppointmentRecord[]>;
  createPayment(
    payload: Omit<StoredPaymentRecord, '_id' | 'createdAt' | 'updatedAt'>,
  ): Promise<StoredPaymentRecord>;
  setAppointmentPaymentProcessing(appointmentId: string, processing: boolean): Promise<void>;
  markPaymentVerifiedAndConfirmAppointment(params: {
    paymentId: string;
    appointmentId: string;
    slotId: string;
    invoiceNumber: string;
    valId: string;
    bankTranId?: string;
    paymentMethod: string;
    paidAt: Date;
    requiresReconciliation: boolean;
  }): Promise<StoredPaymentRecord | null>;
  markPaymentFailedOrCancelled(params: {
    paymentId: string;
    appointmentId: string;
    gatewayStatus: 'FAILED' | 'CANCELLED';
  }): Promise<StoredPaymentRecord | null>;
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

function generateTransactionId(now: Date): string {
  const datePart = formatUtcToDhakaDate(now).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CS-SSL-${datePart}-${rand}`;
}

function generatePaymentReference(): string {
  return `CS-REF-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

function generateInvoiceNumber(now: Date): string {
  const year = formatUtcToDhakaDate(now).slice(0, 4);
  const seq = crypto.randomInt(100000, 999999);
  return `INV-${year}-${seq}`;
}

function formatPaymentMethodLabel(validation: SSLCommerzValidationResult): string {
  const channel = validation.cardType || validation.cardBrand || validation.cardIssuer;
  if (channel?.trim()) {
    return `SSLCommerz (${channel.trim()})`;
  }
  return 'SSLCommerz';
}

export const mongoosePaymentRepo: PaymentRepository = {
  async findAppointmentById(appointmentId) {
    if (!Types.ObjectId.isValid(appointmentId)) return null;
    return Appointment.findById(appointmentId).lean<StoredAppointmentRecord | null>();
  },

  async findPaymentByIdempotencyKey(patientId, idempotencyKey) {
    if (!Types.ObjectId.isValid(patientId)) return null;
    return Payment.findOne({
      patientId: new Types.ObjectId(patientId),
      idempotencyKey,
    }).lean<StoredPaymentRecord | null>();
  },

  async findPaymentByReference(paymentReference) {
    return Payment.findOne({ paymentReference }).lean<StoredPaymentRecord | null>();
  },

  async findPaymentByTransactionId(transactionId) {
    return Payment.findOne({ transactionId }).lean<StoredPaymentRecord | null>();
  },

  async findPaymentByIdOrRefOrTran(identifier) {
    const trimmed = identifier.trim();
    const orClauses: Record<string, unknown>[] = [
      { paymentReference: trimmed },
      { transactionId: trimmed },
    ];
    if (Types.ObjectId.isValid(trimmed)) {
      orClauses.unshift({ _id: new Types.ObjectId(trimmed) });
    }
    return Payment.findOne({ $or: orClauses }).lean<StoredPaymentRecord | null>();
  },

  async findPaymentsByPatient(patientId) {
    if (!Types.ObjectId.isValid(patientId)) return [];
    return Payment.find({ patientId: new Types.ObjectId(patientId) })
      .sort({ createdAt: -1, _id: -1 })
      .lean<StoredPaymentRecord[]>();
  },

  async findAllPayments() {
    return Payment.find({}).sort({ createdAt: -1, _id: -1 }).lean<StoredPaymentRecord[]>();
  },

  async findPendingAppointmentsByPatient(patientId) {
    if (!Types.ObjectId.isValid(patientId)) return [];
    return Appointment.find({
      patientId: new Types.ObjectId(patientId),
      appointmentStatus: 'Pending',
      paymentStatus: 'Unpaid',
    }).lean<StoredAppointmentRecord[]>();
  },

  async createPayment(payload) {
    const created = await Payment.create({
      ...payload,
      appointmentId: new Types.ObjectId(payload.appointmentId.toString()),
      patientId: new Types.ObjectId(payload.patientId.toString()),
      doctorId: new Types.ObjectId(payload.doctorId.toString()),
    });
    return created.toObject() as unknown as StoredPaymentRecord;
  },

  async setAppointmentPaymentProcessing(appointmentId, processing) {
    if (!Types.ObjectId.isValid(appointmentId)) return;
    await Appointment.updateOne(
      { _id: new Types.ObjectId(appointmentId) },
      { $set: { paymentProcessing: processing } },
    );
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
    const updatedPayment = await Payment.findOneAndUpdate(
      { _id: new Types.ObjectId(paymentId), paymentStatus: 'Unpaid' },
      {
        $set: {
          paymentStatus: 'Paid',
          gatewayStatus: requiresReconciliation ? 'REQUIRES_RECONCILIATION' : 'SUCCESS',
          invoiceNumber: requiresReconciliation ? null : invoiceNumber,
          valId,
          bankTranId: bankTranId ?? null,
          paymentMethod,
          paidAt,
          issuedAt: requiresReconciliation ? null : paidAt,
        },
      },
      { new: true },
    ).lean<StoredPaymentRecord | null>();

    if (!updatedPayment) {
      return Payment.findById(paymentId).lean<StoredPaymentRecord | null>();
    }

    await Payment.updateOne(
      { _id: new Types.ObjectId(updatedPayment._id.toString()) },
      { $set: { totalPaid: updatedPayment.amount } },
    );
    updatedPayment.totalPaid = updatedPayment.amount;

    if (!requiresReconciliation) {
      await Appointment.updateOne(
        { _id: new Types.ObjectId(appointmentId) },
        {
          $set: {
            appointmentStatus: 'Confirmed',
            paymentStatus: 'Paid',
            paymentProcessing: false,
            paymentId: new Types.ObjectId(paymentId),
            paymentReference: updatedPayment.paymentReference,
            transactionId: updatedPayment.transactionId,
            paidAt,
            confirmedAt: paidAt,
          },
          $inc: { version: 1 },
        },
      );

      if (Types.ObjectId.isValid(slotId)) {
        await ConsultationSlot.updateOne(
          {
            _id: new Types.ObjectId(slotId),
            appointmentId: new Types.ObjectId(appointmentId),
          },
          { $set: { status: 'booked', holdExpiresAt: null } },
        );
      }
    } else {
      await Appointment.updateOne(
        { _id: new Types.ObjectId(appointmentId) },
        { $set: { paymentProcessing: false } },
      );
    }

    return updatedPayment;
  },

  async markPaymentFailedOrCancelled({ paymentId, appointmentId, gatewayStatus }) {
    const updated = await Payment.findOneAndUpdate(
      { _id: new Types.ObjectId(paymentId), paymentStatus: 'Unpaid' },
      { $set: { gatewayStatus } },
      { new: true },
    ).lean<StoredPaymentRecord | null>();

    if (Types.ObjectId.isValid(appointmentId)) {
      await Appointment.updateOne(
        { _id: new Types.ObjectId(appointmentId) },
        { $set: { paymentProcessing: false } },
      );
    }

    return updated ?? Payment.findById(paymentId).lean<StoredPaymentRecord | null>();
  },
};

export interface PaymentGatewayServiceDependencies {
  repo?: PaymentRepository;
  getNow?: () => Date;
  getGatewayConfig?: () => SSLCommerzConfig;
  getUrls?: () => { clientUrl: string; serverUrl: string };
  initiateSession?: (params: SSLCommerzInitRequest) => Promise<SSLCommerzInitResult>;
  validateTransaction?: (params: {
    config: SSLCommerzConfig;
    valId: string;
  }) => Promise<SSLCommerzValidationResult>;
}

export function createPaymentGatewayService(deps: PaymentGatewayServiceDependencies = {}) {
  const repo = deps.repo ?? mongoosePaymentRepo;
  const getNow = deps.getNow ?? (() => new Date());
  const getGatewayConfig =
    deps.getGatewayConfig ??
    (() => {
      const env = getEnv();
      return {
        storeId: env.sslcommerzStoreId,
        storePassword: env.sslcommerzStorePassword,
        isLive: env.sslcommerzIsLive,
      };
    });
  const getUrls =
    deps.getUrls ??
    (() => {
      const env = getEnv();
      return { clientUrl: env.clientUrl, serverUrl: env.serverUrl };
    });
  const initiateSession = deps.initiateSession ?? initiateSSLCommerzSession;
  const validateTransaction = deps.validateTransaction ?? validateSSLCommerzTransaction;

  return {
    async initiatePayment(params: {
      patientUserId: string;
      appointmentId: string;
      idempotencyKey?: string;
    }): Promise<InitiatePaymentResultDto> {
      const now = getNow();
      const trimmedKey = params.idempotencyKey?.trim();

      if (trimmedKey) {
        const existing = await repo.findPaymentByIdempotencyKey(params.patientUserId, trimmedKey);
        if (existing) {
          if (String(existing.appointmentId) !== params.appointmentId) {
            throw AppError.conflict(
              'This Idempotency-Key was already used for a different appointment.',
              ERROR_CODES.IDEMPOTENCY_CONFLICT,
            );
          }
          if (existing.paymentStatus === 'Paid') {
            throw AppError.conflict(
              'This appointment has already been paid.',
              ERROR_CODES.ALREADY_PAID,
            );
          }
        }
      }

      const appointment = await repo.findAppointmentById(params.appointmentId);
      if (!appointment) {
        throw AppError.notFound('Appointment not found.', ERROR_CODES.NOT_FOUND);
      }
      if (String(appointment.patientId) !== params.patientUserId) {
        throw AppError.forbidden('You do not have permission to pay for this appointment.');
      }

      if (appointment.paymentStatus === 'Paid' || appointment.appointmentStatus === 'Confirmed') {
        throw AppError.conflict(
          'This appointment has already been paid and confirmed.',
          ERROR_CODES.ALREADY_PAID,
        );
      }
      if (appointment.appointmentStatus === 'Cancelled') {
        throw AppError.conflict(
          'This appointment reservation has been cancelled.',
          ERROR_CODES.APPOINTMENT_CANCELLED,
        );
      }
      if (
        appointment.reservationExpiresAt &&
        toDate(appointment.reservationExpiresAt).getTime() <= now.getTime()
      ) {
        throw new AppError(
          410,
          'This appointment reservation has expired. Please select a new consultation slot.',
          ERROR_CODES.RESERVATION_EXPIRED,
        );
      }

      const config = getGatewayConfig();
      const { serverUrl } = getUrls();
      const transactionId = generateTransactionId(now);
      const paymentReference = generatePaymentReference();

      const gatewayResult = await initiateSession({
        config,
        transactionId,
        amount: appointment.consultationFee,
        currency: appointment.currency || DOMAIN_CONVENTIONS.CURRENCY,
        successUrl: `${serverUrl}/api/payments/success`,
        failUrl: `${serverUrl}/api/payments/fail`,
        cancelUrl: `${serverUrl}/api/payments/cancel`,
        ipnUrl: `${serverUrl}/api/payments/ipn`,
        customerName: appointment.patientName,
        customerEmail: appointment.patientEmail,
        customerPhone: appointment.patientPhone ?? '01700000000',
        productName: `CareSync Consultation - ${appointment.doctorName}`,
        productCategory: appointment.departmentName || 'Telehealth',
      });

      const created = await repo.createPayment({
        transactionId,
        paymentReference,
        invoiceNumber: null,
        appointmentId: String(appointment._id),
        appointmentReference: appointment.appointmentReference,
        patientId: String(appointment.patientId),
        patientName: appointment.patientName,
        patientEmail: appointment.patientEmail,
        doctorId: String(appointment.doctorId),
        doctorName: appointment.doctorName,
        doctorRegistrationNumber: appointment.doctorRegistrationNumber ?? null,
        departmentName: appointment.departmentName,
        doctorProfileImage: appointment.doctorProfileImage ?? null,
        clinicName: appointment.clinicName ?? null,
        clinicAddress: appointment.clinicAddress ?? null,
        consultationMode: appointment.consultationMode,
        appointmentStartAt: toDate(appointment.startAt),
        appointmentEndAt: toDate(appointment.endAt),
        amount: appointment.consultationFee,
        consultationFee: appointment.consultationFee,
        additionalCharges: [],
        totalPaid: 0,
        currency: appointment.currency || DOMAIN_CONVENTIONS.CURRENCY,
        paymentStatus: 'Unpaid',
        gatewayStatus: 'PENDING',
        paymentMethod: null,
        gatewayProvider: 'SSLCommerz',
        isSandbox: !config.isLive,
        valId: null,
        bankTranId: null,
        idempotencyKey: trimmedKey ?? null,
        paidAt: null,
        issuedAt: null,
      });

      await repo.setAppointmentPaymentProcessing(String(appointment._id), true);

      return {
        paymentId: String(created._id),
        paymentReference: created.paymentReference,
        gatewayUrl: gatewayResult.gatewayUrl,
        expiresAt: toNullableIso(appointment.reservationExpiresAt),
      };
    },

    async getPaymentStatusByReference(
      patientUserId: string,
      paymentReference: string,
    ): Promise<PaymentStatusDto> {
      const now = getNow();
      const payment = await repo.findPaymentByReference(paymentReference.trim());
      if (!payment) {
        throw AppError.notFound('Payment reference not found.', ERROR_CODES.NOT_FOUND);
      }
      if (String(payment.patientId) !== patientUserId) {
        throw AppError.forbidden('You do not have permission to view this payment status.');
      }

      const appointment = await repo.findAppointmentById(String(payment.appointmentId));
      const holdStillActive = Boolean(
        appointment &&
        appointment.appointmentStatus === 'Pending' &&
        appointment.paymentStatus === 'Unpaid' &&
        (!appointment.reservationExpiresAt ||
          toDate(appointment.reservationExpiresAt).getTime() > now.getTime()),
      );

      const canRetry =
        payment.paymentStatus === 'Unpaid' &&
        holdStillActive &&
        (payment.gatewayStatus === 'FAILED' ||
          payment.gatewayStatus === 'CANCELLED' ||
          payment.gatewayStatus === 'PENDING');

      return {
        paymentId: String(payment._id),
        paymentReference: payment.paymentReference,
        transactionId: payment.transactionId,
        appointmentId: String(payment.appointmentId),
        appointmentReference: payment.appointmentReference,
        paymentStatus: payment.paymentStatus,
        gatewayStatus: payment.gatewayStatus,
        appointmentStatus: appointment?.appointmentStatus ?? 'Pending',
        consultationProgress: appointment?.consultationProgress ?? 'Pending',
        amount: payment.amount,
        currency: payment.currency || DOMAIN_CONVENTIONS.CURRENCY,
        paidAt: toNullableIso(payment.paidAt),
        canRetry,
        doctor: {
          id: String(payment.doctorId),
          name: payment.doctorName,
          departmentName: payment.departmentName,
        },
        consultationMode: payment.consultationMode,
        startAt: toIso(payment.appointmentStartAt),
        endAt: toIso(payment.appointmentEndAt),
        reservationExpiresAt: toNullableIso(appointment?.reservationExpiresAt),
        serverTime: now.toISOString(),
      };
    },

    async handleGatewaySuccessOrIpn(params: {
      tranId: string;
      valId: string;
    }): Promise<{ redirectUrl: string; verified: boolean; paymentReference: string | null }> {
      const { clientUrl } = getUrls();
      const tranId = params.tranId.trim();
      const valId = params.valId.trim();

      if (!tranId) {
        return { redirectUrl: `${clientUrl}/fail`, verified: false, paymentReference: null };
      }

      const payment = await repo.findPaymentByTransactionId(tranId);
      if (!payment) {
        return { redirectUrl: `${clientUrl}/fail`, verified: false, paymentReference: null };
      }

      // Idempotent duplicate callback / IPN guard
      if (payment.paymentStatus === 'Paid') {
        return {
          redirectUrl: `${clientUrl}/success?ref=${encodeURIComponent(payment.paymentReference)}`,
          verified: true,
          paymentReference: payment.paymentReference,
        };
      }

      if (!valId) {
        await repo.markPaymentFailedOrCancelled({
          paymentId: String(payment._id),
          appointmentId: String(payment.appointmentId),
          gatewayStatus: 'FAILED',
        });
        return {
          redirectUrl: `${clientUrl}/fail?ref=${encodeURIComponent(payment.paymentReference)}`,
          verified: false,
          paymentReference: payment.paymentReference,
        };
      }

      const validation = await validateTransaction({
        config: getGatewayConfig(),
        valId,
      });

      const amountMatches = Math.abs(validation.amount - payment.amount) < 0.01;
      const currencyMatches =
        validation.currency.toUpperCase() === (payment.currency || 'BDT').toUpperCase();
      const tranMatches = validation.tranId === payment.transactionId;

      if (!validation.valid || !amountMatches || !currencyMatches || !tranMatches) {
        await repo.markPaymentFailedOrCancelled({
          paymentId: String(payment._id),
          appointmentId: String(payment.appointmentId),
          gatewayStatus: 'FAILED',
        });
        return {
          redirectUrl: `${clientUrl}/fail?ref=${encodeURIComponent(payment.paymentReference)}`,
          verified: false,
          paymentReference: payment.paymentReference,
        };
      }

      const now = getNow();
      await withDoctorScheduleLock(String(payment.doctorId), async () => {
        const latestPayment = await repo.findPaymentByTransactionId(tranId);
        if (!latestPayment || latestPayment.paymentStatus === 'Paid') return;

        const appointment = await repo.findAppointmentById(String(latestPayment.appointmentId));
        const holdExpiredOrCancelled =
          !appointment ||
          appointment.appointmentStatus === 'Cancelled' ||
          (appointment.reservationExpiresAt &&
            toDate(appointment.reservationExpiresAt).getTime() <= now.getTime() &&
            !appointment.paymentProcessing);

        await repo.markPaymentVerifiedAndConfirmAppointment({
          paymentId: String(latestPayment._id),
          appointmentId: String(latestPayment.appointmentId),
          slotId: appointment ? String(appointment.slotId) : '',
          invoiceNumber: generateInvoiceNumber(now),
          valId: validation.valId,
          bankTranId: validation.bankTranId,
          paymentMethod: formatPaymentMethodLabel(validation),
          paidAt: now,
          requiresReconciliation: Boolean(holdExpiredOrCancelled),
        });
      });

      return {
        redirectUrl: `${clientUrl}/success?ref=${encodeURIComponent(payment.paymentReference)}`,
        verified: true,
        paymentReference: payment.paymentReference,
      };
    },

    async handleGatewayFail(tranId: string): Promise<{ redirectUrl: string }> {
      const { clientUrl } = getUrls();
      const payment = tranId.trim() ? await repo.findPaymentByTransactionId(tranId.trim()) : null;

      if (!payment) {
        return { redirectUrl: `${clientUrl}/fail` };
      }

      if (payment.paymentStatus === 'Paid') {
        return {
          redirectUrl: `${clientUrl}/success?ref=${encodeURIComponent(payment.paymentReference)}`,
        };
      }

      await repo.markPaymentFailedOrCancelled({
        paymentId: String(payment._id),
        appointmentId: String(payment.appointmentId),
        gatewayStatus: 'FAILED',
      });

      return {
        redirectUrl: `${clientUrl}/fail?ref=${encodeURIComponent(payment.paymentReference)}`,
      };
    },

    async handleGatewayCancel(tranId: string): Promise<{ redirectUrl: string }> {
      const { clientUrl } = getUrls();
      const payment = tranId.trim() ? await repo.findPaymentByTransactionId(tranId.trim()) : null;

      if (!payment) {
        return { redirectUrl: `${clientUrl}/cancel` };
      }

      if (payment.paymentStatus === 'Paid') {
        return {
          redirectUrl: `${clientUrl}/success?ref=${encodeURIComponent(payment.paymentReference)}`,
        };
      }

      await repo.markPaymentFailedOrCancelled({
        paymentId: String(payment._id),
        appointmentId: String(payment.appointmentId),
        gatewayStatus: 'CANCELLED',
      });

      return {
        redirectUrl: `${clientUrl}/cancel?ref=${encodeURIComponent(payment.paymentReference)}`,
      };
    },
  };
}
