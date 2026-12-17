import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { CheckInTicket, OFFLINE_CLOCK_GRACE_MS } from '../dist/check-in.js';
import { OfflineCheckIn } from '../dist/offline-check-in.js';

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

test('offline sync admits bounded forward clock skew via database clock, rejects out-of-window captures, and preserves snapshot precedence and replay', async () => {
  const validCredential = 'b'.repeat(32);
  const absentCredential = 'c'.repeat(32);
  const validHash = createHash('sha256').update(validCredential).digest('hex');
  const absentHash = createHash('sha256').update(absentCredential).digest('hex');
  const tickets = new Map([
    [
      validHash,
      {
        id: randomUUID(),
        saleId: eventId,
        organizationId,
        orderId: randomUUID(),
        usedAt: null,
      },
    ],
    [
      absentHash,
      {
        id: randomUUID(),
        saleId: eventId,
        organizationId,
        orderId: randomUUID(),
        usedAt: null,
      },
    ],
  ]);
  const checkIns = new Map();
  let currentClock = 0;
  let sessionRow = {
    id: sessionId,
    actorSubject: 'staff',
    deviceId,
    organizationId,
    eventId,
    issuedAt: new Date(iso(0)),
    expiresAt: new Date(iso(1_800_000)),
    hashes: [validHash],
  };
  const admissionWindow = { admissionStartsAt: iso(-60_000), admissionEndsAt: iso(3_600_000) };
  const closedWindow = { ...admissionWindow, admissionStartsAt: admissionWindow.admissionEndsAt };
  const tx = {
    $executeRaw: async () => {},
    $queryRaw: async ([sql], arg) => {
      if (sql.includes('clock_timestamp')) return [{ now: new Date(iso(currentClock)) }];
      const found = tickets.get(arg);
      return found ? [found] : [];
    },
    checkIn: {
      findUnique: async ({ where }) => checkIns.get(where.requestId) ?? null,
      create: async ({ data }) => {
        checkIns.set(data.requestId, data);
        return data;
      },
    },
    ticket: {
      findUnique: async ({ where }) => (where.qrHash ? (tickets.get(where.qrHash) ?? null) : null),
      update: async ({ where, data }) => {
        for (const row of tickets.values()) {
          if (row.id === where.id) row.usedAt = data.usedAt;
        }
      },
    },
    refundGate: { findUnique: async () => null },
    offlineSession: {
      findUnique: async ({ where }) => (where.id === sessionRow.id ? sessionRow : null),
    },
  };
  const db = {
    offlineSession: tx.offlineSession,
    $transaction: (run) => run(tx),
  };
  const service = new OfflineCheckIn(db, randomBytes(32).toString('hex'));

  // Future capture past admissionEndsAt + grace must fail closed without consuming the ticket.
  const outOfWindow = await service.sync(
    'staff',
    {
      sessionId,
      deviceId,
      operations: [
        {
          requestId: randomUUID(),
          credential: validCredential,
          capturedAt: iso(3_600_000 + OFFLINE_CLOCK_GRACE_MS),
        },
      ],
    },
    admissionWindow,
  );
  assert.deepEqual(
    [
      outOfWindow.results[0].result,
      outOfWindow.results[0].reason,
      outOfWindow.results[0].admittedAt,
    ],
    ['WINDOW_CLOSED', 'SNAPSHOT_EXPIRED', null],
  );
  assert.equal(tickets.get(validHash).usedAt, null);

  // Device clock skewed forward within OFFLINE_CLOCK_GRACE_MS is admitted using the authoritative DB clock.
  const skewedOperation = {
    requestId: randomUUID(),
    credential: validCredential,
    capturedAt: iso(30_000),
  };
  const admitted = await service.sync(
    'staff',
    { sessionId, deviceId, operations: [skewedOperation] },
    admissionWindow,
  );
  assert.equal(admitted.results[0].result, 'ADMITTED');
  assert.equal(admitted.results[0].reason, null);
  const audit = checkIns.get(skewedOperation.requestId);
  assert.equal(audit.capturedAt.toISOString(), skewedOperation.capturedAt);
  assert.equal(audit.checkedAt.toISOString(), admitted.results[0].admittedAt);
  assert.ok(audit.checkedAt < audit.capturedAt);

  // Snapshot membership check runs before window bounds when capture timestamp is valid.
  const absent = await service.sync(
    'staff',
    {
      sessionId,
      deviceId,
      operations: [
        { requestId: randomUUID(), credential: absentCredential, capturedAt: iso(30_000) },
      ],
    },
    closedWindow,
  );
  assert.deepEqual(
    [absent.results[0].result, absent.results[0].reason],
    ['INVALID_TICKET', 'NOT_IN_SNAPSHOT'],
  );

  // Lost reply replay returns the committed admission even after the snapshot expires.
  sessionRow = {
    ...sessionRow,
    issuedAt: new Date(iso(-60_000)),
    expiresAt: new Date(iso(-1_000)),
  };
  assert.deepEqual(
    await service.sync(
      'staff',
      { sessionId, deviceId, operations: [skewedOperation] },
      admissionWindow,
    ),
    admitted,
  );
  await assert.rejects(
    () =>
      service.sync(
        'staff',
        {
          sessionId,
          deviceId,
          operations: [{ ...skewedOperation, capturedAt: iso(29_000) }],
        },
        admissionWindow,
      ),
    (error) => error.getStatus() === 409,
  );
  currentClock = 1_000;
  const expired = await service.sync(
    'staff',
    {
      sessionId,
      deviceId,
      operations: [
        { requestId: randomUUID(), credential: absentCredential, capturedAt: iso(30_000) },
      ],
    },
    closedWindow,
  );
  assert.deepEqual(
    [expired.results[0].result, expired.results[0].reason],
    ['WINDOW_CLOSED', 'SNAPSHOT_EXPIRED'],
  );
});
