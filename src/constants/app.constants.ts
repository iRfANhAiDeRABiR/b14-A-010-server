export const APP_INFO = {
  NAME: 'CareSync API',
  SERVICE: 'CareSync API',
  VERSION: '1.0.0',
  API_PREFIX: '/api',
  DEFAULT_PORT: 5000,
  DEFAULT_DATABASE_NAME: 'caresync',
  DEFAULT_CLIENT_URL: 'http://localhost:3000',
  PLANNED_PRODUCTION_CLIENT_URL: 'https://caresync-health.vercel.app',
} as const;

export const REQUEST_LIMITS = {
  JSON_BODY_LIMIT: '1mb',
  URL_ENCODED_LIMIT: '1mb',
  DEFAULT_RATE_LIMIT_WINDOW_MS: 15 * 60 * 1000,
  DEFAULT_RATE_LIMIT_MAX: 300,
  GRACEFUL_SHUTDOWN_TIMEOUT_MS: 10_000,
} as const;

export const DOMAIN_CONVENTIONS = {
  TIMEZONE: 'Asia/Dhaka',
  CURRENCY: 'BDT',
  MONETARY_UNIT: 'major',
} as const;

export const PAGINATION_DEFAULTS = {
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 10,
  MAX_LIMIT: 100,
  DEFAULT_SORT_ORDER: 'desc',
} as const;

/**
 * Canonical role values matched strictly against client contracts
 * (client/src/types/domain.ts). Patients register publicly as `"patient"`.
 */
