import { Component, useEffect, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { MotionConfig } from 'motion/react';
import { z } from 'zod';
import { Alert, Button } from '@eventflow/ui';
import { gateDatabase as db } from './database';
import { useGateIdentity, useNavigatorOnline } from './identity';
import { useGate } from './use-gate';
import { GatePreparation } from './preparation';
import { GateScanInput } from './scan-input';
import { GateScanQueue } from './scan-queue';
import { registerGateWorker } from './pwa';
import { Brand } from '../brand';
import './gate.css';

function useSnapshotExpired(expiresAt: string | undefined): boolean {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    if (!expiresAt) return;
    const deadline = Date.parse(expiresAt);
    if (!Number.isFinite(deadline)) return;
    const delay = deadline - Date.now();
    if (delay <= 0) return;
    // Schedule a single transition at exact expiry instead of re-rendering Gate every second.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(delay, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  return expiresAt ? now >= Date.parse(expiresAt) : true;
}

function GateUpdateBanner({ busy }: { busy?: boolean }) {
  const [update, setUpdate] = useState<ServiceWorkerRegistration | null>(null);
  const [reloading, setReloading] = useState(false);
  const allPending = useLiveQuery(
    () => db.scans.filter((scan) => scan.state === 'PENDING').count(),
    [],
    0,
  );

  useEffect(() => {
    void registerGateWorker(setUpdate).catch(() => {});
  }, []);

  if (!update) return null;

  async function applyUpdate() {
    if (!update?.waiting) {
      setUpdate(null);
      return;
    }
    if (await db.scans.filter((scan) => scan.state === 'PENDING').count()) return;
    setReloading(true);
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
      once: true,
    });
    update.waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
  }

  return (
    <aside className="gate-notice">
      <p>Доступно обновление сканера. Сначала синхронизируйте очередь во всех вкладках.</p>
      <Button
        disabled={allPending > 0 || Boolean(busy) || reloading || !update.waiting}
        onClick={() => void applyUpdate()}
      >
        Обновить приложение
      </Button>
    </aside>
  );
}

function GateFooter() {
  return (
    <footer className="site-footer gate-footer">
      <div className="site-footer-brand">
        <span className="ef-brand-mark" aria-hidden="true" />
        <div>
          <strong>EventFlow Gate</strong>
          <span>Офлайн-сканер билетов на входе</span>
        </div>
      </div>
      <nav className="site-footer-links" aria-label="Разделы сканера">
        <a href="/organizer/gate/">Подготовленные события</a>
        <a href="/organizer/">Кабинет организатора</a>
        <a href="/">Афиша</a>
      </nav>
    </footer>
  );
}

