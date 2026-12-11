import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { ticketsDatabase } from '../../../tests/helpers/tickets-database.mjs';
import { OfflineCheckIn } from '../dist/offline-check-in.js';

test('session retention is bounded per actor and event, even across concurrent preparations', async () => {
  const { db, close } = await ticketsDatabase();
  try {
    const scope = { organizationId: randomUUID(), eventId: randomUUID() };
    const actorSubject = 'staff';
    const input = { ...scope, deviceId: randomUUID() };
    const issuedAt = new Date(Date.now() - 48 * 60 * 60_000);
    const row = () => ({ id: randomUUID(), ...input, actorSubject, issuedAt, hashes: [] });
    const recent = Array.from({ length: 40 }, (_, index) => ({
      ...row(),
      expiresAt: new Date(Date.now() - (index + 2) * 60_000),
    }));
    const old = { ...row(), expiresAt: new Date(+issuedAt + 60_000) };
    const otherActor = { ...old, id: randomUUID(), actorSubject: 'another-staff' };
    const otherEvent = { ...old, id: randomUUID(), eventId: randomUUID() };
    await db.offlineSession.createMany({ data: [...recent, old, otherActor, otherEvent] });

    const offline = new OfflineCheckIn(db, randomBytes(32).toString('hex'));
    const window = {
      admissionStartsAt: new Date(Date.now() - 60_000).toISOString(),
      admissionEndsAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    };
    await offline.prepare(actorSubject, input, window);
    const retained = await db.offlineSession.findMany({ where: { ...scope, actorSubject } });
    assert.equal(retained.length, 33);
    assert.ok(retained.some(({ id }) => id === recent[0].id));
    assert.ok(!retained.some(({ id }) => id === old.id || id === recent.at(-1).id));
    assert.equal(
      await db.offlineSession.count({ where: { id: { in: [otherActor.id, otherEvent.id] } } }),
      2,
    );

    for (let index = 0; index < 14; index++) await offline.prepare(actorSubject, input, window);
    const outcomes = await Promise.allSettled([
      offline.prepare(actorSubject, input, window),
      offline.prepare(actorSubject, input, window),
    ]);
    assert.equal(outcomes.filter(({ status }) => status === 'fulfilled').length, 1);
    const denied = outcomes.find(({ status }) => status === 'rejected').reason;
    assert.equal(denied.getStatus(), 429);
    assert.equal(await db.offlineSession.count({ where: { ...scope, actorSubject } }), 48);
  } finally {
    await close();
  }
});
