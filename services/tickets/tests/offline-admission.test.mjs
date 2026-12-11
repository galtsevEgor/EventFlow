import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { CheckInTicket } from '../dist/check-in.js';

const credential = 'a'.repeat(32);
const eventId = randomUUID();
const organizationId = randomUUID();
const deviceId = randomUUID();
const sessionId = randomUUID();
const now = Date.parse('2030-01-01T12:00:00Z');
const iso = (time) => new Date(now + time).toISOString();
const window = { admissionStartsAt: iso(-120_000), admissionEndsAt: iso(120_000) };

async function scan({
  checked = 0,
  issued = -1000,
  expires = 120_000,
  captured,
  admission = window,
}) {
  const audits = [];
  const uses = [];
  const ticket = {
    id: randomUUID(),
    saleId: eventId,
    organizationId,
    orderId: randomUUID(),
    usedAt: null,
  };
  const tx = {
    $executeRaw: async () => {},
    $queryRaw: async ([sql]) =>
      sql.includes('clock_timestamp') ? [{ now: new Date(iso(checked)) }] : [ticket],
    checkIn: { findUnique: async () => null, create: async ({ data }) => audits.push(data) },
    ticket: { findUnique: async () => ticket, update: async ({ data }) => uses.push(data.usedAt) },
    refundGate: { findUnique: async () => null },
    offlineSession: {
      findUnique: async () => ({
        actorSubject: 'staff',
        deviceId,
        organizationId,
        eventId,
        issuedAt: new Date(iso(issued)),
        expiresAt: new Date(iso(expires)),
        hashes: [createHash('sha256').update(credential).digest('hex')],
      }),
    },
  };
  const result = await new CheckInTicket({ $transaction: (run) => run(tx) }).run(
    'staff',
    { requestId: randomUUID(), credential, eventId, organizationId },
    admission,
    captured === undefined ? undefined : { sessionId, deviceId, capturedAt: iso(captured) },
  );
  assert.equal(audits.length, 1);
  assert.equal(uses.length, result.result === 'ADMITTED' ? 1 : 0);
  return result;
}

test('offline capture timestamps are bounded by issuance, expiry and the database clock', async () => {
  for (const captured of [-61_000, 60_000]) {
    const result = await scan({ captured });
    assert.equal(result.result, 'ADMITTED');
    assert.equal(result.admittedAt.toISOString(), iso(0));
  }
  for (const input of [
    { captured: -61_001 },
    { captured: 60_001 },
    { expires: 20_000, captured: 20_001 },
  ]) {
    const result = await scan(input);
    assert.equal(result.result, 'WINDOW_CLOSED');
    assert.equal(result.reason, 'SNAPSHOT_EXPIRED');
  }
});

test('the admission close grace only accepts in-window captures from a close-capped snapshot', async () => {
  assert.equal((await scan({ checked: 121_000, captured: 119_000 })).result, 'ADMITTED');
  for (const input of [
    { checked: 121_000, captured: 120_000 },
    { checked: 121_000, captured: 118_000, expires: 119_000 },
    { checked: 180_001, captured: 119_000 },
    { checked: 121_000 },
    { checked: -122_000, issued: -180_000, captured: -119_000 },
    { checked: 0, issued: -150_000, captured: -120_001 },
  ])
    assert.equal((await scan(input)).result, 'WINDOW_CLOSED');
});
