'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Clock, CreditCard, Ticket, X } from 'lucide-react';
import {
  LIVE_QUERY_RECHECK_INTERVAL_MS,
  ApiRequestError,
  unwrap,
  type Schemas,
} from '@eventflow/api-client';
import { Alert, Button, Loading } from '@eventflow/ui';
import { orderLabels, SignIn, useBuyer, QueryProvider } from './client';
import { formatPrice } from '../format';
import { PaymentPanel } from './payment-panel';
import { TicketsPanel } from './tickets-panel';
import { RefundPanel } from './refund-panel';
import { useLiveUpdates } from './use-live-updates';

const HOLD_COUNTDOWN_TICK_MS = 1_000;
const HELD_ORDER_POLL_INTERVAL_MS = 3_000;
const CONFIRMED_ORDER_POLL_INTERVAL_MS = 5_000;
const REFUND_REVIEW_POLL_INTERVAL_MS = 15_000;
const LOW_TIME_THRESHOLD_SECONDS = 60;

const SPRING_TACTILE = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.55 };
const SPRING_STAGE = { type: 'spring' as const, stiffness: 240, damping: 28, mass: 0.9 };

type StepStatus = 'done' | 'active' | 'upcoming' | 'closed';

function CheckoutStepper({
  orderId,
  state,
}: {
  orderId: string;
  state: Schemas['Order']['state'];
}) {
  const reduced = useReducedMotion();
  const closedEarly = state === 'EXPIRED' || state === 'CANCELLED';
  const refunded = state === 'REFUNDED';

  const steps: { id: string; label: string; status: StepStatus; icon: typeof Ticket }[] = [
    {
      id: 'hold',
      label: 'Бронь',
      status: closedEarly ? 'closed' : 'done',
      icon: Clock,
    },
    {
      id: 'payment',
      label: refunded ? 'Возврат' : 'Оплата',
      status:
        state === 'HELD'
          ? 'active'
          : state === 'CONFIRMED'
            ? 'done'
            : refunded
              ? 'closed'
              : 'upcoming',
      icon: CreditCard,
    },
    {
      id: 'tickets',
      label: 'Билеты',
      status: state === 'CONFIRMED' ? 'active' : 'upcoming',
      icon: Ticket,
    },
  ];

  const activeIndex = steps.findIndex(
    (step) => step.status === 'active' || step.status === 'closed',
  );
  const progress = state === 'CONFIRMED' ? 1 : state === 'HELD' ? 0.56 : refunded ? 0.56 : 0.18;

  return (
    <div className="checkout-stepper-wrap">
      <ol className="checkout-stepper" aria-label="Этапы оформления заказа">
        {steps.map((step, index) => {
          const Icon = step.icon;
          const isCurrent = index === activeIndex;
          return (
            <li
              key={step.id}
              className="checkout-stepper-item"
              data-status={step.status}
              aria-current={isCurrent ? 'step' : undefined}
            >
              {isCurrent && (
                <motion.span
                  layoutId={`checkout-stepper-pill-${orderId}`}
                  className="checkout-stepper-pill"
                  transition={reduced ? { duration: 0.01 } : SPRING_TACTILE}
                />
              )}
              <span className="checkout-stepper-badge" aria-hidden="true">
                {step.status === 'done' ? (
                  <Check size={13} strokeWidth={2.5} />
                ) : step.status === 'closed' ? (
                  <X size={13} strokeWidth={2.5} />
                ) : (
                  <Icon size={13} strokeWidth={2} />
                )}
              </span>
              <span className="checkout-stepper-label">{step.label}</span>
            </li>
          );
        })}
      </ol>
      <div className="checkout-stepper-progress" aria-hidden="true">
        <motion.div
          className="checkout-stepper-progress-fill"
          data-closed={closedEarly || refunded ? 'true' : undefined}
          initial={false}
          animate={{ scaleX: progress }}
          transition={reduced ? { duration: 0.01 } : SPRING_STAGE}
        />
      </div>
    </div>
  );
}

