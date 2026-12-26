import type { Types } from 'mongoose';

import type {
  AppointmentStatus,
  ConsultationMode,
  ConsultationProgress,
  PaymentGatewayStatus,
  PaymentStatus,
} from '../../constants/app.constants.js';

export interface InvoiceAdditionalCharge {
  label: string;
  amount: number;
}

export interface IPayment {
  _id: Types.ObjectId;
  transactionId: string;
  paymentReference: string;
  invoiceNumber?: string | null;
  appointmentId: Types.ObjectId;
  appointmentReference: string;
  patientId: Types.ObjectId;
  patientName: string;
  patientEmail: string;
  doctorId: Types.ObjectId;
  doctorName: string;
  doctorRegistrationNumber?: string | null;
  departmentName: string;
  doctorProfileImage?: string | null;
  clinicName?: string | null;
  clinicAddress?: string | null;
  consultationMode: ConsultationMode;
  appointmentStartAt: Date;
  appointmentEndAt: Date;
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
  paidAt?: Date | null;
  issuedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface InitiatePaymentResultDto {
  paymentId: string;
  paymentReference: string;
  gatewayUrl: string;
  expiresAt: string | null;
}

export interface PaymentStatusDto {
  paymentId: string;
  paymentReference: string;
  transactionId: string;
  appointmentId: string;
  appointmentReference: string;
  paymentStatus: PaymentStatus;
  gatewayStatus: PaymentGatewayStatus;
  appointmentStatus: AppointmentStatus;
  consultationProgress: ConsultationProgress;
  amount: number;
  currency: string;
  paidAt: string | null;
  canRetry: boolean;
  doctor: {
    id: string;
    name: string;
    departmentName: string;
  };
  consultationMode: ConsultationMode;
  startAt: string;
  endAt: string;
  reservationExpiresAt: string | null;
  serverTime: string;
}

export interface PatientPaymentSummaryDto {
  totalPaidAmount: number;
  paidTransactionCount: number;
  pendingPaymentCount: number;
  currentMonthPaidAmount: number;
  currency: string;
}

export interface PatientPaymentHistoryItemDto {
  id: string;
  paymentReference: string;
  transactionId: string;
  appointmentId: string;
  appointmentReference: string;
  doctor: {
    id: string;
    name: string;
    department: string;
    profileImage: string | null;
    registrationNumber: string | null;
    clinicName: string | null;
  };
  consultationMode: ConsultationMode;
  appointmentStatus: AppointmentStatus;
  paymentStatus: PaymentStatus;
  gatewayStatus: PaymentGatewayStatus;
  amount: number;
  currency: string;
  paymentMethod: string | null;
  invoiceNumber: string | null;
  paidAt: string | null;
  createdAt: string;
  receiptAvailable: boolean;
  canRetry: boolean;
  latestAppointmentPaid: boolean;
}

export interface PaymentDetailsDto extends PatientPaymentHistoryItemDto {
  patientName: string;
  clinicName: string | null;
  clinicAddress: string | null;
  issuedAt: string | null;
  invoiceAvailable: boolean;
  consultationFee: number;
  additionalCharges: InvoiceAdditionalCharge[];
  totalPaid: number;
  isSandbox: boolean;
}

export interface ConsultationInvoiceDto {
  invoiceNumber: string;
  paymentId: string;
  transactionId: string;
  appointmentId: string;
  appointmentReference: string;
  issuedAt: string;
  paidAt: string;
  currency: string;
  patientName: string;
  doctorName: string;
  doctorRegistrationNumber: string | null;
  department: string;
  clinicName: string | null;
  clinicAddress: string | null;
  consultationMode: ConsultationMode;
  appointmentStartAt: string;
  appointmentEndAt: string;
  durationMinutes: number;
  consultationFee: number;
  additionalCharges: InvoiceAdditionalCharge[];
  totalPaid: number;
  paymentStatus: 'Paid';
  paymentMethod: string;
  isSandbox: boolean;
}

export type AdminTransactionStatusLabel =
  'Successful' | 'Pending' | 'Failed' | 'Cancelled' | 'Refunded';

export interface AdminTransactionTimelineItemDto {
  type: string;
  label: string;
  timestamp: string;
}

export interface AdminTransactionDto {
  id: string;
  transactionId: string;
  bookingReference: string;
  paymentReference: string;
  invoiceNumber: string | null;
  appointmentId: string;
  appointmentReference: string;
  patient: {
    id: string;
    name: string;
    email: string | null;
  };
  doctor: {
    id: string;
    name: string;
    department: string | null;
  };
  patientName: string;
  patientEmail: string;
  doctorName: string;
  departmentName: string;
  amount: number;
  currency: string;
  transactionStatus: AdminTransactionStatusLabel;
  status: AdminTransactionStatusLabel;
  paymentStatus: PaymentStatus;
  gatewayOutcome: PaymentGatewayStatus;
  gatewayStatus: PaymentGatewayStatus;
  verificationStatus: string;
  gateway: string;
  paymentMethod: string | null;
  receiptAvailable: boolean;
  paidAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export interface AdminTransactionDetailsDto extends AdminTransactionDto {
  gatewayReference: string | null;
  consultationFee: number;
  serviceFee: number;
  discount: number;
  paymentMethodCategory: string | null;
  appointmentStartAt: string | null;
  consultationMode: ConsultationMode | null;
  appointmentStatus: AppointmentStatus | null;
  additionalCharges: InvoiceAdditionalCharge[];
  totalPaid: number;
  isSandbox: boolean;
  issuedAt: string | null;
  timeline: AdminTransactionTimelineItemDto[];
}

export interface AdminTransactionSummaryDto {
  totalVerifiedRevenue: number;
  successfulCount: number;
  pendingCount: number;
  failedCount: number;
  cancelledCount: number;
  refundedCount: number;
  currency: string;
}
