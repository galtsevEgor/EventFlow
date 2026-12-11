'use client';
import { useCallback, useState } from 'react';
import { QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createApiClient, liveQueryPollInterval, unwrap } from '@eventflow/api-client';
import { Alert, Button, Loading } from '@eventflow/ui';
import './account-page.css';
import { formatSeatCount, getStorefrontQueryClient } from './booking/client';
import { SeatPicker } from './booking/seat-picker';
import { EventWaitlist } from './booking/waitlist';
import { useLiveUpdates } from './booking/use-live-updates';
import { formatEventDateTime, formatPrice } from './format';

export { formatSeatCount };

const MIN_SALE_BOUNDARY_POLL_INTERVAL_MS = 1_000;
const SALE_BOUNDARY_CLOCK_MARGIN_MS = 50;

const labels = {
  SCHEDULED: 'Продажи ещё не начались',
  OPEN: 'Продажи открыты',
  PAUSED: 'Продажи приостановлены',
  CLOSED: 'Продажи завершены',
};

function SaleDetails({ id, timeZone }: { id: string; timeZone: string }) {
  const [api] = useState(createApiClient);
  const cache = useQueryClient();
  const refresh = useCallback(async () => {
    await Promise.all([
      cache.cancelQueries({ queryKey: ['sale', id] }),
      cache.cancelQueries({ queryKey: ['orders'] }),
    ]);
    await Promise.all([
      cache.invalidateQueries({ queryKey: ['sale', id] }),
      cache.invalidateQueries({ queryKey: ['orders'] }),
    ]);
  }, [cache, id]);
  const live = useLiveUpdates(`/api/v1/sales/${id}/updates`, refresh);
  const sale = useQuery({
    queryKey: ['sale', id],
    queryFn: async ({ signal }) => {
      const observedAt = performance.now();
      const data = unwrap(
        await api.client.GET('/api/v1/sales/{id}', { params: { path: { id } }, signal }),
      );
      return { data, observedAt };
    },
    refetchInterval: (query) => {
      if (query.state.error) return liveQueryPollInterval(false);
      const snapshot = query.state.data;
      const normal = liveQueryPollInterval(live);
      if (!snapshot) return normal;
      const boundary =
        snapshot.data.state === 'SCHEDULED'
          ? snapshot.data.salesStartsAt
          : snapshot.data.state === 'CLOSED'
            ? null
            : snapshot.data.salesEndsAt;
      return boundary
        ? Math.max(
            MIN_SALE_BOUNDARY_POLL_INTERVAL_MS,
            Math.min(
              normal,
              Date.parse(boundary) -
                Date.parse(snapshot.data.serverNow) -
                (performance.now() - snapshot.observedAt) +
                SALE_BOUNDARY_CLOCK_MARGIN_MS,
            ),
          )
        : normal;
    },
  });

  if (sale.isPending) {
    return (
      <div
        className="sale-loading"
        aria-busy="true"
        style={{ minHeight: 'clamp(320px, 44vw, 480px)' }}
      >
        <Loading />
        <span className="sr-only">Уточняем состояние продаж…</span>
      </div>
    );
  }

  if (sale.isError)
    return (
      <Alert>
        <p>Не удалось получить актуальное состояние продаж.</p>
        <Button variant="secondary" onClick={() => void sale.refetch()}>
          Повторить
        </Button>
      </Alert>
    );

  const data = sale.data.data;
  const categories = new Map<string, { name: string; price: number; count: number }>();
  for (const seat of data.seats) {
    const category = categories.get(seat.categoryId) ?? {
      name: seat.categoryName,
      price: seat.priceMinor,
      count: 0,
    };
    if (seat.state === 'AVAILABLE') category.count++;
    categories.set(seat.categoryId, category);
  }

  return (
    <div className="sale-layout">
      <div className="sale-summary">
        <p className={`sale-status sale-${data.state.toLowerCase()}`} role="status">
          {labels[data.state]}
        </p>
        {data.state === 'SCHEDULED' && (
          <p>Начало: {formatEventDateTime(data.salesStartsAt, timeZone)}</p>
        )}
        <ul className="price-list">
          {[...categories.entries()].map(([key, category]) => (
            <li key={key}>
              <span>
                {category.name}
                <small>{formatSeatCount(category.count)}</small>
              </span>
              <strong>{formatPrice(category.price)}</strong>
            </li>
          ))}
        </ul>
        <p className="muted" data-live={live ? 'true' : 'false'}>
          Обновляем свободные места автоматически.
        </p>
      </div>
      <div className="sale-controls">
        <SeatPicker sale={data} live={live} />
        <EventWaitlist saleId={id} />
      </div>
    </div>
  );
}

export function SalePanel(props: { id: string; timeZone: string }) {
  return (
    <QueryClientProvider client={getStorefrontQueryClient()}>
      <SaleDetails {...props} />
    </QueryClientProvider>
  );
}