function Countdown({
  createdAt,
  expiresAt,
  serverNow,
  startedAt,
}: {
  createdAt: string;
  expiresAt: string;
  serverNow: string;
  startedAt: number;
}) {
  const [tick, setTick] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => setTick(performance.now()), HOLD_COUNTDOWN_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // Subtract the full request duration conservatively; device wall-clock changes have no effect.
  const remainingMs = Math.max(
    0,
    Date.parse(expiresAt) - Date.parse(serverNow) - Math.max(0, tick - startedAt),
  );
  const totalMs = Math.max(1_000, Date.parse(expiresAt) - Date.parse(createdAt));
  const progress = Math.max(0, Math.min(1, remainingMs / totalMs));
  const seconds = Math.floor(remainingMs / 1000);
  const lowTime = seconds > 0 && seconds < LOW_TIME_THRESHOLD_SECONDS;

  return (
    <div className="order-hold" data-low-time={lowTime ? 'true' : undefined}>
      <div className="order-hold-row">
        <p className="countdown" role="timer" aria-label="Осталось до истечения брони">
          {seconds
            ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
            : 'Время истекло. Уточняем статус…'}
        </p>
        <p className="order-hold-copy">Места удерживаются до истечения срока брони.</p>
      </div>
      <div className="hold-progress-track" aria-hidden="true">
        <div
          className="hold-progress-fill"
          style={{ transform: `scaleX(${progress.toFixed(4)})` }}
        />
      </div>
    </div>
  );
}

