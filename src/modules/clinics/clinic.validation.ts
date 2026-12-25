import { z } from 'zod';

import { CLINIC_CATEGORIES } from '../../constants/app.constants.js';

export const clinicsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  location: z.string().trim().max(80).optional(),
  department: z.string().trim().max(80).optional(),
  category: z.enum(CLINIC_CATEGORIES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(24).default(9),
});

export type ClinicsQueryInput = z.infer<typeof clinicsQuerySchema>;
