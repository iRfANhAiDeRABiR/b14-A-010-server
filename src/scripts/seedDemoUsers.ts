import { fileURLToPath } from 'node:url';

import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { loadEnv } from '../config/env.js';
import type { UserRole } from '../constants/app.constants.js';
import {
  ACCOUNT_STATUS,
  DOCTOR_APPLICATION_STATUS,
  USER_ROLE,
} from '../modules/users/user.constants.js';
import { User } from '../modules/users/user.model.js';
import { logger, maskSensitiveText } from '../utils/logger.js';
import { hashPassword } from '../utils/password.js';

export interface DemoAccountSpec {
  role: UserRole;
  name: string;
  email: string;
  password: string;
}

export interface SeedDemoRepository {
  findByEmail(email: string): Promise<{ _id: unknown; role: UserRole } | null>;
  createAccount(payload: {
    name: string;
    email: string;
    password: string;
    profileImage: string | null;
    role: UserRole;
    accountStatus: 'active';
    authProvider: 'local';
    googleId: null;
    isEmailVerified: boolean;
    professionalApplicationStatus: 'not-submitted' | 'pending';
    isVerified: boolean;
    tokenVersion: number;
  }): Promise<void>;
}

const mongooseSeedRepo: SeedDemoRepository = {
  async findByEmail(email) {
    return User.findOne({ email })
      .select('_id role')
      .lean<{ _id: unknown; role: UserRole } | null>();
  },
  async createAccount(payload) {
    await User.create(payload);
  },
};

export interface SeedSummary {
  created: string[];
  skipped: string[];
}

export function buildDemoSpecsFromEnv(
  rawEnv: Record<string, string | undefined>,
): DemoAccountSpec[] {
  const specs: DemoAccountSpec[] = [];

  if (rawEnv.DEMO_ADMIN_EMAIL?.trim() && rawEnv.DEMO_ADMIN_PASSWORD) {
    specs.push({
      role: USER_ROLE.ADMIN,
      name: 'CareSync Administrator',
      email: rawEnv.DEMO_ADMIN_EMAIL.trim().toLowerCase(),
      password: rawEnv.DEMO_ADMIN_PASSWORD,
    });
  }

  if (rawEnv.DEMO_PATIENT_EMAIL?.trim() && rawEnv.DEMO_PATIENT_PASSWORD) {
    specs.push({
      role: USER_ROLE.PATIENT,
      name: 'Demo Patient',
      email: rawEnv.DEMO_PATIENT_EMAIL.trim().toLowerCase(),
      password: rawEnv.DEMO_PATIENT_PASSWORD,
    });
  }

  if (rawEnv.DEMO_OPERATOR_EMAIL?.trim() && rawEnv.DEMO_OPERATOR_PASSWORD) {
    specs.push({
      role: USER_ROLE.OPERATOR,
      name: 'Demo Specialist',
      email: rawEnv.DEMO_OPERATOR_EMAIL.trim().toLowerCase(),
      password: rawEnv.DEMO_OPERATOR_PASSWORD,
    });
  }

  return specs;
}

export async function runDemoUserSeed(params: {
  rawEnv: Record<string, string | undefined>;
  repo?: SeedDemoRepository;
}): Promise<SeedSummary> {
  const { rawEnv, repo = mongooseSeedRepo } = params;

  if (rawEnv.NODE_ENV === 'production') {
    throw new Error('Refusing to run demonstration user seed script when NODE_ENV=production.');
  }

  if (rawEnv.DEMO_SEED_ENABLED !== 'true') {
    throw new Error('DEMO_SEED_ENABLED must be explicitly set to "true" to seed demo accounts.');
  }

  const specs = buildDemoSpecsFromEnv(rawEnv);
  if (specs.length === 0) {
    throw new Error(
      'No demonstration account pairs (DEMO_*_EMAIL / DEMO_*_PASSWORD) are configured.',
    );
  }

  const summary: SeedSummary = { created: [], skipped: [] };

  for (const spec of specs) {
    const existing = await repo.findByEmail(spec.email);
    if (existing) {
      // Never overwrite passwords, alter existing users, or promote existing emails to admin
      summary.skipped.push(`${spec.role}:${spec.email}`);
      continue;
    }

    const passwordHash = await hashPassword(spec.password);

    await repo.createAccount({
      name: spec.name,
      email: spec.email,
      password: passwordHash,
      profileImage: null,
      role: spec.role,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      authProvider: 'local',
      googleId: null,
      isEmailVerified: false,
      professionalApplicationStatus:
        spec.role === USER_ROLE.OPERATOR
          ? DOCTOR_APPLICATION_STATUS.PENDING
          : DOCTOR_APPLICATION_STATUS.NOT_SUBMITTED,
      isVerified: false,
      tokenVersion: 0,
    });

    summary.created.push(`${spec.role}:${spec.email}`);
  }

  return summary;
}

const isEntryPoint =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isEntryPoint) {
  (async () => {
    const env = loadEnv();
    await connectDatabase(env.mongodbUri);
    try {
      const result = await runDemoUserSeed({ rawEnv: process.env });
      logger.info('Demonstration account seed completed.', {
        createdCount: result.created.length,
        skippedCount: result.skipped.length,
        createdRoles: result.created,
        skippedRoles: result.skipped,
      });
    } finally {
      await disconnectDatabase();
    }
  })().catch((error: unknown) => {
    const detail = error instanceof Error ? maskSensitiveText(error.message) : 'Seed failed';
    logger.error('Demonstration account seed failed.', { detail });
    process.exit(1);
  });
}