function Details({ id }: { id: string }) {
  const { api, session } = useBuyer();
  const cache = useQueryClient();
  const buyer = session.data?.user?.sub;
  const cached = cache.getQueryData<{ data: { state: string } }>(['order', id, buyer]);
  const refresh = useCallback(async () => {
    await Promise.all(
      ['order', 'payment', 'tickets'].map((key) =>
        cache.cancelQueries({ queryKey: [key, id, buyer] }),
      ),
    );
    await Promise.all(
      ['order', 'payment', 'tickets'].map((key) =>
        cache.invalidateQueries({ queryKey: [key, id, buyer] }),
      ),
    );
  }, [cache, id, buyer]);
  // Cancelled and expired orders can still receive late-payment compensation updates.
  const live = useLiveUpdates(
    buyer && cached?.data.state !== 'REFUNDED' ? `/api/v1/orders/${id}/updates` : null,
    refresh,
  );
  useEffect(() => {
    // Redirect parameters are not proof of payment; remove client secrets from browser history.
    const url = new URL(location.href);
    for (const key of ['payment_intent', 'payment_intent_client_secret', 'redirect_status'])
      url.searchParams.delete(key);
    if (url.href !== location.href)
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }, []);
  const order = useQuery({
    queryKey: ['order', id, session.data?.user?.sub],
    enabled: Boolean(session.data?.user),
    queryFn: async ({ signal }) => {
      const startedAt = performance.now();
      const data = unwrap(
        await api.client.GET('/api/v1/orders/{id}', { params: { path: { id } }, signal }),
      );
      return { data, startedAt };
    },
    refetchInterval: (query) => {
      const data = query.state.data?.data;
      if (live && data && !query.state.error) return LIVE_QUERY_RECHECK_INTERVAL_MS;
      if (data?.state === 'HELD') return HELD_ORDER_POLL_INTERVAL_MS;
      if (data?.state === 'CONFIRMED')
        return data.refund?.state === 'REQUIRES_REVIEW'
          ? REFUND_REVIEW_POLL_INTERVAL_MS
          : CONFIRMED_ORDER_POLL_INTERVAL_MS;
      return false;
    },
  });
  const cancel = useMutation({
    mutationFn: async () =>
      unwrap(await api.client.POST('/api/v1/orders/{id}/cancel', { params: { path: { id } } })),
    onSuccess: async () => {
      await order.refetch();
    },
  });

  if (session.isPending)
    return (
      <div className="order-card order-loading" aria-busy="true">
        <Loading />
        <span className="sr-only">Проверяем аккаунт…</span>
      </div>
    );
  if (session.isError)
    return (
      <section className="order-card order-error-card" aria-label="Ошибка аккаунта">
        <Alert>
          Не удалось проверить аккаунт.{' '}
          <Button onClick={() => void session.refetch()}>Повторить</Button>
        </Alert>
        <p className="order-links">
          <Link className="back-link" href="/orders">
            К заказам
          </Link>
          <Link className="back-link" href="/">
            К афише
          </Link>
        </p>
      </section>
    );
  if (!session.data.user)
    return <SignIn returnTo={`/orders/${id}`} label="Войти, чтобы открыть заказ" />;
  if (order.isPending)
    return (
      <div className="order-card order-loading" aria-busy="true">
        <Loading />
        <span className="sr-only">Восстанавливаем заказ…</span>
      </div>
    );
  if (order.isError)
    return (
      <section className="order-card order-error-card" aria-label="Ошибка загрузки заказа">
        <Alert>
          {order.error instanceof ApiRequestError
            ? order.error.message
            : 'Не удалось загрузить заказ.'}{' '}
          <Button onClick={() => void order.refetch()}>Повторить</Button>
        </Alert>
        <p className="order-links">
          <Link className="back-link" href="/orders">
            К заказам
          </Link>
          <Link className="back-link" href="/">
            К афише
          </Link>
        </p>
      </section>
    );

  const data = order.data.data;
  return (
    <article className="order-card order-details" data-live={live ? 'true' : 'false'}>
      <CheckoutStepper orderId={data.id} state={data.state} />
      <header className="order-heading">
        <h1>{data.title}</h1>
        <p className="order-state order-status" data-state={data.state} role="status">
          {orderLabels[data.state]}
        </p>
      </header>
      {data.state === 'HELD' && (
        <Countdown
          createdAt={data.createdAt}
          expiresAt={data.expiresAt}
          serverNow={data.serverNow}
          startedAt={order.data.startedAt}
        />
      )}
      <ul className="price-list">
        {data.items.map((item) => (
          <li key={item.seatId}>
            <span>
              Ряд {item.row}, место {item.number}
              <small>{item.categoryName}</small>
            </span>
            <strong>{formatPrice(item.priceMinor)}</strong>
          </li>
        ))}
      </ul>
      <p className="order-total">Итого: {formatPrice(data.totalMinor)}</p>
      {data.refund && (
        <RefundPanel
          refund={data.refund}
          totalMinor={data.totalMinor}
          refresh={() => void order.refetch()}
          busy={order.isFetching}
        />
      )}
      {(!data.refund || data.refund.state === 'REJECTED') && (
        <PaymentPanel
          key={`payment:${session.data.user.sub}`}
          id={id}
          buyer={session.data.user.sub}
          orderState={data.state}
          live={live}
          api={api}
        />
      )}
      {data.state === 'CONFIRMED' && (!data.refund || data.refund.state === 'REJECTED') && (
        <TicketsPanel
          key={`tickets:${session.data.user.sub}`}
          order={data}
          buyer={session.data.user.sub}
          api={api}
          live={live}
        />
      )}
      {data.state === 'HELD' && (
        <div className="order-cancel-wrap">
          <Button variant="secondary" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {cancel.isPending ? 'Отменяем…' : 'Отменить бронь'}
          </Button>
        </div>
      )}
      {cancel.error && (
        <Alert>Не удалось получить результат отмены. Повторите отмену или обновите статус.</Alert>
      )}
      <p className="order-links">
        <Link className="back-link" href={`/events/${data.saleId}`}>
          Вернуться к мероприятию
        </Link>
        <Link className="back-link" href="/orders">
          Все заказы
        </Link>
      </p>
      <small className="muted">Номер заказа: {data.id}</small>
    </article>
  );
}

export function OrderDetails({ id }: { id: string }) {
  return (
    <QueryProvider>
      <Details id={id} />
    </QueryProvider>
  );
}
