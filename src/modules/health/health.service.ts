import { getDatabaseReadiness, type DatabaseReadinessState } from '../../config/database.js';
import { APP_INFO } from '../../constants/app.constants.js';

export interface RootServiceInfo {
  service: string;
  version: string;
}

export interface HealthLivenessInfo {
  status: 'ok';
  timestamp: string;
}

export interface HealthReadinessInfo {
  status: 'ready' | 'unavailable';
  database: 'connected' | 'disconnected';
}

export function getRootServiceInfo(): RootServiceInfo {
  return {
    service: APP_INFO.SERVICE,
    version: APP_INFO.VERSION,
  };
}

export function getHealthLivenessInfo(): HealthLivenessInfo {
  return {
    status: 'ok',
    timestamp: new Date().toISOString(),
  };
}

export function getHealthReadinessInfo(
  checkReadiness: () => DatabaseReadinessState = getDatabaseReadiness,
): { ready: boolean; data: HealthReadinessInfo } {
  const dbState = checkReadiness();

  if (dbState.connected) {
    return {
      ready: true,
      data: {
        status: 'ready',
        database: 'connected',
      },
    };
  }

  return {
    ready: false,
    data: {
      status: 'unavailable',
      database: 'disconnected',
    },
  };
}
