'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Ticket, X } from 'lucide-react';
import {
  ApiRequestError,
  liveQueryPollInterval,
  unwrap,
  type Schemas,
} from '@eventflow/api-client';
import { Alert, Button } from '@eventflow/ui';
import { RollingNumber } from '@eventflow/ui/motion';
import { formatPrice } from '../format';
import { formatSeatCount, SignIn, useBuyer } from './client';
import { SaleSeats } from './sale-seats';

const SPRING_TACTILE = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.55 };

type Pending = { key: string; seatIds: string[] };

function restore(key: string): Pending | null {
  try {
    const data: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (
      data &&
      typeof data === 'object' &&
      'key' in data &&
      'seatIds' in data &&
      typeof data.key === 'string' &&
      /^[a-f0-9-]{36}$/.test(data.key) &&
      Array.isArray(data.seatIds) &&
      data.seatIds.length >= 1 &&
      data.seatIds.length <= 6 &&
      data.seatIds.every((id: unknown) => typeof id === 'string')
    )
      return { key: data.key, seatIds: data.seatIds };
  } catch {
    /* Corrupt browser storage does not define server state. */
  }
  return null;
}

export function SeatPicker({ sale, live }: { sale: Schemas['PublicSale']; live: boolean }) {
  const { api, session } = useBuyer();
  if (session.isPending) return <p role="status">Проверяем аккаунт…</p>;
  if (session.isError)
    return (
      <Alert>
        Не удалось проверить аккаунт.{' '}
        <Button onClick={() => void session.refetch()}>Повторить</Button>
      </Alert>
    );
  if (!session.data.user)
    return (
      <>
        <SignIn returnTo={`/events/${sale.id}`} />
        {(sale.seatMap || sale.seats.length > 0) && (
          <div className="seat-stage">
            <SaleSeats sale={sale} selectedIds={[]} disabled onSelect={() => {}} />
          </div>
        )}
      </>
    );
  if (!session.data.user.emailVerified)
    return <Alert>Подтвердите email, чтобы бронировать места.</Alert>;
  return (
    <Selection
      key={session.data.user.sub}
      sale={sale}
      live={live}
      api={api}
      buyer={session.data.user.sub}
    />
  );
}

