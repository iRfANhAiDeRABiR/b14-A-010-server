import { Router } from 'express';

import { createHomeController } from './home.controller.js';
import type { HomeServiceDependencies } from './home.service.js';

export interface HomeRouterOptions {
  serviceDeps?: HomeServiceDependencies;
}

export function createHomeRouter(options: HomeRouterOptions = {}): Router {
  const router = Router();
  const controller = createHomeController(options.serviceDeps);

  router.get('/', controller.getOverview);

  return router;
}
