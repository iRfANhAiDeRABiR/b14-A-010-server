import type { UserRole } from '../../constants/app.constants.js';
import type { SafeUserDto } from '../users/user.interface.js';

export type PublicRegistrationRole = Extract<UserRole, 'patient' | 'operator'>;

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  role: PublicRegistrationRole;
  profileImage: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface GoogleLoginInput {
  credential: string;
  role?: PublicRegistrationRole;
}

export interface AuthSessionResult {
  user: SafeUserDto;
  accessToken: string;
}