function Gate({ organizationId, eventId }: { organizationId: string; eventId: string }) {
  const gate = useGate(organizationId, eventId);
  const expired = useSnapshotExpired(gate.snapshot?.manifest.expiresAt);
  const canCapture =
    !!gate.worker &&
    !!gate.ready &&
    gate.ready === gate.snapshot?.id &&
    gate.actorMatches &&
    !expired &&
    !gate.snapshot?.blocked;
  const returnTo = location.pathname + location.search;

  return (
    <main className="gate-shell">
      <header className="gate-header">
        <Brand href="/organizer/" caption="Сканер билетов" />
        <a href="/organizer/gate/">Подготовленные события</a>
      </header>
      <h1>Проверка билетов</h1>
      <p className={'gate-connection ' + (gate.online ? 'online' : 'offline')} role="status">
        {gate.online ? 'Есть подключение' : 'Офлайн · проверки сохраняются на устройстве'}
      </p>
      <p className="muted">Мероприятие {eventId.slice(0, 8)}</p>
      <aside className="gate-notice">
        Проверка без сети предварительная. До ответа сервера допуск не подтверждён: другой сканер
        или возврат могут изменить результат.
      </aside>
      {!gate.verifiedUser && (
        <p>
          <a href={'/api/v1/auth/login?returnTo=' + encodeURIComponent(returnTo)}>
            Войти для подготовки и синхронизации
          </a>
        </p>
      )}
      {gate.session.data?.user && !gate.session.data.user.emailVerified && (
        <Alert>Подтвердите email.</Alert>
      )}
      <GatePreparation
        snapshot={gate.snapshot}
        expired={expired}
        canPrepare={Boolean(
          gate.online && gate.verifiedUser && !gate.prepare.isPending && gate.worker,
        )}
        onPrepare={() => gate.prepare.mutate()}
      />
      <GateScanInput
        worker={gate.worker}
        canCapture={canCapture}
        capturing={gate.capture.isPending}
        capture={gate.capture.mutate}
      />
      <GateScanQueue
        rows={gate.rows}
        canSync={Boolean(
          gate.online && gate.verifiedUser && gate.pending > 0 && !gate.sync.isPending,
        )}
        syncing={gate.sync.isPending}
        onSync={() => gate.sync.mutate()}
      />
      {gate.error && <Alert>{gate.error.message}</Alert>}
      <GateUpdateBanner busy={gate.sync.isPending} />
      {!import.meta.env.PROD && (
        <p className="muted">
          Перезапуск без сети проверяется в локальной собранной версии приложения.
        </p>
      )}
      <Button
        variant="secondary"
        disabled={gate.sync.isPending || gate.capture.isPending || !gate.actor}
        onClick={() => {
          if (
            confirm(
              'Удалить локальный снимок и историю этого мероприятия? Несинхронизированные проверки будут потеряны.',
            )
          )
            gate.discard.mutate();
        }}
      >
        Удалить локальные данные
      </Button>
      <GateFooter />
    </main>
  );
}

function GateIndex() {
  const online = useNavigatorOnline();
  const { session, actor, identityError } = useGateIdentity(online);
  const snapshots = useLiveQuery(
    () => (actor ? db.snapshots.filter((s) => s.actorSubject === actor).toArray() : []),
    [actor],
    [],
  );
  const unique = [...new Map((snapshots ?? []).map((s) => [s.eventId, s])).values()];
  return (
    <main className="gate-shell">
      <header className="gate-header">
        <Brand href="/organizer/" caption="Сканер билетов" />
      </header>
      <section aria-labelledby="gate-index-title">
        <h1 id="gate-index-title">Сканер билетов</h1>
        {identityError && <Alert>{identityError.message}</Alert>}
        <p>Подготовьте мероприятие из кабинета, пока есть сеть. Затем открывайте его здесь.</p>
        {session.data?.user === null && (
          <a
            className="ef-button login-link"
            href="/api/v1/auth/login?returnTo=%2Forganizer%2Fgate%2F"
          >
            Войти в аккаунт
          </a>
        )}
        {unique.length > 0 && (
          <ul className="gate-event-list">
            {unique.map((s) => (
              <li key={s.eventId}>
                <a href={'/organizer/gate/?org=' + s.organizationId + '&event=' + s.eventId}>
                  Мероприятие {s.eventId.slice(0, 8)}
                </a>
              </li>
            ))}
          </ul>
        )}
        <p>
          <a href="/organizer/">Открыть кабинет организатора</a>
        </p>
      </section>
      <GateUpdateBanner />
      <GateFooter />
    </main>
  );
}

class GateBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <main className="gate-shell">
        <h1>Локальное хранилище недоступно</h1>
        <Alert>
          Проверки не подтверждены. Проверьте доступность хранилища браузера и откройте сканер
          заново.
        </Alert>
        <a href="/organizer/">Вернуться в кабинет</a>
      </main>
    ) : (
      this.props.children
    );
  }
}

const uuidLower = z.uuid().transform((value) => value.toLowerCase());

export function GateApp() {
  const query = new URLSearchParams(location.search),
    ids = z
      .object({ organizationId: uuidLower, eventId: uuidLower })
      .safeParse({ organizationId: query.get('org'), eventId: query.get('event') });
  return (
    <MotionConfig reducedMotion="user">
      <GateBoundary>
        {ids.success ? (
          <Gate organizationId={ids.data.organizationId} eventId={ids.data.eventId} />
        ) : (
          <GateIndex />
        )}
      </GateBoundary>
    </MotionConfig>
  );
}
