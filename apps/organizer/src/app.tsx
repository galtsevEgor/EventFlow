import { lazy, Suspense, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { ArrowUpRight, LogOut, ShieldAlert } from 'lucide-react';
import { Alert, Button, Loading } from '@eventflow/ui';
import { api, loadSession, queryClient, unwrap } from './api';
import { ErrorBoundary } from './error-boundary';
import { ErrorMessage } from './feedback';
import { Organizations } from './organizations';
import { isOperatorAuthError, useOperatorAccess } from './ops/access';
import { clearOperatorRequests } from './ops/pending';
import { clearDraftCopies } from './collaboration/cache';
import { AUTH_SESSION_POLL_INTERVAL_MS } from '@eventflow/api-client';
import { Brand } from './brand';

const OperatorPage = lazy(() => import('./ops/page'));
const PENDING_INVITE_KEY = 'eventflow:pending-invite';

function readPendingInvite(): string | null {
  try {
    return sessionStorage.getItem(PENDING_INVITE_KEY);
  } catch {
    return null;
  }
}

function savePendingInvite(token: string): void {
  try {
    sessionStorage.setItem(PENDING_INVITE_KEY, token);
  } catch {
    // Ignore storage restrictions.
  }
}

function clearPendingInvite(): void {
  try {
    sessionStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}

function readInviteToken(): string | null {
  if (location.hash.length > 1) {
    const fromHash = new URLSearchParams(location.hash.slice(1)).get('invite');
    if (fromHash) return fromHash;
  }
  const fromSearch = new URLSearchParams(location.search).get('invite');
  if (fromSearch) return fromSearch;
  return readPendingInvite();
}

function urlHasInviteParam(): boolean {
  if (new URLSearchParams(location.search).has('invite')) return true;
  if (location.hash.length > 1) {
    return new URLSearchParams(location.hash.slice(1)).has('invite');
  }
  return false;
}

function cleanInviteUrl(): string {
  const url = new URL(location.href);
  url.searchParams.delete('invite');
  if (url.hash.length > 1) {
    const hashParams = new URLSearchParams(url.hash.slice(1));
    if (hashParams.has('invite')) {
      hashParams.delete('invite');
      const rest = hashParams.toString();
      url.hash = rest ? `#${rest}` : '';
    }
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

function safeLogoutUrl(raw: string): string {
  try {
    const parsed = new URL(raw, location.origin);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Fall back to root if the server returned an unexpected URL.
  }
  return '/';
}

export function App() {
  const isOperatorPage = location.pathname.replace(/\/$/, '') === '/organizer/ops';
  const session = useQuery({
    queryKey: ['session'],
    queryFn: loadSession,
    refetchInterval: AUTH_SESSION_POLL_INTERVAL_MS,
  });
  const [invite, setInvite] = useState(readInviteToken);
  const [selected, setSelected] = useState(() => new URLSearchParams(location.search).get('org'));
  const [retainedOperator, setRetainedOperator] = useState<{
    actor: string;
    canRecover: boolean;
  } | null>(null);

  function select(id: string) {
    history.replaceState(null, '', `/organizer/?org=${encodeURIComponent(id)}`);
    setSelected(id);
  }

  const accept = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.client.POST('/api/v1/invitations/accept', { body: { token: invite ?? '' } }),
      ),
    onSuccess: async (result) => {
      clearPendingInvite();
      setInvite(null);
      select(result.organizationId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['organizations'] }),
        queryClient.invalidateQueries({ queryKey: ['organization', result.organizationId] }),
      ]);
    },
  });

  const logout = useMutation({
    mutationFn: async () => {
      const result = unwrap(await api.client.POST('/api/v1/auth/logout'));
      setRetainedOperator(null);
      queryClient.clear();
      clearOperatorRequests();
      clearDraftCopies();
      clearPendingInvite();
      await import('./gate/database').then((m) => m.gateDatabase.identity(null)).catch(() => {});
      api.setCsrfToken('');
      location.assign(safeLogoutUrl(result.logoutUrl));
    },
  });

  const user = session.data?.user;
  const operator = useOperatorAccess(user?.sub, isOperatorPage);

  useEffect(() => {
    if (session.isPending) return;
    if (!isOperatorPage && !user && invite) {
      if (new URLSearchParams(location.search).has('invite')) {
        history.replaceState(null, '', `${cleanInviteUrl()}#invite=${encodeURIComponent(invite)}`);
      }
      return;
    }
    if (user) {
      clearPendingInvite();
      if (urlHasInviteParam()) {
        history.replaceState(null, '', cleanInviteUrl());
      }
    }
  }, [isOperatorPage, session.isPending, user, invite]);

  useEffect(() => {
    if (!isOperatorPage) return;
    if (user && operator.data) {
      setRetainedOperator((prev) =>
        prev && prev.actor === user.sub && prev.canRecover === operator.data!.canRecover
          ? prev
          : { actor: user.sub, canRecover: operator.data!.canRecover },
      );
      return;
    }
    if (operator.data === null) {
      setRetainedOperator(null);
      return;
    }
    if (user && retainedOperator && user.sub !== retainedOperator.actor) {
      setRetainedOperator(null);
    }
  }, [isOperatorPage, user, operator.data, retainedOperator]);

  const activeOperator = isOperatorPage
    ? user && operator.data
      ? { actor: user.sub, canRecover: operator.data.canRecover }
      : operator.data === null
        ? null
        : retainedOperator
    : null;

  const returnToBase = cleanInviteUrl();
  const loginHref = `/api/v1/auth/login?returnTo=${encodeURIComponent(returnToBase)}`;

  const showOpsReauthBanner =
    isOperatorPage && Boolean(activeOperator) && (operator.isError || !user);

  return (
    <MotionConfig reducedMotion="user">
      <header className="topbar">
        <div className="topbar-inner">
          <Brand
            href="/organizer/"
            caption={isOperatorPage ? 'Кабинет оператора' : 'Кабинет организатора'}
          />
          <nav aria-label="Аккаунт">
            <a className="topbar-storefront" href="/">
              К афише
              <ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" />
            </a>
            {user && (
              <>
                <span className="account-email">{user.email}</span>
                {operator.data && !isOperatorPage && (
                  <a className="topbar-storefront" href="/organizer/ops">
                    <ShieldAlert size={14} strokeWidth={2} aria-hidden="true" />
                    Кабинет оператора
                  </a>
                )}
                <Button
                  variant="secondary"
                  disabled={logout.isPending}
                  onClick={() => logout.mutate()}
                >
                  <LogOut size={14} strokeWidth={2} aria-hidden="true" />
                  Выйти
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>
      <main>
        <ErrorMessage error={logout.error} />
        <ErrorMessage error={session.error} />
        {isOperatorPage ? (
          activeOperator ? (
            <>
              {showOpsReauthBanner && (
                <div className="ops-reauth-banner">
                  {isOperatorAuthError(operator.error) || !user ? (
                    <Alert>
                      <p>
                        Сессия истекла — открытые формы и черновики восстановления сохранены.
                        Войдите снова, не закрывая страницу, затем обновите проверку доступа.
                      </p>
                      <div className="ops-reauth-actions">
                        <a
                          className="ef-button"
                          href={loginHref}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Войти в новой вкладке
                        </a>
                        <a className="ef-button ef-button--secondary" href={loginHref}>
                          Войти здесь
                        </a>
                        <Button
                          variant="secondary"
                          disabled={operator.isFetching || session.isFetching}
                          onClick={() => {
                            void session.refetch().then(() => operator.refetch());
                          }}
                        >
                          Повторить проверку доступа
                        </Button>
                      </div>
                    </Alert>
                  ) : (
                    <div className="ops-reauth-actions">
                      <ErrorMessage error={operator.error} />
                      <Button
                        variant="secondary"
                        disabled={operator.isFetching}
                        onClick={() => void operator.refetch()}
                      >
                        Повторить проверку доступа
                      </Button>
                    </div>
                  )}
                </div>
              )}
              <ErrorBoundary title="Не удалось загрузить кабинет оператора">
                <Suspense fallback={<Loading />}>
                  <OperatorPage
                    actor={activeOperator.actor}
                    canRecover={activeOperator.canRecover}
                  />
                </Suspense>
              </ErrorBoundary>
            </>
          ) : session.isPending ? (
            <Loading />
          ) : !user ? (
            <section className="welcome">
              <h1>Кабинет оператора</h1>
              <p>Войдите с учётной записью поддержки.</p>
              <a className="ef-button login-link" href={loginHref}>
                Войти
              </a>
            </section>
          ) : operator.isPending ? (
            <Loading />
          ) : operator.isError ? (
            <>
              <ErrorMessage error={operator.error} />
              <Button onClick={() => void operator.refetch()}>Повторить проверку доступа</Button>
            </>
          ) : (
            <section className="panel">
              <h1>Кабинет оператора</h1>
              <p role="alert">Нет доступа к кабинету оператора.</p>
              <a href="/organizer/">К организациям</a>
            </section>
          )
        ) : session.isPending ? (
          <Loading />
        ) : !user ? (
          <section className="welcome">
            <h1>Кабинет организатора</h1>
            <p>Организации, участники и мероприятия — в одном кабинете.</p>
            <a
              className="ef-button login-link"
              href={loginHref}
              onClick={() => {
                // The login redirect drops URL fragments. Keep the invite in this tab only.
                if (invite) savePendingInvite(invite);
              }}
            >
              Войти
            </a>
          </section>
        ) : (
          <>
            {invite && (
              <section className="panel invitation">
                <h2>Вас пригласили в команду</h2>
                <p>
                  Примите приглашение под аккаунтом с email, на который оно выдано. Вы вошли как{' '}
                  {user.email}.
                </p>
                <ErrorMessage error={accept.error} />
                <Button disabled={accept.isPending} onClick={() => accept.mutate()}>
                  Принять приглашение
                </Button>
              </section>
            )}
            <Organizations selected={selected} onSelect={select} />
          </>
        )}
      </main>
      <footer className="site-footer">
        <div className="site-footer-brand">
          <span className="ef-brand-mark" aria-hidden="true" />
          <div>
            <strong>EventFlow Studio</strong>
            <span>
              {isOperatorPage
                ? 'Кабинет оператора и разбор инцидентов'
                : 'Управление событиями, залами и продажами'}
            </span>
          </div>
        </div>
        <nav className="site-footer-links" aria-label="Разделы кабинета">
          <a href="/">Афиша</a>
          <a href="/orders">Мои заказы</a>
          <a href="/organizer/">Организации</a>
          <a href="/organizer/gate/">Мобильный сканер</a>
        </nav>
      </footer>
    </MotionConfig>
  );
}
