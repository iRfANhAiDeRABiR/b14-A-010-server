import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { INITIAL_DEPARTMENTS, runCatalogSeed } from '../src/scripts/seedCatalog.js';
import { createStep04TestHarness } from './helpers/inMemoryStep04Harness.js';

describe('Medical Departments Public Discovery & Admin CRUD (/api/departments & /api/admin/departments)', () => {
  it('returns only active departments sorted alphabetically with real eligible doctor counts', async () => {
    const harness = createStep04TestHarness();

    const res = await request(harness.app).get('/api/departments');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const names = (res.body.data as Array<{ name: string }>).map((d) => d.name);
    expect(names).not.toContain('Legacy Archive Dept');
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));

    // Cardiology has 2 eligible active approved doctors (Farhana + New Specialist); pending & suspended excluded
    const cardiology = (res.body.data as Array<{ slug: string; doctorCount: number }>).find(
      (d) => d.slug === 'cardiology',
    );
    expect(cardiology?.doctorCount).toBe(2);
  });

  it('supports admin department listing, creation, collision protection, editing, and safe deletion', async () => {
    const harness = createStep04TestHarness();

    // Non-admin blocked
    expect(
      (
        await request(harness.app)
          .get('/api/admin/departments')
          .set('Cookie', [`caresync_access=${harness.patientToken}`])
      ).status,
    ).toBe(403);

    // Admin list returns active + inactive with accurate summary
    const listRes = await request(harness.app)
      .get('/api/admin/departments?sort=name_asc')
      .set('Cookie', [`caresync_access=${harness.adminToken}`]);
    expect(listRes.status).toBe(200);
    expect(listRes.body.summary).toMatchObject({
      totalDepartments: INITIAL_DEPARTMENTS.length + 1,
      activeDepartments: INITIAL_DEPARTMENTS.length,
      inactiveDepartments: 1,
    });

    // Create new department
    const createRes = await request(harness.app)
      .post('/api/admin/departments')
      .set('Cookie', [`caresync_access=${harness.adminToken}`])
      .send({
        name: 'Endocrinology',
        slug: 'endocrinology',
        description: 'Hormonal disorders, diabetes specialist care, and thyroid clinics.',
        icon: 'activity',
        isActive: true,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.slug).toBe('endocrinology');
    const createdId = createRes.body.data.id as string;

    // Duplicate slug/name rejected with 409
    const dupRes = await request(harness.app)
      .post('/api/admin/departments')
      .set('Cookie', [`caresync_access=${harness.adminToken}`])
      .send({
        name: 'Endocrinology',
        slug: 'endocrinology-2',
        description: 'Duplicate name attempt for validation.',
        icon: 'activity',
        isActive: true,
      });
    expect(dupRes.status).toBe(409);

    // Update department succeeds, while colliding slug returns 409
    const patchRes = await request(harness.app)
      .patch(`/api/admin/departments/${createdId}`)
      .set('Cookie', [`caresync_access=${harness.adminToken}`])
      .send({ isActive: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.isActive).toBe(false);

    const collidePatch = await request(harness.app)
      .patch(`/api/admin/departments/${createdId}`)
      .set('Cookie', [`caresync_access=${harness.adminToken}`])
      .send({ slug: 'cardiology' });
    expect(collidePatch.status).toBe(409);

    // Deleting a department referenced by doctors is blocked with 409 DEPARTMENT_IN_USE
    const cardiologyId = harness.deptIdBySlug.get('cardiology')!;
    const blockedDelete = await request(harness.app)
      .delete(`/api/admin/departments/${cardiologyId}`)
      .set('Cookie', [`caresync_access=${harness.adminToken}`]);
    expect(blockedDelete.status).toBe(409);
    expect(blockedDelete.body.code).toBe('DEPARTMENT_IN_USE');

    // Deleting an unused department succeeds
    const deleteRes = await request(harness.app)
      .delete(`/api/admin/departments/${createdId}`)
      .set('Cookie', [`caresync_access=${harness.adminToken}`]);
    expect(deleteRes.status).toBe(200);
  });

  it('includes all 6 required seed departments and blocks unflagged production catalog seeding', async () => {
    const slugs = INITIAL_DEPARTMENTS.map((d) => d.slug);
    expect(slugs).toEqual(
      expect.arrayContaining([
        'cardiology',
        'neurology',
        'pediatrics',
        'dermatology',
        'orthopedics',
        'general-medicine',
      ]),
    );

    await expect(runCatalogSeed({ NODE_ENV: 'production' })).rejects.toThrow(
      /Refusing to run catalog seed in production/i,
    );
  });
});
