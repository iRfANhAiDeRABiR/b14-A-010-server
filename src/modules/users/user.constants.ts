import {
  ACCOUNT_STATUSES,
  DOCTOR_APPLICATION_STATUSES,
  USER_ROLES,
} from '../../constants/app.constants.js';

export const USER_ROLE = {
  PATIENT: 'patient',
  OPERATOR: 'operator',
  ADMIN: 'admin',
} as const;

export const PUBLIC_REGISTRATION_ROLES = [USER_ROLE.PATIENT, USER_ROLE.OPERATOR] as const;

export const ACCOUNT_STATUS = {
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  PENDING: 'pending',
} as const;

export const DOCTOR_APPLICATION_STATUS = {
  NOT_SUBMITTED: 'not-submitted',
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
} as const;

export const USER_COLLECTION = 'users';

export { ACCOUNT_STATUSES, DOCTOR_APPLICATION_STATUSES, USER_ROLES };
