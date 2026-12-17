import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialDocument } from '@eventflow/collaboration';
import { DraftClient, type EditorStatus } from '../src/collaboration/client';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
    }),
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => map.clear(),
  };
}

function createWindowStub() {
  const target = new EventTarget();
  return Object.assign(target, {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  });
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState = FakeWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  send = vi.fn();

  constructor(readonly url: URL) {
    FakeWebSocket.instances.push(this);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }

  failBeforeOpen() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onerror?.();
    this.onclose?.();
  }

  openWithSnapshot(epoch: string) {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
    this.onmessage?.({
      data: JSON.stringify({
        type: 'snapshot',
        peerId: crypto.randomUUID(),
        snapshot: {
          epoch,
          state: Buffer.from(initialDocument('Привет').state).toString('base64'),
          version: 1,
          canEdit: true,
          description: 'Привет',
        },
      }),
    });
  }
}

afterEach(() => {
  FakeWebSocket.instances = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('DraftClient resilience and persistence debounce', () => {
  it('stops reconnecting and transitions to unavailable after consecutive pre-open WS failures', async () => {
    vi.useFakeTimers();
    const store = createMemoryStorage();
    const win = createWindowStub();
    vi.stubGlobal('sessionStorage', store);
    vi.stubGlobal('window', win);
    vi.stubGlobal('location', new URL('https://eventflow.test/organizer/'));
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 })),
    );

    const statuses: EditorStatus[] = [];
    const client = new DraftClient(
      crypto.randomUUID(),
      crypto.randomUUID(),
      'actor',
      (s) => statuses.push(s),
      () => {},
    );

    expect(FakeWebSocket.instances).toHaveLength(1);
    FakeWebSocket.instances[0]!.failBeforeOpen();
    await vi.advanceTimersByTimeAsync(100);
    expect(statuses.at(-1)?.connection).toBe('unavailable');
    expect(statuses.at(-1)?.error).toContain('недоступно');

    await vi.advanceTimersByTimeAsync(30_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    client.destroy();
  });

  it('recovers a cached draft after two failed handshakes without discarding local edits', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('sessionStorage', createMemoryStorage());
    vi.stubGlobal('window', createWindowStub());
    vi.stubGlobal('location', new URL('https://eventflow.test/organizer/'));
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 426 })),
    );

    const organizationId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const epoch = crypto.randomUUID();
    const statuses: EditorStatus[] = [];
    const open = () =>
      new DraftClient(
        organizationId,
        eventId,
        'actor',
        (s) => statuses.push(s),
        () => {},
      );
    const original = open();
    FakeWebSocket.instances[0]!.openWithSnapshot(epoch);
    FakeWebSocket.instances[0]!.failBeforeOpen();
    original.doc.getText('description').insert(0, 'Offline edit ');
    original.destroy();

    const restored = open();
    try {
      expect(restored.doc.getText('description').toString()).toContain('Offline edit');
      FakeWebSocket.instances[1]!.failBeforeOpen();
      await vi.advanceTimersByTimeAsync(500);
      FakeWebSocket.instances[2]!.failBeforeOpen();
      await vi.advanceTimersByTimeAsync(1000);
      expect(FakeWebSocket.instances).toHaveLength(4);
      FakeWebSocket.instances[3]!.openWithSnapshot(epoch);
      expect(statuses.at(-1)?.connection).toBe('online');
      expect(restored.doc.getText('description').toString()).toContain('Offline edit');
    } finally {
      restored.destroy();
    }
  });

  it('debounces sessionStorage writes to 350ms and flushes immediately on pagehide', async () => {
    vi.useFakeTimers();
    const store = createMemoryStorage();
    const win = createWindowStub();
    vi.stubGlobal('sessionStorage', store);
    vi.stubGlobal('window', win);
    vi.stubGlobal('location', new URL('https://eventflow.test/organizer/'));
    vi.stubGlobal('WebSocket', FakeWebSocket);

    const client = new DraftClient(
      crypto.randomUUID(),
      crypto.randomUUID(),
      'actor',
      () => {},
      () => {},
    );
    FakeWebSocket.instances[0]!.openWithSnapshot(crypto.randomUUID());
    // Drop connection so flush() at 300ms does not eagerly persist an inflight network send.
    FakeWebSocket.instances[0]!.failBeforeOpen();
    const initialWrites = store.setItem.mock.calls.length;

    const text = client.doc.getText('description');
    text.insert(text.length, '!');
    text.insert(text.length, '!');
    text.insert(text.length, '!');
    expect(store.setItem.mock.calls.length).toBe(initialWrites);

    await vi.advanceTimersByTimeAsync(349);
    expect(store.setItem.mock.calls.length).toBe(initialWrites);
    await vi.advanceTimersByTimeAsync(1);
    expect(store.setItem.mock.calls.length).toBe(initialWrites + 1);

    text.insert(text.length, '?');
    expect(store.setItem.mock.calls.length).toBe(initialWrites + 1);
    win.dispatchEvent(new Event('pagehide'));
    expect(store.setItem.mock.calls.length).toBe(initialWrites + 2);

    client.destroy();
  });
});
