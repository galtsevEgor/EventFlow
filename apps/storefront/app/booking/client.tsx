'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AUTH_SESSION_POLL_INTERVAL_MS, createApiClient } from '@eventflow/api-client';

const SESSION_STALE_TIME_MS = 5_000;

export const orderLabels = {
  HELD: 'Места забронированы',
  EXPIRED: 'Срок брони истёк',
  CANCELLED: 'Бронь отменена',
  CONFIRMED: 'Заказ подтверждён',
  REFUNDED: 'Оплата возвращена',
};

export function formatSeatCount(count: number): string {
  const mod100 = Math.abs(count) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 19) return `${count} мест`;
  if (mod10 === 1) return `${count} место`;
  if (mod10 >= 2 && mod10 <= 4) return `${count} места`;
  return `${count} мест`;
}

let browserQueryClient: QueryClient | undefined;

function createStorefrontQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

export function getStorefrontQueryClient() {
  if (typeof window === 'undefined') return createStorefrontQueryClient();
  if (!browserQueryClient) browserQueryClient = createStorefrontQueryClient();
  return browserQueryClient;
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const client = getStorefrontQueryClient();
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function BookingProvider({ children }: { children: ReactNode }) {
  return <QueryProvider>{children}</QueryProvider>;
}

export function useBuyer() {
  const [api] = useState(createApiClient);
  const session = useQuery({
    queryKey: ['buyer-session'],
    queryFn: async () => {
      const result = await api.getSession();
      api.setCsrfToken(result.user ? result.csrfToken : '');
      api.setActor(result.user?.sub ?? '');
      return result;
    },
    staleTime: SESSION_STALE_TIME_MS,
    refetchInterval: AUTH_SESSION_POLL_INTERVAL_MS,
  });

  useEffect(() => {
    if (!session.data) return;
    api.setCsrfToken(session.data.user ? session.data.csrfToken : '');
    api.setActor(session.data.user?.sub ?? '');
  }, [api, session.data]);

  return { api, session };
}

export function SignIn({
  returnTo,
  label = 'Войдите, чтобы забронировать места',
}: {
  returnTo: string;
  label?: string;
}) {
  const [target, setTarget] = useState(returnTo);

  useEffect(() => {
    const full = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    setTarget(full || returnTo);
  }, [returnTo]);

  return (
    <p className="booking-sign-in">
      <a className="site-action" href={`/api/v1/auth/login?returnTo=${encodeURIComponent(target)}`}>
        {label}
      </a>
    </p>
  );
}