export const USER_ROLES = ['patient', 'operator', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ACCOUNT_STATUSES = ['active', 'suspended', 'pending'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const DOCTOR_APPLICATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type DoctorApplicationStatus = (typeof DOCTOR_APPLICATION_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  'Pending',
  'Approved',
  'Rejected',
  'Verified',
  'Suspended',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const APPOINTMENT_STATUSES = ['Pending', 'Confirmed', 'Completed', 'Cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const CONSULTATION_PROGRESS_STATUSES = ['Pending', 'In-Progress', 'Completed'] as const;
export type ConsultationProgress = (typeof CONSULTATION_PROGRESS_STATUSES)[number];

export const PAYMENT_STATUSES = ['Paid', 'Unpaid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_GATEWAY_STATUSES = [
  'PENDING',
  'PROCESSING',
  'SUCCESS',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'REQUIRES_RECONCILIATION',
] as const;
export type PaymentGatewayStatus = (typeof PAYMENT_GATEWAY_STATUSES)[number];

export const CONSULTATION_MODES = ['Online', 'In-Person'] as const;
export type ConsultationMode = (typeof CONSULTATION_MODES)[number];

export const ATTENDANCE_STATUSES = ['Not Marked', 'Present', 'Absent'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const SUPPORT_TICKET_STATUSES = ['Open', 'In Progress', 'Resolved'] as const;
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

export const AUTH_DEFAULTS = {
  BCRYPT_SALT_ROUNDS: 12,
  MIN_PASSWORD_LENGTH: 6,
  MAX_PASSWORD_BYTES: 72,
  MIN_JWT_SECRET_LENGTH: 32,
  DEFAULT_JWT_EXPIRES_IN: '7d',
  DEFAULT_COOKIE_NAME: 'caresync_access',
  DEFAULT_COOKIE_MAX_AGE_DAYS: 7,
} as const;

export const AUTH_PROVIDERS = ['local', 'google'] as const;
export type AuthProviderType = (typeof AUTH_PROVIDERS)[number];

export const UPLOAD_LIMITS = {
  AVATAR_MAX_BYTES: 5 * 1024 * 1024,
  CREDENTIAL_DOCUMENT_MAX_BYTES: 10 * 1024 * 1024,
  AVATAR_ALLOWED_MIME_TYPES: ['image/jpeg', 'image/png', 'image/webp'] as const,
  CREDENTIAL_ALLOWED_MIME_TYPES: ['application/pdf', 'image/jpeg', 'image/png'] as const,
} as const;

export const VERIFICATION_DOCUMENT_CATEGORIES = [
  'medical_license',
  'professional_certificate',
  'degree_certificate',
  'other_credential',
] as const;
export type VerificationDocumentCategory = (typeof VERIFICATION_DOCUMENT_CATEGORIES)[number];

export const CLINIC_CATEGORIES = [
  'Specialist Clinic',
  'Hospital',
  'Diagnostic Center',
  'Telehealth Provider',
] as const;
export type ClinicCategory = (typeof CLINIC_CATEGORIES)[number];

export const DEPARTMENT_ICON_KEYS = [
  'heart-pulse',
  'brain',
  'baby',
  'sparkles',
  'bone',
  'stethoscope',
  'activity',
  'eye',
  'shield-plus',
] as const;
export type DepartmentIconKey = (typeof DEPARTMENT_ICON_KEYS)[number];

export const SLOT_STATUSES = ['available', 'held', 'booked', 'cancelled'] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  GOOGLE_AUTH_FAILED: 'GOOGLE_AUTH_FAILED',
  FORBIDDEN: 'FORBIDDEN',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  OPERATOR_NOT_APPROVED: 'OPERATOR_NOT_APPROVED',
  CSRF_FORBIDDEN: 'CSRF_FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  ROUTE_NOT_FOUND: 'ROUTE_NOT_FOUND',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  DUPLICATE_RESOURCE: 'DUPLICATE_RESOURCE',
  DEPARTMENT_IN_USE: 'DEPARTMENT_IN_USE',
  EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',
  REGISTRATION_NUMBER_EXISTS: 'REGISTRATION_NUMBER_EXISTS',
  LAST_ADMIN_PROTECTED: 'LAST_ADMIN_PROTECTED',
  SELF_MODERATION_FORBIDDEN: 'SELF_MODERATION_FORBIDDEN',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  UNSUPPORTED_DOCUMENT_TYPE: 'UNSUPPORTED_DOCUMENT_TYPE',
  SLOT_CONFLICT: 'SLOT_CONFLICT',
  SLOT_OVERLAP: 'SLOT_OVERLAP',
  SLOT_ALREADY_EXISTS: 'SLOT_ALREADY_EXISTS',
  SLOT_ALREADY_BOOKED: 'SLOT_ALREADY_BOOKED',
  SLOT_ON_HOLD: 'SLOT_ON_HOLD',
  SLOT_NO_LONGER_EDITABLE: 'SLOT_NO_LONGER_EDITABLE',
  SCHEDULE_CHANGED: 'SCHEDULE_CHANGED',
  SLOT_UNAVAILABLE: 'SLOT_UNAVAILABLE',
  RESERVATION_EXPIRED: 'RESERVATION_EXPIRED',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  PRESCRIPTION_ALREADY_ISSUED: 'PRESCRIPTION_ALREADY_ISSUED',
  ALREADY_PAID: 'ALREADY_PAID',
  PAYMENT_IN_PROGRESS: 'PAYMENT_IN_PROGRESS',
  APPOINTMENT_CANCELLED: 'APPOINTMENT_CANCELLED',
  UNPAID_TRANSACTION: 'UNPAID_TRANSACTION',
  PAYMENT_GATEWAY_UNAVAILABLE: 'PAYMENT_GATEWAY_UNAVAILABLE',
  INVALID_IDENTIFIER: 'INVALID_IDENTIFIER',
  INVALID_JSON: 'INVALID_JSON',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  CORS_FORBIDDEN: 'CORS_FORBIDDEN',
  RATE_LIMITED: 'RATE_LIMITED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  DATABASE_UNAVAILABLE: 'DATABASE_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type AppErrorCode = (typeof ERROR_CODES)[number extends keyof typeof ERROR_CODES
  ? never
  : keyof typeof ERROR_CODES];
