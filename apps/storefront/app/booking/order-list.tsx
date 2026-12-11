'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { unwrap } from '@eventflow/api-client';
import { Alert, Button, Loading } from '@eventflow/ui';
import { ArrowUpRight } from 'lucide-react';
import { orderLabels, QueryProvider, SignIn, useBuyer } from './client';
import { formatPrice } from '../format';
import { BuyerWaitlist } from './waitlist';

const HELD_ORDERS_POLL_INTERVAL_MS = 5_000;

function List() {
  const { api, session } = useBuyer();
  const [page, setPage] = useState(1);
  const orders = useQuery({
    queryKey: ['orders', page, session.data?.user?.sub],
    enabled: Boolean(session.data?.user),
    queryFn: async ({ signal }) =>
      unwrap(await api.client.GET('/api/v1/orders', { params: { query: { page } }, signal })),
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => item.state === 'HELD')
        ? HELD_ORDERS_POLL_INTERVAL_MS
        : false,
  });

  if (session.isPending)
    return (
      <div className="order-loading" aria-busy="true">
        <Loading />
        <span className="sr-only">Проверяем аккаунт…</span>
      </div>
    );
  if (session.isError)
    return (
      <Alert>
        Не удалось проверить аккаунт.{' '}
        <Button onClick={() => void session.refetch()}>Повторить</Button>
      </Alert>
    );
  if (!session.data.user) return <SignIn returnTo="/orders" label="Войти, чтобы увидеть заказы" />;
  if (orders.isPending)
    return (
      <div className="order-loading" aria-busy="true">
        <Loading />
        <span className="sr-only">Загружаем заказы…</span>
      </div>
    );
  if (orders.isError)
    return (
      <Alert>
        Не удалось загрузить заказы.{' '}
        <Button onClick={() => void orders.refetch()}>Повторить</Button>
      </Alert>
    );

  return (
    <>
      {!orders.data.items.length && (
        <p className="empty">
          У вас пока нет заказов. <Link href="/">Найти мероприятие</Link>
        </p>
      )}
      <div className="order-list">
        {orders.data.items.map((order) => (
          <Link className="order-summary" href={`/orders/${order.id}`} key={order.id}>
            <span className="order-summary-main">
              <strong>{order.title}</strong>
              <span className="order-state" data-state={order.state}>
                {orderLabels[order.state]}
              </span>
            </span>
            <span className="order-summary-total">
              <strong>{formatPrice(order.totalMinor)}</strong>
              <small>Мест: {order.items.length}</small>
            </span>
            <span aria-hidden="true" className="order-summary-arrow">
              <ArrowUpRight size={17} strokeWidth={2.2} />
            </span>
          </Link>
        ))}
      </div>
      {(page > 1 || orders.data.total > orders.data.pageSize) && (
        <nav className="pagination" aria-label="Страницы заказов">
          <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Назад
          </Button>
          <span>Страница {page}</span>
          <Button
            variant="secondary"
            disabled={page * orders.data.pageSize >= orders.data.total}
            onClick={() => setPage(page + 1)}
          >
            Далее
          </Button>
        </nav>
      )}
    </>
  );
}

export function OrderList() {
  return (
    <QueryProvider>
      <List />
      <BuyerWaitlist />
    </QueryProvider>
  );
}