function Selection({
  sale,
  api,
  buyer,
  live,
}: {
  sale: Schemas['PublicSale'];
  api: ReturnType<typeof useBuyer>['api'];
  buyer: string;
  live: boolean;
}) {
  const cache = useQueryClient();
  const reduced = useReducedMotion();
  const storageKey = `eventflow:reservation:${buyer}:${sale.id}`;
  const ticket = useRef<HTMLElement>(null);
  const [pending, setPending] = useState(() => restore(storageKey));
  const [selected, setSelected] = useState<string[]>(() => pending?.seatIds ?? []);

  const orders = useQuery({
    queryKey: ['orders', sale.id, buyer],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.client.GET('/api/v1/orders', { params: { query: { saleId: sale.id } }, signal }),
      ),
    refetchInterval: (query) => liveQueryPollInterval(live && !query.state.error),
  });

  const active = orders.data?.items.find((order) => order.state === 'HELD');

  const availableIds = useMemo(
    () =>
      new Set(sale.seats.filter((seat) => seat.state === 'AVAILABLE').map((seat) => seat.seatId)),
    [sale.seats],
  );

  useEffect(() => {
    setSelected((prev) => {
      const next = prev.filter((id) => availableIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [availableIds]);

  const chosen = useMemo(() => {
    const selectedSet = new Set(selected);
    return sale.seats.filter((seat) => selectedSet.has(seat.seatId) && seat.state === 'AVAILABLE');
  }, [sale.seats, selected]);

  const chosenIds = useMemo(() => chosen.map((seat) => seat.seatId), [chosen]);
  const total = useMemo(() => chosen.reduce((sum, seat) => sum + seat.priceMinor, 0), [chosen]);

  const reserve = useMutation({
    mutationFn: async () => {
      const request = pending ?? {
        key: crypto.randomUUID(),
        seatIds: chosenIds,
      };
      // Keep the key before sending; a timeout or refresh must not create a new request.
      sessionStorage.setItem(storageKey, JSON.stringify(request));
      setPending(request);
      return unwrap(
        await api.client.POST('/api/v1/orders', {
          params: { header: { 'Idempotency-Key': request.key } },
          body: { saleId: sale.id, seatIds: request.seatIds },
        }),
      );
    },
    onSuccess: (order) => {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* Storage cleanup is best-effort after order creation. */
      }
      location.assign(`/orders/${order.id}`);
    },
    onError: (error) => {
      if (
        error instanceof ApiRequestError &&
        !error.problem.retryable &&
        error.problem.code !== 'INTERNAL_ERROR'
      ) {
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          /* Ignore storage errors. */
        }
        setPending(null);
        setSelected([]);
      }
      void cache.invalidateQueries({ queryKey: ['sale', sale.id] });
      void orders.refetch();
    },
  });

  const resetPending = useCallback(() => {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* Ignore storage errors. */
    }
    setPending(null);
    reserve.reset();
  }, [storageKey, reserve]);

  const disabled =
    sale.state !== 'OPEN' ||
    Boolean(active) ||
    Boolean(pending) ||
    reserve.isPending ||
    !orders.isSuccess;

  const select = useCallback(
    (id: string) => {
      if (disabled || !availableIds.has(id)) return;
      setSelected((prev) => {
        const valid = prev.filter((value) => availableIds.has(value));
        if (valid.includes(id)) return valid.filter((value) => value !== id);
        if (valid.length >= 6) return valid;
        return [...valid, id];
      });
    },
    [disabled, availableIds],
  );

  const springTransition = reduced ? { duration: 0.01 } : SPRING_TACTILE;

  return (
    <section className="seat-selection" aria-label="Выбор мест">
      {active && (
        <Alert>
          У вас есть действующая бронь. <Link href={`/orders/${active.id}`}>Открыть заказ</Link>
        </Alert>
      )}
      {orders.isError && (
        <Alert>
          Не удалось восстановить заказы.{' '}
          <Button onClick={() => void orders.refetch()}>Повторить</Button>
        </Alert>
      )}
      <div className="seat-stage">
        <SaleSeats sale={sale} selectedIds={chosenIds} disabled={disabled} onSelect={select} />
      </div>
      <aside className="reservation-ticket" aria-label="Ваш билет" tabIndex={-1} ref={ticket}>
        <div className="reservation-ticket-head">
          <Ticket size={18} strokeWidth={2} aria-hidden="true" />
          <h3>Ваш билет</h3>
        </div>
        <AnimatePresence mode="popLayout" initial={false}>
          {chosen.length > 0 ? (
            <motion.ul
              key="picked-list"
              className="picked-seats"
              layout="position"
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              {...(reduced ? {} : { exit: { opacity: 0 } })}
              transition={springTransition}
            >
              <AnimatePresence initial={false}>
                {chosen.map((seat) => (
                  <motion.li
                    key={seat.seatId}
                    layout="position"
                    initial={reduced ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    {...(reduced ? {} : { exit: { opacity: 0, x: 10 } })}
                    transition={springTransition}
                  >
                    <span className="picked-seat-meta">
                      Ряд {seat.row}, место {seat.number}
                      <small>{seat.categoryName}</small>
                    </span>
                    <strong>{formatPrice(seat.priceMinor)}</strong>
                    <button
                      type="button"
                      className="picked-seat-remove"
                      aria-label={`Убрать место ${seat.number}, ряд ${seat.row}`}
                      disabled={disabled}
                      onClick={() => {
                        select(seat.seatId);
                        ticket.current?.focus({ preventScroll: true });
                      }}
                    >
                      <X size={15} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
          ) : (
            <motion.p
              key="reservation-empty"
              className="reservation-empty"
              layout="position"
              initial={reduced ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              {...(reduced ? {} : { exit: { opacity: 0, y: -4 } })}
              transition={reduced ? { duration: 0.01 } : { duration: 0.18 }}
            >
              Выберите до 6 мест на схеме или в списке.
            </motion.p>
          )}
        </AnimatePresence>
        <motion.p
          className="selection-summary"
          aria-live="polite"
          layout="position"
          transition={springTransition}
        >
          <span>
            Выбрано: <RollingNumber value={String(chosen.length)} /> · Итого
          </span>
          <strong>
            <RollingNumber value={formatPrice(total)} />
          </strong>
        </motion.p>
        <div className="reservation-perforation" aria-hidden="true" />
        <svg
          className="reservation-barcode"
          viewBox="0 0 220 22"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M0 0h4v22H0zm7 0h2v22H7zm12 0h5v22h-5zm8 0h1v22h-1zm11 0h3v22h-3zm6 0h2v22h-2zm14 0h6v22h-6zm9 0h2v22h-2zm13 0h3v22h-3zm6 0h1v22h-1zm10 0h5v22h-5zm8 0h2v22h-2zm13 0h4v22h-4zm7 0h2v22h-2zm12 0h6v22h-6zm9 0h2v22h-2zm14 0h3v22h-3zm6 0h2v22h-2zm11 0h5v22h-5zm8 0h1v22h-1zm11 0h4v22h-4zm7 0h3v22h-3z"
          />
        </svg>
        {pending && (
          <Alert>
            Сохранили запрос. Повторите его, чтобы узнать результат; новая бронь не создастся.
          </Alert>
        )}
        {reserve.error && (
          <Alert>
            {reserve.error instanceof ApiRequestError
              ? reserve.error.message
              : pending
                ? 'Не удалось получить ответ. Повторите сохранённый запрос.'
                : 'Не удалось сохранить запрос в браузере. Разрешите хранение данных для этого сайта.'}
          </Alert>
        )}
        <motion.div className="reservation-actions" layout="position" transition={springTransition}>
          <Button
            className="reservation-action"
            disabled={reserve.isPending || (!pending && (disabled || !chosen.length))}
            onClick={() => reserve.mutate()}
          >
            {reserve.isPending ? 'Бронируем…' : pending ? 'Повторить запрос' : 'Забронировать'}
          </Button>
          {pending && (
            <Button
              variant="secondary"
              className="reservation-reset"
              disabled={reserve.isPending}
              onClick={resetPending}
            >
              Сбросить и изменить выбор
            </Button>
          )}
        </motion.div>
        <p className="reservation-note">Бронь действует до 10 минут.</p>
      </aside>
      <AnimatePresence>
        {chosen.length > 0 && !active && (
          <motion.aside
            key="mobile-booking-dock"
            className="mobile-booking-dock"
            aria-label="Быстрое бронирование выбранных мест"
            initial={reduced ? false : { y: 96, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            {...(reduced ? {} : { exit: { y: 96, opacity: 0 } })}
            transition={springTransition}
          >
            <button
              type="button"
              className="mobile-dock-summary"
              onClick={() => {
                ticket.current?.scrollIntoView({
                  behavior: reduced ? 'auto' : 'smooth',
                  block: 'center',
                });
                ticket.current?.focus({ preventScroll: true });
              }}
            >
              <span className="mobile-dock-count">
                <RollingNumber value={formatSeatCount(chosen.length)} />
              </span>
              <strong className="mobile-dock-total">
                <RollingNumber value={formatPrice(total)} />
              </strong>
            </button>
            <Button
              className="mobile-dock-action"
              disabled={reserve.isPending || (!pending && (disabled || !chosen.length))}
              onClick={() => reserve.mutate()}
            >
              {reserve.isPending ? 'Бронируем…' : pending ? 'Повторить' : 'Забронировать'}
            </Button>
          </motion.aside>
        )}
      </AnimatePresence>
    </section>
  );
}
