import type { AccountStatus, UserRole } from '../constants/app.constants.js';
import type {
  SafeUserDto,
  StoredDoctorApplicationStatus,
} from '../modules/users/user.interface.js';

export interface AuthenticatedRequestUser {
  id: string;
  role: UserRole;
  accountStatus: AccountStatus;
  professionalApplicationStatus: StoredDoctorApplicationStatus;
  isVerified: boolean;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedRequestUser;
    }

    interface Locals {
      requestId?: string;
      validated?: unknown;
      authenticatedUserDoc?: SafeUserDto;
    }
  }
}
