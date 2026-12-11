'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { liveQueryPollInterval, unwrap, type Schemas } from '@eventflow/api-client';
import { Alert, Button, Select } from '@eventflow/ui';
import { SignIn, useBuyer } from './client';
import { useLiveUpdates } from './use-live-updates';

const WAITLIST_ENTRIES_POLL_INTERVAL_MS = 5_000;
const WAITLIST_AVAILABILITY_POLL_INTERVAL_MS = 30_000;
const OFFER_COUNTDOWN_TICK_MS = 1_000;

const labels: Record<Schemas['WaitlistEntry']['state'], string> = {
  WAITING: 'Ожидаем свободное место',
  RESERVING: 'Готовим предложение',
  OFFERED: 'Для вас есть билет',
  CANCELLING: 'Отменяем предложение',
  PURCHASED: 'Билет приобретён',
  EXPIRED: 'Время предложения истекло',
  CANCELLED: 'Подписка отменена',
  SKIPPED: 'У вас уже есть бронь или билет',
  CLOSED: 'Лист ожидания закрыт',
};

const ACTIVE_STATES = new Set<Schemas['WaitlistEntry']['state']>([
  'WAITING',
  'RESERVING',
  'OFFERED',
  'CANCELLING',
]);

const TERMINAL_STATES = new Set<Schemas['WaitlistEntry']['state']>([
  'PURCHASED',
  'EXPIRED',
  'CANCELLED',
  'SKIPPED',
  'CLOSED',
]);

type EntrySnapshot = { data: Schemas['WaitlistEntry']; observedAt: number };

function Entry({ entry }: { entry: Schemas['WaitlistEntry'] }) {
  const { api } = useBuyer();
  const cache = useQueryClient();

  const refresh = useCallback(async () => {
    await cache.invalidateQueries({ queryKey: ['waitlist-entry', entry.id] });
    await cache.invalidateQueries({ queryKey: ['waitlist'] });
  }, [cache, entry.id]);

  const cached = cache.getQueryData<EntrySnapshot>(['waitlist-entry', entry.id]);
  const liveState = cached?.data.state ?? entry.state;

  const live = useLiveUpdates(
    ACTIVE_STATES.has(liveState) ? `/api/v1/waitlist/${entry.id}/updates` : null,
    refresh,
  );

  const query = useQuery<EntrySnapshot>({
    queryKey: ['waitlist-entry', entry.id],
    initialData: () => ({ data: entry, observedAt: performance.now() }),
    enabled: !TERMINAL_STATES.has(entry.state),
    queryFn: async ({ signal }) => {
      const observedAt = performance.now();
      const data = unwrap(
        await api.client.GET('/api/v1/waitlist/{id}', {
          params: { path: { id: entry.id } },
          signal,
        }),
      );
      return { data, observedAt };
    },
    refetchInterval: (q) => {
      const state = q.state.data?.data.state;
      if (!state || TERMINAL_STATES.has(state)) return false;
      return liveQueryPollInterval(live);
    },
  });

  useEffect(() => {
    const existing = cache.getQueryData<EntrySnapshot>(['waitlist-entry', entry.id]);
    if (
      !existing ||
      existing.data.state !== entry.state ||
      existing.data.serverNow !== entry.serverNow
    ) {
      cache.setQueryData<EntrySnapshot>(['waitlist-entry', entry.id], {
        data: entry,
        observedAt: performance.now(),
      });
    }
  }, [cache, entry]);

  const cancel = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.client.POST('/api/v1/waitlist/{id}/cancel', {
          params: { path: { id: entry.id } },
          body: {},
        }),
      ),
    onSuccess: refresh,
  });

  const d = query.data.data;
  const isOffered = d.state === 'OFFERED';
  const [tick, setTick] = useState(() => performance.now());

  useEffect(() => {
    if (!isOffered) return;
    setTick(performance.now());
    const timer = setInterval(() => setTick(performance.now()), OFFER_COUNTDOWN_TICK_MS);
    return () => clearInterval(timer);
  }, [isOffered]);

  const remaining =
    isOffered && d.expiresAt
      ? Math.max(
          0,
          Date.parse(d.expiresAt) -
            Date.parse(d.serverNow) -
            Math.max(0, tick - query.data.observedAt),
        )
      : 0;

  return (
    <article
      className="waitlist-entry"
      aria-label="Подписка на билет"
      data-live={live ? 'true' : 'false'}
      data-state={d.state}
    >
      <div className="waitlist-entry-main">
        <div className="waitlist-entry-header">
          <h3>{d.title}</h3>
          <p className="order-state waitlist-entry-status" data-state={d.state} role="status">
            {labels[d.state]}
          </p>
        </div>
        <div className="waitlist-entry-meta">
          {d.position !== null && <p>Позиция в категории: {d.position}</p>}
          {isOffered && (
            <p className="waitlist-offer-timer">На оплату: {Math.ceil(remaining / 1000)} сек.</p>
          )}
        </div>
      </div>
      <div className="waitlist-entry-actions">
        {d.orderId && (
          <Link className="back-link" href={`/orders/${d.orderId}`}>
            {d.state === 'PURCHASED'
              ? 'Открыть заказ'
              : remaining > 0
                ? 'Оплатить предложение'
                : 'Проверить предложение'}
          </Link>
        )}
        {ACTIVE_STATES.has(d.state) && d.state !== 'CANCELLING' && (
          <Button variant="secondary" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {cancel.isPending ? 'Отменяем…' : 'Отменить подписку'}
          </Button>
        )}
      </div>
      {(query.error || cancel.error) && (
        <Alert>{query.error?.message ?? cancel.error?.message}</Alert>
      )}
    </article>
  );
}

