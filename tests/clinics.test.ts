import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createStep04TestHarness } from './helpers/inMemoryStep04Harness.js';

describe('Public Clinics Directory & Details (/api/clinics)', () => {
  it('filters clinics by search, location, department, and category with accurate pagination', async () => {
    const harness = createStep04TestHarness();

    const allRes = await request(harness.app).get('/api/clinics?page=1&limit=2');
    expect(allRes.status).toBe(200);
    expect(allRes.body.data).toHaveLength(2);
    expect(allRes.body.meta).toMatchObject({
      page: 1,
      limit: 2,
      total: 5,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: false,
    });

    // Filter by location + department
    const dhakaCardio = await request(harness.app).get(
      '/api/clinics?location=Dhaka&department=Cardiology',
    );
    expect(dhakaCardio.status).toBe(200);
    expect(dhakaCardio.body.data).toHaveLength(1);
    expect(dhakaCardio.body.data[0].name).toBe('United Heart & Vascular Care');
    // Strictly affiliated eligible doctors (Farhana + New Specialist = 2; excludes pending/suspended & other Dhaka clinics)
    expect(dhakaCardio.body.data[0].doctorCount).toBe(2);

    // Filter by category
    const telehealthRes = await request(harness.app).get(
      '/api/clinics?category=Telehealth%20Provider',
    );
    expect(telehealthRes.status).toBe(200);
    expect(telehealthRes.body.data).toHaveLength(1);
    expect(telehealthRes.body.data[0].name).toBe('CareSync National Telehealth Hub');
    expect(telehealthRes.body.data[0].doctorCount).toBe(1);
  });

  it('retrieves individual clinic details by ID or slug and returns 404 when missing', async () => {
    const harness = createStep04TestHarness();
    const unitedId = harness.clinicIdBySlug.get('united-heart-vascular-care')!;

    const byId = await request(harness.app).get(`/api/clinics/${unitedId}`);
    expect(byId.status).toBe(200);
    expect(byId.body.data).toMatchObject({
      id: unitedId,
      name: 'United Heart & Vascular Care',
      city: 'Dhaka',
      coordinates: { lat: 23.7925, lng: 90.4078 },
    });

    const bySlug = await request(harness.app).get('/api/clinics/united-heart-vascular-care');
    expect(bySlug.status).toBe(200);
    expect(bySlug.body.data.id).toBe(unitedId);

    const missing = await request(harness.app).get('/api/clinics/non-existent-clinic');
    expect(missing.status).toBe(404);
  });
});
