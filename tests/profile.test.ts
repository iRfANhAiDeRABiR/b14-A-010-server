import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createStep03TestHarness,
  SPOOFED_HTML_BYTES,
  VALID_JPEG_BYTES,
  VALID_PNG_BYTES,
} from './helpers/inMemoryStep03Harness.js';

describe('User Profile & ImgBB Avatar Proxy (/api/profile)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('retrieves authenticated profile and updates only allowlisted editable fields (including Bangla text)', async () => {
    const harness = await createStep03TestHarness();
    cleanups.push(harness.cleanup);

    const { token, user } = harness.seedUser({
      name: 'Nusrat Jahan',
      email: 'nusrat@example.com',
      role: 'patient',
      phone: '+8801711000000',
      bio: 'Initial patient bio',
    });

    // Unauthenticated rejected
    expect((await request(harness.app).get('/api/profile')).status).toBe(401);

    // Fetch profile
    const getRes = await request(harness.app)
      .get('/api/profile')
      .set('Cookie', [`caresync_access=${token}`]);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data).toMatchObject({
      id: user._id,
      name: 'Nusrat Jahan',
      email: 'nusrat@example.com',
      phone: '+8801711000000',
      bio: 'Initial patient bio',
      role: 'patient',
    });

    // Attempt mass-assignment with privileged fields alongside valid edits
    const patchRes = await request(harness.app)
      .patch('/api/profile')
      .set('Cookie', [`caresync_access=${token}`])
      .send({
        name: 'নুসরাত জাহান (Nusrat)',
        phone: '+880 1711-223344',
        bio: 'Prefer morning telehealth appointments.',
        role: 'admin',
        accountStatus: 'suspended',
        isVerified: true,
        email: 'hacked@example.com',
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data).toMatchObject({
      name: 'নুসরাত জাহান (Nusrat)',
      phone: '+880 1711-223344',
      bio: 'Prefer morning telehealth appointments.',
      role: 'patient',
      accountStatus: 'active',
      email: 'nusrat@example.com',
    });
  });

  it('rejects invalid phone formats and oversized bio strings', async () => {
    const harness = await createStep03TestHarness();
    cleanups.push(harness.cleanup);

    const { token } = harness.seedUser({
      name: 'Patient One',
      email: 'p1@example.com',
      role: 'patient',
    });

    const badPhone = await request(harness.app)
      .patch('/api/profile')
      .set('Cookie', [`caresync_access=${token}`])
      .send({ name: 'Patient One', phone: 'not-a-phone!!', bio: '' });
    expect(badPhone.status).toBe(400);

    const longBio = await request(harness.app)
      .patch('/api/profile')
      .set('Cookie', [`caresync_access=${token}`])
      .send({ name: 'Patient One', phone: '', bio: 'a'.repeat(801) });
    expect(longBio.status).toBe(400);
  });

  it('proxies validated avatar uploads to ImgBB and persists the returned HTTPS URL', async () => {
    const mockUpload = vi.fn(async () => ({
      url: 'https://i.ibb.co/caresync/avatar-123.png',
      deleteUrl: 'https://ibb.co/delete/123',
    }));

    const harness = await createStep03TestHarness({
      imgbbApiKey: 'mock-server-key',
      uploadToImgBB: mockUpload,
    });
    cleanups.push(harness.cleanup);

    const { token, user } = harness.seedUser({
      name: 'Avatar Tester',
      email: 'avatar@example.com',
      role: 'patient',
    });

    const res = await request(harness.app)
      .post('/api/profile/avatar')
      .set('Cookie', [`caresync_access=${token}`])
      .attach('avatar', VALID_PNG_BYTES, { filename: 'photo.png', contentType: 'image/png' });

    expect(res.status).toBe(200);
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(res.body.data.profileImage).toBe('https://i.ibb.co/caresync/avatar-123.png');
    expect(res.body.data.user.profileImage).toBe('https://i.ibb.co/caresync/avatar-123.png');
    expect(harness.users.get(user._id)?.profileImage).toBe(
      'https://i.ibb.co/caresync/avatar-123.png',
    );
  });

  it('rejects magic-byte spoofed avatars, oversized uploads, and unconfigured ImgBB keys', async () => {
    const harness = await createStep03TestHarness({ imgbbApiKey: '' });
    cleanups.push(harness.cleanup);

    const { token } = harness.seedUser({
      name: 'Security Tester',
      email: 'sec@example.com',
      role: 'patient',
    });

    // HTML file claiming to be image/png must be rejected via magic bytes
    const spoofRes = await request(harness.app)
      .post('/api/profile/avatar')
      .set('Cookie', [`caresync_access=${token}`])
      .attach('avatar', SPOOFED_HTML_BYTES, { filename: 'evil.png', contentType: 'image/png' });
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.code).toBe('VALIDATION_ERROR');

    // Valid JPEG with empty IMGBB_API_KEY returns 503 Service Unavailable
    const unconfiguredRes = await request(harness.app)
      .post('/api/profile/avatar')
      .set('Cookie', [`caresync_access=${token}`])
      .attach('avatar', VALID_JPEG_BYTES, { filename: 'valid.jpg', contentType: 'image/jpeg' });
    expect(unconfiguredRes.status).toBe(503);

    // Oversized file (>5 MB) returns 413 Payload Too Large
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 128, 0xaa);
    const bigRes = await request(harness.app)
      .post('/api/profile/avatar')
      .set('Cookie', [`caresync_access=${token}`])
      .attach('avatar', oversized, { filename: 'huge.jpg', contentType: 'image/jpeg' });
    expect(bigRes.status).toBe(413);
  });
});
