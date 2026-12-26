import {
  DOMAIN_CONVENTIONS,
  ERROR_CODES,
  type AppointmentStatus,
  type UserRole,
} from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import {
  formatUtcToDhakaDate,
  parseDhakaDateBounds,
  parseDhakaMonthBounds,
} from '../../utils/dhakaTime.js';
import { generateInvoiceReceiptPdfBuffer } from '../../utils/invoicePdf.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { USER_ROLE } from '../users/user.constants.js';
import type {
  AdminTransactionDetailsDto,
  AdminTransactionDto,
  AdminTransactionStatusLabel,
  AdminTransactionSummaryDto,
  AdminTransactionTimelineItemDto,
  ConsultationInvoiceDto,
  PatientPaymentHistoryItemDto,
  PatientPaymentSummaryDto,
  PaymentDetailsDto,
} from './payment.interface.js';
import {
  mongoosePaymentRepo,
  type PaymentRepository,
  type StoredPaymentRecord,
} from './payment.service.js';
import type {
  AdminTransactionsQueryInput,
  PatientPaymentsQueryInput,
} from './payment.validation.js';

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

function isInvoiceEligible(payment: StoredPaymentRecord): boolean {
  return (
    payment.paymentStatus === 'Paid' &&
    payment.gatewayStatus !== 'REQUIRES_RECONCILIATION' &&
    Boolean(payment.invoiceNumber)
  );
}

function mapAdminTransactionStatus(payment: StoredPaymentRecord): AdminTransactionStatusLabel {
  if (payment.paymentStatus === 'Paid' && payment.gatewayStatus === 'SUCCESS') {
    return 'Successful';
  }
  if (payment.gatewayStatus === 'FAILED') return 'Failed';
  if (payment.gatewayStatus === 'CANCELLED' || payment.gatewayStatus === 'EXPIRED') {
    return 'Cancelled';
  }
  return 'Pending';
}

function serializeHistoryItem(params: {
  payment: StoredPaymentRecord;
  appointmentStatus: AppointmentStatus;
  latestAppointmentPaid: boolean;
  holdStillActive: boolean;
}): PatientPaymentHistoryItemDto {
  const { payment, appointmentStatus, latestAppointmentPaid, holdStillActive } = params;
  const receiptAvailable = isInvoiceEligible(payment);
  const canRetry =
    !latestAppointmentPaid &&
    payment.paymentStatus === 'Unpaid' &&
    holdStillActive &&
    (payment.gatewayStatus === 'FAILED' ||
      payment.gatewayStatus === 'CANCELLED' ||
      payment.gatewayStatus === 'PENDING');

  return {
    id: String(payment._id),
    paymentReference: payment.paymentReference,
    transactionId: payment.transactionId,
    appointmentId: String(payment.appointmentId),
    appointmentReference: payment.appointmentReference,
    doctor: {
      id: String(payment.doctorId),
      name: payment.doctorName,
      department: payment.departmentName,
      profileImage: payment.doctorProfileImage ?? null,
      registrationNumber: payment.doctorRegistrationNumber ?? null,
      clinicName: payment.clinicName ?? null,
    },
    consultationMode: payment.consultationMode,
    appointmentStatus,
    paymentStatus: payment.paymentStatus,
    gatewayStatus: payment.gatewayStatus,
    amount: payment.amount,
    currency: payment.currency || DOMAIN_CONVENTIONS.CURRENCY,
    paymentMethod: payment.paymentMethod ?? null,
    invoiceNumber: payment.invoiceNumber ?? null,
    paidAt: toNullableIso(payment.paidAt),
    createdAt: toIso(payment.createdAt),
    receiptAvailable,
    canRetry,
    latestAppointmentPaid,
  };
}

