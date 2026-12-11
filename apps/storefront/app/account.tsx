'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { LayoutDashboard, LogIn, LogOut, Sparkles, Ticket } from 'lucide-react';
import { motion } from 'motion/react';
import { unwrap } from '@eventflow/api-client';
import { Alert, Button } from '@eventflow/ui';
import { useBuyer } from './booking/client';

function OrganizerLink() {
  return (
    <a className="account-nav-link account-organizer" href="/organizer/" aria-label="Организаторам">
      <LayoutDashboard size={15} strokeWidth={1.9} aria-hidden="true" />
      <span>Организаторам</span>
    </a>
  );
}

function LoadingStatus() {
  return (
    <span role="status" className="account-status">
      Загрузка…
    </span>
  );
}

export function AccountPlaceholder() {
  return (
    <nav className="account" aria-label="Аккаунт">
      <OrganizerLink />
      <div className="account-controls">
        <LoadingStatus />
      </div>
    </nav>
  );
}

export function Account() {
  const pathname = usePathname() ?? '/';
  const search = useSearchParams()?.toString();
  const returnTo = search ? pathname + '?' + search : pathname;
  const { api, session } = useBuyer();
  const logout = useMutation({
    mutationFn: async () => {
      const current = session.data;
      api.setCsrfToken(current?.user ? current.csrfToken : '');
      const data = unwrap(await api.client.POST('/api/v1/auth/logout'));
      const url = new URL(data.logoutUrl, location.origin);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('Unsupported logout URL protocol');
      }
      api.setCsrfToken('');
      location.assign(url.href);
    },
  });

  return (
    <nav className="account" aria-label="Аккаунт">
      <OrganizerLink />
      <div className="account-controls">
        {session.isPending ? (
          <LoadingStatus />
        ) : session.data?.user ? (
          <>
            {[
              { href: '/orders', label: 'Мои заказы', Icon: Ticket },
              { href: '/recommendations', label: 'Для вас', Icon: Sparkles },
            ].map(({ href, label, Icon }) => {
              const active = pathname === href || pathname.startsWith(href + '/');
              return (
                <Link
                  key={href}
                  className="account-nav-link account-route"
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  aria-label={label}
                >
                  {active && (
                    <motion.span
                      layoutId="active-route"
                      className="header-route-pill"
                      aria-hidden="true"
                    />
                  )}
                  <Icon size={15} strokeWidth={1.9} aria-hidden="true" />
                  <span className="account-label">{label}</span>
                </Link>
              );
            })}
            <Button
              variant="secondary"
              title={session.data.user.email}
              aria-label="Выйти"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              <LogOut size={14} strokeWidth={2} aria-hidden="true" />
              <span className="account-label">Выйти</span>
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
        <div className="account-error">
          <Alert>Не удалось проверить аккаунт. Попробуйте обновить страницу.</Alert>
        </div>
      )}
    </nav>
  );
}
