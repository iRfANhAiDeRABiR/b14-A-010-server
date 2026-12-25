import mongoose, { Schema, type Model } from 'mongoose';

import {
  CONSULTATION_MODES,
  DOMAIN_CONVENTIONS,
  PAYMENT_GATEWAY_STATUSES,
  PAYMENT_STATUSES,
} from '../../constants/app.constants.js';
import type { IPayment } from './payment.interface.js';

const additionalChargeSubSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 120 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const paymentSchema = new Schema<IPayment>(
  {
    transactionId: { type: String, required: true, unique: true, trim: true },
    paymentReference: { type: String, required: true, unique: true, trim: true },
    invoiceNumber: { type: String, trim: true, default: null },
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
      index: true,
    },
    appointmentReference: { type: String, required: true, trim: true },
    patientId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    patientName: { type: String, required: true, trim: true },
    patientEmail: { type: String, required: true, trim: true, lowercase: true },
    doctorId: {
      type: Schema.Types.ObjectId,
      ref: 'DoctorProfile',
      required: true,
      index: true,
    },
    doctorName: { type: String, required: true, trim: true },
    doctorRegistrationNumber: { type: String, trim: true, default: null },
    departmentName: { type: String, required: true, trim: true },
    doctorProfileImage: { type: String, trim: true, default: null },
    clinicName: { type: String, trim: true, default: null },
    clinicAddress: { type: String, trim: true, default: null },
    consultationMode: { type: String, enum: CONSULTATION_MODES, required: true },
    appointmentStartAt: { type: Date, required: true },
    appointmentEndAt: { type: Date, required: true },
    amount: { type: Number, required: true, min: 0 },
    consultationFee: { type: Number, required: true, min: 0 },
    additionalCharges: { type: [additionalChargeSubSchema], default: [] },
    totalPaid: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: DOMAIN_CONVENTIONS.CURRENCY, required: true },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'Unpaid',
      required: true,
    },
    gatewayStatus: {
      type: String,
      enum: PAYMENT_GATEWAY_STATUSES,
      default: 'PENDING',
      required: true,
    },
    paymentMethod: { type: String, trim: true, default: null },
    gatewayProvider: { type: String, default: 'SSLCommerz', required: true },
    isSandbox: { type: Boolean, default: true, required: true },
    valId: { type: String, trim: true, default: null, select: false },
    bankTranId: { type: String, trim: true, default: null, select: false },
    idempotencyKey: { type: String, trim: true, default: null },
    paidAt: { type: Date, default: null },
    issuedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: 'payments',
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        const sanitized = ret as { valId?: unknown; bankTranId?: unknown };
        delete sanitized.valId;
        delete sanitized.bankTranId;
        return sanitized;
      },
    },
  },
);

paymentSchema.index(
  { invoiceNumber: 1 },
  { unique: true, partialFilterExpression: { invoiceNumber: { $type: 'string' } } },
);
paymentSchema.index(
  { patientId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
paymentSchema.index({ patientId: 1, paymentStatus: 1, paidAt: -1 });
paymentSchema.index({ paymentStatus: 1, gatewayStatus: 1, paidAt: -1 });

export const Payment: Model<IPayment> =
  (mongoose.models.Payment as Model<IPayment> | undefined) ??
  mongoose.model<IPayment>('Payment', paymentSchema);