export function BuyerWaitlist() {
  const { api, session } = useBuyer();
  const query = useQuery({
    queryKey: ['waitlist'],
    enabled: !!session.data?.user?.emailVerified,
    queryFn: async ({ signal }) => unwrap(await api.client.GET('/api/v1/waitlist', { signal })),
    refetchInterval: (q) => {
      const list = q.state.data?.entries;
      if (!list?.length) return false;
      return list.some((entry) => !TERMINAL_STATES.has(entry.state))
        ? WAITLIST_ENTRIES_POLL_INTERVAL_MS
        : false;
    },
  });

  if (!session.data?.user?.emailVerified) return null;

  return (
    <section className="buyer-waitlist-panel" aria-label="Мой лист ожидания">
      <h2>Лист ожидания</h2>
      {query.error && <Alert>{query.error.message}</Alert>}
      {query.data?.entries.length === 0 && (
        <p className="muted">Вы пока не подписаны на свободные билеты.</p>
      )}
      {Boolean(query.data?.entries.length) && (
        <ul className="waitlist-entries">
          {query.data?.entries.map((entry) => (
            <li key={entry.id} className="waitlist-entry-item">
              <Entry entry={entry} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function EventWaitlist({ saleId }: { saleId: string }) {
  const { api, session } = useBuyer();
  const cache = useQueryClient();
  const [category, setCategory] = useState('');

  const info = useQuery({
    queryKey: ['waitlist-info', saleId],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.client.GET('/api/v1/events/{id}/waitlist', {
          params: { path: { id: saleId } },
          signal,
        }),
      ),
    refetchInterval: (q) =>
      q.state.data?.state === 'CLOSED' || q.state.data?.enabled === false
        ? false
        : WAITLIST_AVAILABILITY_POLL_INTERVAL_MS,
  });

  const entries = useQuery({
    queryKey: ['waitlist'],
    enabled: !!session.data?.user?.emailVerified,
    queryFn: async ({ signal }) => unwrap(await api.client.GET('/api/v1/waitlist', { signal })),
    refetchInterval: (q) => {
      const list = q.state.data?.entries;
      if (!list?.length) return false;
      return list.some((entry) => !TERMINAL_STATES.has(entry.state))
        ? WAITLIST_ENTRIES_POLL_INTERVAL_MS
        : false;
    },
  });

  const categories = info.data?.categories ?? [];
  const selectedCategory =
    categories.find((item) => item.id === category)?.id ?? categories[0]?.id ?? '';

  const join = useMutation({
    mutationFn: async () => {
      if (!selectedCategory) throw new Error('Выберите категорию билета.');
      return unwrap(
        await api.client.POST('/api/v1/waitlist', {
          body: { saleId, categoryId: selectedCategory },
        }),
      );
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ['waitlist'] });
    },
  });

  const current = entries.data?.entries.find(
    (entry) => entry.saleId === saleId && ACTIVE_STATES.has(entry.state),
  );
  if (current)
    return (
      <section className="waitlist-box" aria-label="Лист ожидания">
        <h2>Лист ожидания</h2>
        <Entry entry={current} />
      </section>
    );

  if (info.isPending) return null;
  if (info.error) return <p className="muted">Лист ожидания временно недоступен.</p>;
  if (!info.data.enabled) return null;

  if (info.data.state === 'CLOSED') {
    return (
      <section className="waitlist-box waitlist-box--closed" aria-label="Лист ожидания">
        <h2>Лист ожидания</h2>
        <p className="muted">Приём заявок на это мероприятие закрыт.</p>
      </section>
    );
  }

  return (
    <section className="waitlist-box" aria-label="Лист ожидания">
      <h2>Нет подходящих мест?</h2>
      <p>
        Подпишитесь на один билет выбранной категории. Когда место освободится, мы зарезервируем его
        на время и отправим письмо.
      </p>
      {!session.data?.user ? (
        <SignIn returnTo={`/events/${saleId}`} label="Войти для листа ожидания" />
      ) : !session.data.user.emailVerified ? (
        <p className="muted">Подтвердите email для подписки.</p>
      ) : categories.length === 0 ? (
        <p className="muted">Нет категорий, доступных для подписки.</p>
      ) : (
        <div className="waitlist-join-controls">
          <Select
            label="Категория билета"
            value={selectedCategory}
            onChange={(event) => setCategory(event.target.value)}
          >
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
          <Button
            disabled={!selectedCategory || join.isPending || entries.isPending || !!entries.error}
            onClick={() => join.mutate()}
          >
            {join.isPending ? 'Подписываем…' : 'Ждать билет'}
          </Button>
        </div>
      )}
      {(join.error || entries.error) && (
        <Alert>{join.error?.message ?? entries.error?.message}</Alert>
      )}
    </section>
  );
}
