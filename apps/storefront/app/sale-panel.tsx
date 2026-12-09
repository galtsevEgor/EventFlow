'use client';
import { useCallback, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createApiClient, unwrap } from '@eventflow/api-client';
import { Alert, Button } from '@eventflow/ui';
import { SeatPicker } from './booking/seat-picker';
import { EventWaitlist } from './booking/waitlist';
import { useLiveUpdates } from './booking/use-live-updates';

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
      if (query.state.error) return 5000;
      const snapshot = query.state.data;
      const normal = live && !query.state.error ? 30000 : 5000;
      if (!snapshot) return normal;
      const boundary =
        snapshot.data.state === 'SCHEDULED'
          ? snapshot.data.salesStartsAt
          : snapshot.data.state === 'CLOSED'
            ? null
            : snapshot.data.salesEndsAt;
      return boundary
        ? Math.max(
            100,
            Math.min(
              normal,
              Date.parse(boundary) -
                Date.parse(snapshot.data.serverNow) -
                (performance.now() - snapshot.observedAt) +
                50,
            ),
          )
        : normal;
    },
  });
  if (sale.isPending) return <p role="status">Уточняем состояние продаж…</p>;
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
    category.count++;
    categories.set(seat.categoryId, category);
  }
  return (
    <div className="sale-layout">
      <div className="sale-summary">
        <p className={`sale-status sale-${data.state.toLowerCase()}`} role="status">
          {labels[data.state]}
        </p>
        {data.state === 'SCHEDULED' && (
          <p>
            Начало:{' '}
            {new Intl.DateTimeFormat('ru', {
              dateStyle: 'long',
              timeStyle: 'short',
              timeZone,
            }).format(new Date(data.salesStartsAt))}
          </p>
        )}
        <ul className="price-list">
          {[...categories.entries()].map(([key, category]) => (
            <li key={key}>
              <span>
                {category.name}
                <small>{category.count} мест</small>
              </span>
              <strong>
                {new Intl.NumberFormat('ru', { style: 'currency', currency: 'EUR' }).format(
                  category.price / 100,
                )}
              </strong>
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
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <SaleDetails {...props} />
    </QueryClientProvider>
  );
}
