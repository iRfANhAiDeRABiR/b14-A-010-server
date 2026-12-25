import { ERROR_CODES } from '../constants/app.constants.js';
import { AppError } from '../errors/AppError.js';

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_REGEX = /^(\d{4})-(\d{2})$/;
const TIME_REGEX = /^(\d{2}):(\d{2})$/;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Formats any UTC Date into its `YYYY-MM-DD` calendar date in `Asia/Dhaka` (`UTC+06:00`).
 */
export function formatUtcToDhakaDate(date: Date): string {
  const shifted = new Date(date.getTime() + DHAKA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns inclusive UTC start and end bounds covering an entire `Asia/Dhaka` calendar date.
 */
export function parseDhakaDateBounds(dateStr: string): { startUtc: Date; endUtc: Date } {
  const match = DATE_REGEX.exec(dateStr.trim());
  if (!match) {
    throw AppError.badRequest(
      'Date must be a valid calendar date in YYYY-MM-DD format.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);

  if (!isValidCalendarDate(year, month, day)) {
    throw AppError.badRequest(`Invalid calendar date "${dateStr}".`, ERROR_CODES.VALIDATION_ERROR);
  }

  const startUtc = new Date(`${dateStr.trim()}T00:00:00.000+06:00`);
  const endUtc = new Date(`${dateStr.trim()}T23:59:59.999+06:00`);
  return { startUtc, endUtc };
}

/**
 * Parses a same-day `Asia/Dhaka` slot (`date`, `startTime`, `endTime`) into authoritative UTC Date objects.
 */
export function parseDhakaSlotInterval(params: {
  date: string;
  startTime: string;
  endTime: string;
}): { startAt: Date; endAt: Date; durationMinutes: number } {
  const { date, startTime, endTime } = params;
  // Validates calendar date
  parseDhakaDateBounds(date);

  const startMatch = TIME_REGEX.exec(startTime.trim());
  const endMatch = TIME_REGEX.exec(endTime.trim());
  if (!startMatch || !endMatch) {
    throw AppError.badRequest(
      'Start and end times must be in 24-hour HH:mm format.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  const startH = Number.parseInt(startMatch[1]!, 10);
  const startM = Number.parseInt(startMatch[2]!, 10);
  const endH = Number.parseInt(endMatch[1]!, 10);
  const endM = Number.parseInt(endMatch[2]!, 10);

  if (startH > 23 || startM > 59 || endH > 23 || endM > 59) {
    throw AppError.badRequest(
      'Start and end times must be valid clock times between 00:00 and 23:59.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  const startTotalMinutes = startH * 60 + startM;
  const endTotalMinutes = endH * 60 + endM;

  if (endTotalMinutes <= startTotalMinutes) {
    throw AppError.badRequest(
      'End time must be strictly after start time on the same calendar day.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  const durationMinutes = endTotalMinutes - startTotalMinutes;
  if (durationMinutes < 10 || durationMinutes > 240) {
    throw AppError.badRequest(
      'Consultation slot duration must be between 10 minutes and 4 hours.',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  const startAt = new Date(`${date.trim()}T${startTime.trim()}:00.000+06:00`);
  const endAt = new Date(`${date.trim()}T${endTime.trim()}:00.000+06:00`);

  return { startAt, endAt, durationMinutes };
}

/**
 * Returns inclusive UTC start and end bounds covering an entire `YYYY-MM` calendar month in `Asia/Dhaka`.
 */
export function parseDhakaMonthBounds(monthStr: string): {
  startUtc: Date;
  endUtc: Date;
  month: string;
} {
  const match = MONTH_REGEX.exec(monthStr.trim());
  if (!match) {
    throw AppError.badRequest(
      'Month must be in YYYY-MM format (e.g., 2026-12).',
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  if (month < 1 || month > 12) {
    throw AppError.badRequest('Month must be between 01 and 12.', ERROR_CODES.VALIDATION_ERROR);
  }

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const paddedMonth = String(month).padStart(2, '0');
  const paddedLastDay = String(daysInMonth).padStart(2, '0');

  const startUtc = new Date(`${year}-${paddedMonth}-01T00:00:00.000+06:00`);
  const endUtc = new Date(`${year}-${paddedMonth}-${paddedLastDay}T23:59:59.999+06:00`);
  return { startUtc, endUtc, month: `${year}-${paddedMonth}` };
}