function serializeInvoice(payment: StoredPaymentRecord): ConsultationInvoiceDto {
  const start = toDate(payment.appointmentStartAt);
  const end = toDate(payment.appointmentEndAt);
  const durationMinutes = Math.max(10, Math.round((end.getTime() - start.getTime()) / 60_000));

  return {
    invoiceNumber: payment.invoiceNumber!,
    paymentId: String(payment._id),
    transactionId: payment.transactionId,
    appointmentId: String(payment.appointmentId),
    appointmentReference: payment.appointmentReference,
    issuedAt: toIso(payment.issuedAt ?? payment.paidAt ?? payment.createdAt),
    paidAt: toIso(payment.paidAt ?? payment.createdAt),
    currency: payment.currency || DOMAIN_CONVENTIONS.CURRENCY,
    patientName: payment.patientName,
    doctorName: payment.doctorName,
    doctorRegistrationNumber: payment.doctorRegistrationNumber ?? null,
    department: payment.departmentName,
    clinicName: payment.clinicName ?? null,
    clinicAddress: payment.clinicAddress ?? null,
    consultationMode: payment.consultationMode,
    appointmentStartAt: start.toISOString(),
    appointmentEndAt: end.toISOString(),
    durationMinutes,
    consultationFee: payment.consultationFee,
    additionalCharges: payment.additionalCharges ?? [],
    totalPaid: payment.totalPaid > 0 ? payment.totalPaid : payment.amount,
    paymentStatus: 'Paid',
    paymentMethod: payment.paymentMethod || 'SSLCommerz',
    isSandbox: Boolean(payment.isSandbox),
  };
}

function mapVerificationStatus(
  payment: StoredPaymentRecord,
  transactionStatus: AdminTransactionStatusLabel,
): string {
  if (payment.gatewayStatus === 'REQUIRES_RECONCILIATION') {
    return 'Requires Reconciliation';
  }
  if (payment.paymentStatus === 'Paid' && payment.gatewayStatus === 'SUCCESS') {
    return 'Server Verified';
  }
  return transactionStatus;
}

function serializeAdminTransaction(payment: StoredPaymentRecord): AdminTransactionDto {
  const transactionStatus = mapAdminTransactionStatus(payment);
  const paidAtIso = toNullableIso(payment.paidAt);

  return {
    id: String(payment._id),
    transactionId: payment.transactionId,
    bookingReference: payment.appointmentReference,
    paymentReference: payment.paymentReference,
    invoiceNumber: payment.invoiceNumber ?? null,
    appointmentId: String(payment.appointmentId),
    appointmentReference: payment.appointmentReference,
    patient: {
      id: String(payment.patientId),
      name: payment.patientName,
      email: payment.patientEmail ?? null,
    },
    doctor: {
      id: String(payment.doctorId),
      name: payment.doctorName,
      department: payment.departmentName ?? null,
    },
    patientName: payment.patientName,
    patientEmail: payment.patientEmail,
    doctorName: payment.doctorName,
    departmentName: payment.departmentName,
    amount: payment.amount,
    currency: payment.currency || DOMAIN_CONVENTIONS.CURRENCY,
    transactionStatus,
    status: transactionStatus,
    paymentStatus: payment.paymentStatus,
    gatewayOutcome: payment.gatewayStatus,
    gatewayStatus: payment.gatewayStatus,
    verificationStatus: mapVerificationStatus(payment, transactionStatus),
    gateway: payment.gatewayProvider || 'SSLCommerz',
    paymentMethod: payment.paymentMethod ?? null,
    receiptAvailable: isInvoiceEligible(payment),
    paidAt: paidAtIso,
    verifiedAt:
      payment.paymentStatus === 'Paid' && payment.gatewayStatus === 'SUCCESS' ? paidAtIso : null,
    createdAt: toIso(payment.createdAt),
  };
}

export interface PaymentHistoryServiceDependencies {
  repo?: PaymentRepository;
  getNow?: () => Date;
}

