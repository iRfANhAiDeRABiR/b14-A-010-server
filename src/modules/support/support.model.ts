import mongoose, { Schema, type Model, type Types } from 'mongoose';

import {
  SUPPORT_TICKET_STATUSES,
  type SupportTicketStatus,
} from '../../constants/app.constants.js';

export interface SupportTicketHistoryEvent {
  type: string;
  label: string;
  timestamp: Date;
  actorName?: string | null;
}

export interface ISupportTicket {
  _id: Types.ObjectId;
  ticketId: string;
  userId?: Types.ObjectId | null;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  resolutionNote?: string | null;
  idempotencyKey?: string | null;
  history: SupportTicketHistoryEvent[];
  createdAt: Date;
  updatedAt: Date;
}

const ticketHistorySubSchema = new Schema(
  {
    type: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true, maxlength: 200 },
    timestamp: { type: Date, default: Date.now, required: true },
    actorName: { type: String, trim: true, default: null, maxlength: 100 },
  },
  { _id: false },
);

const supportTicketSchema = new Schema<ISupportTicket>(
  {
    ticketId: { type: String, required: true, unique: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    subject: { type: String, required: true, trim: true, maxlength: 150 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: SUPPORT_TICKET_STATUSES,
      default: 'Open',
      required: true,
    },
    resolutionNote: { type: String, trim: true, default: null, maxlength: 1000 },
    idempotencyKey: { type: String, trim: true, default: null },
    history: { type: [ticketHistorySubSchema], default: [] },
  },
  {
    timestamps: true,
    collection: 'support_tickets',
    versionKey: false,
  },
);

supportTicketSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
supportTicketSchema.index({ status: 1, createdAt: -1 });

export const SupportTicket: Model<ISupportTicket> =
  (mongoose.models.SupportTicket as Model<ISupportTicket> | undefined) ??
  mongoose.model<ISupportTicket>('SupportTicket', supportTicketSchema);
