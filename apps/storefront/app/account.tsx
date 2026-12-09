'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { LayoutDashboard, LogIn, LogOut, Sparkles, Ticket } from 'lucide-react';
import { AUTH_SESSION_POLL_INTERVAL_MS, createApiClient, unwrap } from '@eventflow/api-client';
import { Alert, Button } from '@eventflow/ui';

function AccountControls({ returnTo }: { returnTo: string }) {
  const [api] = useState(createApiClient);
  const session = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      const data = await api.getSession();
      api.setCsrfToken(data.user ? data.csrfToken : '');
      return data;
    },
    refetchInterval: AUTH_SESSION_POLL_INTERVAL_MS,
  });
  const logout = useMutation({
    mutationFn: async () => {
      const data = unwrap(await api.client.POST('/api/v1/auth/logout'));
      api.setCsrfToken('');
      location.assign(data.logoutUrl);
    },
  });
  return (
    <nav className="account" aria-label="Аккаунт">
      <a className="account-nav-link" href="/organizer/">
        <LayoutDashboard size={15} strokeWidth={1.9} aria-hidden="true" />
        Организаторам
      </a>
      <div className="account-controls">
        {session.isPending ? (
          <span role="status" className="account-status">
            Загрузка…
          </span>
        ) : session.data?.user ? (
          <>
            <span className="account-email" title={session.data.user.email}>
              {session.data.user.email}
            </span>
            <a className="account-nav-link" href="/orders">
              <Ticket size={15} strokeWidth={1.9} aria-hidden="true" />
              Мои заказы
            </a>
            <a className="account-nav-link" href="/recommendations">
              <Sparkles size={15} strokeWidth={1.9} aria-hidden="true" />
              Для вас
            </a>
            <Button variant="secondary" disabled={logout.isPending} onClick={() => logout.mutate()}>
              <LogOut size={14} strokeWidth={2} aria-hidden="true" />
              Выйти
            </Button>
          </>
        ) : (
          <a
            className="account-login"
            href={`/api/v1/auth/login?returnTo=${encodeURIComponent(returnTo)}`}
          >
            <LogIn size={15} strokeWidth={2} aria-hidden="true" />
            Войти
          </a>
        )}
      </div>
      {(session.error || logout.error) && (
        <Alert>Не удалось проверить аккаунт. Попробуйте обновить страницу.</Alert>
      )}
    </nav>
  );
}

export function Account() {
  const returnTo = usePathname() ?? '/';
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <AccountControls returnTo={returnTo} />
    </QueryClientProvider>
  );
}
