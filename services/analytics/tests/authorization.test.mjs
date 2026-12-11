import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { AnalyticsController } from '../dist/controller.js';

test('organization reports reject unverified users before checking policy', async () => {
  const controller = new AnalyticsController(
    { user: async () => ({ emailVerified: false }) },
    { token: () => assert.fail('policy must follow email verification') },
    {},
  );
  for (const read of ['read', 'waitlistReport']) {
    await assert.rejects(
      () => controller[read]('Bearer user', randomUUID(), {}, {}),
      (error) => error.getStatus() === 403 && error.getResponse().code === 'EMAIL_UNVERIFIED',
    );
  }
});
