import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createStep04TestHarness } from './helpers/inMemoryStep04Harness.js';

describe('Doctor Discovery, Compound Search (Challenge 04) & Homepage Overview', () => {
  it('applies compound filters, validates fee bounds, includes 0-review doctors when minRating is omitted, and paginates deterministically', async () => {
    const harness = createStep04TestHarness();

    // Validation: minFee > maxFee -> 400
    const badFees = await request(harness.app).get('/api/doctors?minFee=2000&maxFee=1000');
    expect(badFees.status).toBe(400);

    // Validation: oversized limit (>48) -> 400
    const badLimit = await request(harness.app).get('/api/doctors?limit=100');
    expect(badLimit.status).toBe(400);

    // Compound filter: Cardiology + Dhaka + Online (omitting minRating includes 0-review Dr. New Specialist)
    const cardioDhaka = await request(harness.app).get(
      '/api/doctors?department=Cardiology&location=Dhaka&mode=Online&sort=fee_asc',
    );
    expect(cardioDhaka.status).toBe(200);
    expect(cardioDhaka.body.data.map((d: { fullName: string }) => d.fullName)).toEqual([
      'Dr. New Specialist',
      'Dr. Farhana Rahman',
    ]);

    // Adding minRating=4 excludes 0-review specialist
    const cardioRated = await request(harness.app).get(
      '/api/doctors?department=Cardiology&location=Dhaka&mode=Online&minRating=4',
    );
    expect(cardioRated.status).toBe(200);
    expect(cardioRated.body.data).toHaveLength(1);
    expect(cardioRated.body.data[0].fullName).toBe('Dr. Farhana Rahman');

    // Condition filter + fee range
    const migraine = await request(harness.app).get(
      '/api/doctors?condition=Migraine&minFee=1000&maxFee=1500',
    );
    expect(migraine.status).toBe(200);
    expect(migraine.body.data).toHaveLength(1);
    expect(migraine.body.data[0].fullName).toBe('Dr. Tanvir Ahmed');

    // Strict clinicId matching: must NEVER fall back to same-city doctors
    const telehealthClinicId = harness.clinicIdBySlug.get('caresync-national-telehealth-hub')!;
    const clinicFiltered = await request(harness.app).get(
      `/api/doctors?clinicId=${telehealthClinicId}`,
    );
    expect(clinicFiltered.status).toBe(200);
    expect(clinicFiltered.body.data).toHaveLength(1);
    expect(clinicFiltered.body.data[0].fullName).toBe('Dr. Rafiqul Haque');

    // Deterministic pagination across pages with zero duplicates
    const p1 = await request(harness.app).get('/api/doctors?sort=fee_asc&page=1&limit=3');
    const p2 = await request(harness.app).get('/api/doctors?sort=fee_asc&page=2&limit=3');
    const p3 = await request(harness.app).get('/api/doctors?sort=fee_asc&page=3&limit=3');
    expect(p1.body.meta.total).toBe(8);
    expect(p1.body.meta.totalPages).toBe(3);

    const allIds = [
      ...p1.body.data.map((d: { id: string }) => d.id),
      ...p2.body.data.map((d: { id: string }) => d.id),
      ...p3.body.data.map((d: { id: string }) => d.id),
    ];
    expect(allIds).toHaveLength(8);
    expect(new Set(allIds).size).toBe(8);
  });

  it('excludes pending and suspended doctors from all public endpoints and enforces strict privacy projection', async () => {
    const harness = createStep04TestHarness();

    const listRes = await request(harness.app).get('/api/doctors?limit=48');
    const names = listRes.body.data.map((d: { fullName: string }) => d.fullName);
    expect(names).not.toContain('Dr. Pending Hidden');
    expect(names).not.toContain('Dr. Suspended Hidden');

    // Verify private fields are stripped from public payloads
    const sample = listRes.body.data[0];
    expect(sample.email).toBeUndefined();
    expect(sample.phone).toBeUndefined();
    expect(sample.storageKey).toBeUndefined();
    expect(sample.rejectionReason).toBeUndefined();
    expect(sample.documentIds).toBeUndefined();

    // Direct detail access to pending or suspended doctor returns 404
    expect((await request(harness.app).get('/api/doctors/doc-profile-pending')).status).toBe(404);
    expect((await request(harness.app).get('/api/doctors/doc-profile-suspended')).status).toBe(404);

    // Suspended doctor's city (Rajshahi) does not appear in public locations
    const locRes = await request(harness.app).get('/api/doctors/locations');
    expect(locRes.status).toBe(200);
    expect(locRes.body.data).toEqual(['Chattogram', 'Dhaka', 'Sylhet']);
  });

  it('serves featured doctors, autocomplete suggestions, details, related specialists, and honest homepage metrics', async () => {
    const harness = createStep04TestHarness();

    // Featured doctors only include verified eligible specialists
    const featured = await request(harness.app).get('/api/doctors/featured?limit=4');
    expect(featured.status).toBe(200);
    expect(featured.body.data).toHaveLength(4);
    expect(featured.body.data.every((d: { isVerified: boolean }) => d.isVerified)).toBe(true);

    // Autocomplete suggestions
    const suggestions = await request(harness.app).get('/api/doctors/suggestions?search=card');
    expect(suggestions.status).toBe(200);
    expect(suggestions.body.data.departments.length).toBeGreaterThanOrEqual(1);
    expect(suggestions.body.data.doctors.length).toBeGreaterThanOrEqual(1);

    // Doctor details + related specialists
    const detail = await request(harness.app).get('/api/doctors/doc-profile-1');
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      id: 'doc-profile-1',
      fullName: 'Dr. Farhana Rahman',
      registrationNumber: 'BMDC-A-54821',
    });

    const related = await request(harness.app).get('/api/doctors/doc-profile-1/related?limit=4');
    expect(related.status).toBe(200);
    expect(related.body.data).toHaveLength(1);
    expect(related.body.data[0].id).toBe('doc-profile-new-cardio');

    // Homepage overview returns null satisfaction & averageRating when ratingCount === 0
    const homeRes = await request(harness.app).get('/api/home');
    expect(homeRes.status).toBe(200);
    expect(homeRes.body.data.metrics).toMatchObject({
      completedConsultations: 0,
      verifiedDoctors: 7,
      activeDepartments: 8,
      satisfactionPercentage: null,
      averageRating: null,
      ratingCount: 0,
    });
    expect(homeRes.body.data.featuredDoctors).toHaveLength(4);
    expect(homeRes.body.data.departments).toHaveLength(8);
  });
});
