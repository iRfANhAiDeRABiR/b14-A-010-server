import crypto from 'node:crypto';
import { Types } from 'mongoose';

import { ERROR_CODES, type SupportTicketStatus } from '../../constants/app.constants.js';
import { AppError } from '../../errors/AppError.js';
import type { PaginationMeta } from '../../types/pagination.types.js';
import { formatUtcToDhakaDate, parseDhakaDateBounds } from '../../utils/dhakaTime.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { SupportTicket, type SupportTicketHistoryEvent } from './support.model.js';
import type {
  AdminTicketsQueryInput,
  SubmitContactTicketInput,
  UpdateTicketStatusInput,
} from './support.validation.js';

export interface StoredSupportTicket {
  _id: { toString(): string } | string;
  ticketId: string;
  userId?: { toString(): string } | string | null;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  resolutionNote?: string | null;
  idempotencyKey?: string | null;
  history: SupportTicketHistoryEvent[];
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface PublicTicketConfirmationDto {
  ticketId: string;
  status: SupportTicketStatus;
  createdAt: string;
}

export interface AdminSupportTicketDto {
  id: string;
  ticketId: string;
  userId: string | null;
  name: string;
  email: string;
  subject: string;
  status: SupportTicketStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSupportTicketDetailsDto extends AdminSupportTicketDto {
  message: string;
  resolutionNote: string | null;
  history: Array<{
    type: string;
    label: string;
    timestamp: string;
    actorName: string | null;
  }>;
}

export interface AdminSupportTicketSummaryDto {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
}

export interface SupportTicketRepository {
  findByIdempotencyKey(key: string): Promise<StoredSupportTicket | null>;
  createTicket(
    payload: Omit<StoredSupportTicket, '_id' | 'createdAt' | 'updatedAt'>,
  ): Promise<StoredSupportTicket>;
  findAllTickets(): Promise<StoredSupportTicket[]>;
  findByIdOrTicketRef(identifier: string): Promise<StoredSupportTicket | null>;
  updateTicketStatus(params: {
    id: string;
    status: SupportTicketStatus;
    resolutionNote?: string | null;
    historyEvent: SupportTicketHistoryEvent;
  }): Promise<StoredSupportTicket | null>;
}

function normalizeTicketStatus(raw: string): SupportTicketStatus {
  const lower = raw.trim().toLowerCase();
  if (lower === 'in-progress' || lower === 'in progress') return 'In Progress';
  if (lower === 'resolved') return 'Resolved';
  return 'Open';
}

function generateTicketRef(now: Date): string {
  const year = formatUtcToDhakaDate(now).slice(0, 4);
  return `CS-${year}-${crypto.randomInt(10000, 99999)}`;
}

function toIso(val?: Date | string | null): string {
  if (!val) return new Date().toISOString();
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

const mongooseSupportRepo: SupportTicketRepository = {
  async findByIdempotencyKey(key) {
    return SupportTicket.findOne({ idempotencyKey: key }).lean<StoredSupportTicket | null>();
  },

  async createTicket(payload) {
    const created = await SupportTicket.create({
      ...payload,
      userId:
        payload.userId && Types.ObjectId.isValid(payload.userId.toString())
          ? new Types.ObjectId(payload.userId.toString())
          : null,
    });
    return created.toObject() as unknown as StoredSupportTicket;
  },

  async findAllTickets() {
    return SupportTicket.find({}).sort({ createdAt: -1 }).lean<StoredSupportTicket[]>();
  },

  async findByIdOrTicketRef(identifier) {
    const trimmed = identifier.trim();
    const orClauses: Record<string, unknown>[] = [{ ticketId: trimmed }];
    if (Types.ObjectId.isValid(trimmed)) {
      orClauses.unshift({ _id: new Types.ObjectId(trimmed) });
    }
    return SupportTicket.findOne({ $or: orClauses }).lean<StoredSupportTicket | null>();
  },

  async updateTicketStatus({ id, status, resolutionNote, historyEvent }) {
    if (!Types.ObjectId.isValid(id)) return null;
    return SupportTicket.findByIdAndUpdate(
      id,
      {
        $set: {
          status,
          ...(resolutionNote !== undefined ? { resolutionNote } : {}),
        },
        $push: { history: historyEvent },
      },
      { new: true, runValidators: true },
    ).lean<StoredSupportTicket | null>();
  },
};

function serializeAdminTicket(ticket: StoredSupportTicket): AdminSupportTicketDto {
  return {
    id: String(ticket._id),
    ticketId: ticket.ticketId,
    userId: ticket.userId ? ticket.userId.toString() : null,
    name: ticket.name,
    email: ticket.email,
    subject: ticket.subject,
    status: ticket.status,
    createdAt: toIso(ticket.createdAt),
    updatedAt: toIso(ticket.updatedAt ?? ticket.createdAt),
  };
}

function serializeAdminTicketDetails(ticket: StoredSupportTicket): AdminSupportTicketDetailsDto {
  return {
    ...serializeAdminTicket(ticket),
    message: ticket.message,
    resolutionNote: ticket.resolutionNote ?? null,
    history: (ticket.history ?? []).map((h) => ({
      type: h.type,
      label: h.label,
      timestamp: toIso(h.timestamp),
      actorName: h.actorName ?? null,
    })),
  };
}

export interface SupportServiceDependencies {
  repo?: SupportTicketRepository;
  getNow?: () => Date;
}

export function createSupportService(deps: SupportServiceDependencies = {}) {
  const repo = deps.repo ?? mongooseSupportRepo;
  const getNow = deps.getNow ?? (() => new Date());

  return {
    async submitPublicTicket(params: {
      input: SubmitContactTicketInput;
      authenticatedUserId?: string | null;
      idempotencyKey?: string;
    }): Promise<PublicTicketConfirmationDto> {
      const now = getNow();
      const trimmedKey = params.idempotencyKey?.trim();

      if (trimmedKey) {
        const existing = await repo.findByIdempotencyKey(trimmedKey);
        if (existing) {
          return {
            ticketId: existing.ticketId,
            status: existing.status,
            createdAt: toIso(existing.createdAt),
          };
        }
      }

      const created = await repo.createTicket({
        ticketId: generateTicketRef(now),
        userId: params.authenticatedUserId ?? null,
        name: params.input.name.trim(),
        email: params.input.email.trim().toLowerCase(),
        subject: params.input.subject.trim(),
        message: params.input.message.trim(),
        status: 'Open',
        resolutionNote: null,
        idempotencyKey: trimmedKey ?? null,
        history: [
          {
            type: 'created',
            label: 'Support ticket submitted',
            timestamp: now,
            actorName: params.input.name.trim(),
          },
        ],
      });

      return {
        ticketId: created.ticketId,
        status: created.status,
        createdAt: toIso(created.createdAt),
      };
    },

    async listAdminTickets(query: AdminTicketsQueryInput): Promise<{
      data: AdminSupportTicketDto[];
      meta: PaginationMeta;
      summary: AdminSupportTicketSummaryDto;
    }> {
      const all = await repo.findAllTickets();
      const summary: AdminSupportTicketSummaryDto = {
        total: all.length,
        open: all.filter((t) => t.status === 'Open').length,
        inProgress: all.filter((t) => t.status === 'In Progress').length,
        resolved: all.filter((t) => t.status === 'Resolved').length,
      };

      const targetStatus = query.status ? normalizeTicketStatus(query.status) : null;
      const startBound = query.startDate ? parseDhakaDateBounds(query.startDate).startUtc : null;
      const endBound = query.endDate ? parseDhakaDateBounds(query.endDate).endUtc : null;
      const searchLower = query.search?.trim().toLowerCase() ?? '';

      const filtered = all.filter((t) => {
        if (targetStatus && t.status !== targetStatus) return false;
        const createdMs = new Date(t.createdAt ?? 0).getTime();
        if (startBound && createdMs < startBound.getTime()) return false;
        if (endBound && createdMs > endBound.getTime()) return false;
        if (searchLower) {
          const hay = `${t.ticketId} ${t.name} ${t.email} ${t.subject} ${t.message}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      });

      filtered.sort((a, b) => {
        const aCreated = new Date(a.createdAt ?? 0).getTime();
        const bCreated = new Date(b.createdAt ?? 0).getTime();
        const aUpdated = new Date(a.updatedAt ?? a.createdAt ?? 0).getTime();
        const bUpdated = new Date(b.updatedAt ?? b.createdAt ?? 0).getTime();
        if (query.sort === 'oldest') return aCreated - bCreated;
        if (query.sort === 'updated_desc') return bUpdated - aUpdated;
        return bCreated - aCreated;
      });

      const total = filtered.length;
      const start = (query.page - 1) * query.limit;
      const pageItems = filtered.slice(start, start + query.limit);

      return {
        data: pageItems.map(serializeAdminTicket),
        meta: buildPaginationMeta({ page: query.page, limit: query.limit, total }),
        summary,
      };
    },

    async getAdminTicketDetails(identifier: string): Promise<AdminSupportTicketDetailsDto> {
      const ticket = await repo.findByIdOrTicketRef(identifier);
      if (!ticket) {
        throw AppError.notFound('Support ticket not found.', ERROR_CODES.NOT_FOUND);
      }
      return serializeAdminTicketDetails(ticket);
    },

    async updateAdminTicketStatus(params: {
      identifier: string;
      input: UpdateTicketStatusInput;
      actorAdminName: string;
    }): Promise<AdminSupportTicketDetailsDto> {
      const existing = await repo.findByIdOrTicketRef(params.identifier);
      if (!existing) {
        throw AppError.notFound('Support ticket not found.', ERROR_CODES.NOT_FOUND);
      }

      const nextStatus = normalizeTicketStatus(params.input.status);
      const now = getNow();
      const note = params.input.note?.trim();

      const updated = await repo.updateTicketStatus({
        id: String(existing._id),
        status: nextStatus,
        ...(note !== undefined ? { resolutionNote: note || null } : {}),
        historyEvent: {
          type: 'status_updated',
          label: `Status updated from ${existing.status} to ${nextStatus}`,
          timestamp: now,
          actorName: params.actorAdminName,
        },
      });

      if (!updated) {
        throw AppError.notFound('Support ticket not found.', ERROR_CODES.NOT_FOUND);
      }

      return serializeAdminTicketDetails(updated);
    },
  };
}