export function createPaymentHistoryService(deps: PaymentHistoryServiceDependencies = {}) {
  const repo = deps.repo ?? mongoosePaymentRepo;
  const getNow = deps.getNow ?? (() => new Date());

  return {
    async getPatientPaymentSummary(patientUserId: string): Promise<PatientPaymentSummaryDto> {
      const now = getNow();
      const currentMonthStr = formatUtcToDhakaDate(now).slice(0, 7);
      const { startUtc: monthStart, endUtc: monthEnd } = parseDhakaMonthBounds(currentMonthStr);

      const [payments, pendingAppointments] = await Promise.all([
        repo.findPaymentsByPatient(patientUserId),
        repo.findPendingAppointmentsByPatient(patientUserId),
      ]);

      let totalPaidAmount = 0;
      let paidTransactionCount = 0;
      let currentMonthPaidAmount = 0;

      for (const p of payments) {
        if (p.paymentStatus !== 'Paid' || p.gatewayStatus === 'REQUIRES_RECONCILIATION') {
          continue;
        }
        const verifiedAmount = p.totalPaid > 0 ? p.totalPaid : p.amount;
        totalPaidAmount += verifiedAmount;
        paidTransactionCount += 1;

        if (p.paidAt) {
          const paidMs = toDate(p.paidAt).getTime();
          if (paidMs >= monthStart.getTime() && paidMs <= monthEnd.getTime()) {
            currentMonthPaidAmount += verifiedAmount;
          }
        }
      }

      const activePendingCount = pendingAppointments.filter((a) => {
        if (!a.reservationExpiresAt) return true;
        return toDate(a.reservationExpiresAt).getTime() > now.getTime();
      }).length;

      return {
        totalPaidAmount,
        paidTransactionCount,
        pendingPaymentCount: activePendingCount,
        currentMonthPaidAmount,
        currency: DOMAIN_CONVENTIONS.CURRENCY,
      };
    },

    async listPatientPayments(
      patientUserId: string,
      query: PatientPaymentsQueryInput,
    ): Promise<{ data: PatientPaymentHistoryItemDto[]; meta: PaginationMeta }> {
      const now = getNow();
      const payments = await repo.findPaymentsByPatient(patientUserId);

      // Identify appointments that already have a verified Paid transaction
      const paidAppointmentIds = new Set(
        payments.filter((p) => p.paymentStatus === 'Paid').map((p) => String(p.appointmentId)),
      );

      const dateFromUtc = query.dateFrom ? parseDhakaDateBounds(query.dateFrom).startUtc : null;
      const dateToUtc = query.dateTo ? parseDhakaDateBounds(query.dateTo).endUtc : null;
      const searchLower = query.search?.trim().toLowerCase() ?? '';

      const filtered = payments.filter((p) => {
        if (query.paymentStatus && p.paymentStatus !== query.paymentStatus) return false;
        if (query.gatewayStatus && p.gatewayStatus !== query.gatewayStatus) return false;

        const refDate = toDate(
          p.paymentStatus === 'Paid' && p.paidAt ? p.paidAt : (p.createdAt ?? now),
        );
        if (dateFromUtc && refDate.getTime() < dateFromUtc.getTime()) return false;
        if (dateToUtc && refDate.getTime() > dateToUtc.getTime()) return false;

        if (searchLower) {
          const hay = [
            p.transactionId,
            p.paymentReference,
            p.appointmentReference,
            p.doctorName,
            p.departmentName,
            p.invoiceNumber ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const aTime = toDate(a.createdAt ?? now).getTime();
        const bTime = toDate(b.createdAt ?? now).getTime();
        const aId = String(a._id);
        const bId = String(b._id);
        switch (query.sort) {
          case 'oldest':
            return aTime - bTime || aId.localeCompare(bId);
          case 'amount_desc':
            return b.amount - a.amount || bTime - aTime || bId.localeCompare(aId);
          case 'amount_asc':
            return a.amount - b.amount || bTime - aTime || aId.localeCompare(bId);
          case 'newest':
          default:
            return bTime - aTime || bId.localeCompare(aId);
        }
      });

      const total = filtered.length;
      const startIdx = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(startIdx, startIdx + query.limit);

      const enriched = await Promise.all(
        pageItems.map(async (p) => {
          const apt = await repo.findAppointmentById(String(p.appointmentId));
          const latestAppointmentPaid =
            paidAppointmentIds.has(String(p.appointmentId)) || apt?.paymentStatus === 'Paid';
          const holdStillActive = Boolean(
            apt &&
            apt.appointmentStatus === 'Pending' &&
            apt.paymentStatus === 'Unpaid' &&
            (!apt.reservationExpiresAt ||
              toDate(apt.reservationExpiresAt).getTime() > now.getTime()),
          );

          return serializeHistoryItem({
            payment: p,
            appointmentStatus: apt?.appointmentStatus ?? 'Pending',
            latestAppointmentPaid,
            holdStillActive,
          });
        }),
      );

      return {
        data: enriched,
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
      };
    },

    async getPatientPaymentDetails(
      patientUserId: string,
      identifier: string,
    ): Promise<PaymentDetailsDto> {
      const now = getNow();
      const payment = await repo.findPaymentByIdOrRefOrTran(identifier);
      if (!payment) {
        throw AppError.notFound('Payment transaction not found.', ERROR_CODES.NOT_FOUND);
      }
      if (String(payment.patientId) !== patientUserId) {
        throw AppError.forbidden('You do not have permission to inspect this transaction.');
      }

      const apt = await repo.findAppointmentById(String(payment.appointmentId));
      const latestAppointmentPaid =
        payment.paymentStatus === 'Paid' || apt?.paymentStatus === 'Paid';
      const holdStillActive = Boolean(
        apt &&
        apt.appointmentStatus === 'Pending' &&
        apt.paymentStatus === 'Unpaid' &&
        (!apt.reservationExpiresAt || toDate(apt.reservationExpiresAt).getTime() > now.getTime()),
      );

      const base = serializeHistoryItem({
        payment,
        appointmentStatus: apt?.appointmentStatus ?? 'Pending',
        latestAppointmentPaid,
        holdStillActive,
      });

      return {
        ...base,
        patientName: payment.patientName,
        clinicName: payment.clinicName ?? null,
        clinicAddress: payment.clinicAddress ?? null,
        issuedAt: toNullableIso(payment.issuedAt),
        invoiceAvailable: isInvoiceEligible(payment),
        consultationFee: payment.consultationFee,
        additionalCharges: payment.additionalCharges ?? [],
        totalPaid: payment.paymentStatus === 'Paid' ? payment.totalPaid || payment.amount : 0,
        isSandbox: Boolean(payment.isSandbox),
      };
    },

    async getConsultationInvoice(params: {
      callerUserId: string;
      callerRole: UserRole;
      identifier: string;
    }): Promise<ConsultationInvoiceDto> {
      const payment = await repo.findPaymentByIdOrRefOrTran(params.identifier);
      if (!payment) {
        throw AppError.notFound('Payment transaction not found.', ERROR_CODES.NOT_FOUND);
      }

      const isAdmin = params.callerRole === USER_ROLE.ADMIN;
      const isOwner =
        params.callerRole === USER_ROLE.PATIENT &&
        String(payment.patientId) === params.callerUserId;

      if (!isAdmin && !isOwner) {
        throw AppError.forbidden('You do not have permission to access this invoice.');
      }

      if (!isInvoiceEligible(payment)) {
        throw AppError.conflict(
          'Consultation invoices are only available for verified Paid transactions.',
          ERROR_CODES.UNPAID_TRANSACTION,
        );
      }

      return serializeInvoice(payment);
    },

    async downloadPaymentReceiptPdf(params: {
      callerUserId: string;
      callerRole: UserRole;
      identifier: string;
    }): Promise<{ buffer: Buffer; filename: string }> {
      const invoice = await this.getConsultationInvoice(params);
      const buffer = await generateInvoiceReceiptPdfBuffer(invoice);
      const safeInv = invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '');
      return {
        buffer,
        filename: `CareSync-Invoice-${safeInv}.pdf`,
      };
    },

    // ── Admin Transaction Auditing (/api/admin/transactions*) ──

    async listAdminTransactions(query: AdminTransactionsQueryInput): Promise<{
      data: AdminTransactionDto[];
      meta: PaginationMeta;
      summary: AdminTransactionSummaryDto;
    }> {
      const now = getNow();
      const all = await repo.findAllPayments();

      let totalVerifiedRevenue = 0;
      let successfulCount = 0;
      let pendingCount = 0;
      let failedCount = 0;
      let cancelledCount = 0;

      for (const p of all) {
        const label = mapAdminTransactionStatus(p);
        if (label === 'Successful') {
          successfulCount += 1;
          totalVerifiedRevenue += p.totalPaid > 0 ? p.totalPaid : p.amount;
        } else if (label === 'Failed') {
          failedCount += 1;
        } else if (label === 'Cancelled') {
          cancelledCount += 1;
        } else {
          pendingCount += 1;
        }
      }

      const startBound = query.startDate ? parseDhakaDateBounds(query.startDate).startUtc : null;
      const endBound = query.endDate ? parseDhakaDateBounds(query.endDate).endUtc : null;
      const searchLower = query.search?.trim().toLowerCase() ?? '';
      const gatewayLower = query.gateway?.trim().toLowerCase() ?? '';

      const filtered = all.filter((p) => {
        if (query.status && mapAdminTransactionStatus(p) !== query.status) return false;
        if (gatewayLower && (p.gatewayProvider || 'SSLCommerz').toLowerCase() !== gatewayLower) {
          return false;
        }
        if (typeof query.minAmount === 'number' && p.amount < query.minAmount) return false;
        if (typeof query.maxAmount === 'number' && p.amount > query.maxAmount) return false;

        const refDate = toDate(p.paidAt ?? p.createdAt ?? now);
        if (startBound && refDate.getTime() < startBound.getTime()) return false;
        if (endBound && refDate.getTime() > endBound.getTime()) return false;

        if (searchLower) {
          const hay = [
            p.transactionId,
            p.paymentReference,
            p.invoiceNumber ?? '',
            p.appointmentReference,
            p.patientName,
            p.patientEmail,
            p.doctorName,
            p.departmentName,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const aTime = toDate(a.createdAt ?? now).getTime();
        const bTime = toDate(b.createdAt ?? now).getTime();
        switch (query.sort) {
          case 'oldest':
            return aTime - bTime;
          case 'amount_desc':
            return b.amount - a.amount || bTime - aTime;
          case 'amount_asc':
            return a.amount - b.amount || bTime - aTime;
          case 'newest':
          default:
            return bTime - aTime;
        }
      });

      const total = filtered.length;
      const startIdx = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(startIdx, startIdx + query.limit);

      return {
        data: pageItems.map(serializeAdminTransaction),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
        summary: {
          totalVerifiedRevenue,
          successfulCount,
          pendingCount,
          failedCount,
          cancelledCount,
          refundedCount: 0,
          currency: DOMAIN_CONVENTIONS.CURRENCY,
        },
      };
    },

    async getAdminTransactionDetails(identifier: string): Promise<AdminTransactionDetailsDto> {
      const payment = await repo.findPaymentByIdOrRefOrTran(identifier);
      if (!payment) {
        throw AppError.notFound('Transaction record not found.', ERROR_CODES.NOT_FOUND);
      }

      const appointment = await repo.findAppointmentById(String(payment.appointmentId));
      const base = serializeAdminTransaction(payment);
      const timeline: AdminTransactionTimelineItemDto[] = [
        {
          type: 'initiated',
          label: `Payment session initiated via ${base.gateway}`,
          timestamp: base.createdAt,
        },
      ];

      if (payment.paidAt && payment.paymentStatus === 'Paid') {
        timeline.push({
          type: 'verified',
          label:
            payment.gatewayStatus === 'REQUIRES_RECONCILIATION'
              ? 'Payment flagged for administrative reconciliation'
              : 'Payment verified server-side via gateway validation',
          timestamp: toIso(payment.paidAt),
        });
      } else if (payment.gatewayStatus === 'FAILED') {
        timeline.push({
          type: 'failed',
          label: 'Payment attempt failed at gateway',
          timestamp: toIso(payment.updatedAt ?? payment.createdAt),
        });
      } else if (payment.gatewayStatus === 'CANCELLED' || payment.gatewayStatus === 'EXPIRED') {
        timeline.push({
          type: 'cancelled',
          label:
            payment.gatewayStatus === 'EXPIRED'
              ? 'Payment session expired'
              : 'Payment cancelled before completion',
          timestamp: toIso(payment.updatedAt ?? payment.createdAt),
        });
      }

      if (payment.issuedAt && payment.invoiceNumber) {
        timeline.push({
          type: 'invoice_issued',
          label: `Consultation invoice ${payment.invoiceNumber} issued`,
          timestamp: toIso(payment.issuedAt),
        });
      }

      return {
        ...base,
        gatewayReference: payment.paymentReference,
        consultationFee: payment.consultationFee,
        serviceFee: 0,
        discount: 0,
        paymentMethodCategory: payment.paymentMethod ?? null,
        appointmentStartAt: toNullableIso(payment.appointmentStartAt),
        consultationMode: payment.consultationMode ?? null,
        appointmentStatus: appointment?.appointmentStatus ?? null,
        additionalCharges: payment.additionalCharges ?? [],
        totalPaid: payment.paymentStatus === 'Paid' ? payment.totalPaid || payment.amount : 0,
        isSandbox: Boolean(payment.isSandbox),
        issuedAt: toNullableIso(payment.issuedAt),
        timeline,
      };
    },
  };
}
