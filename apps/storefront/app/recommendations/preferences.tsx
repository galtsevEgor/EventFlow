'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ApiRequestError, unwrap } from '@eventflow/api-client';
import {
  recommendationProfileSchema,
  recommendationInterestsSchema,
  recommendationPageSchema,
  type RecommendationProfile,
} from '@eventflow/event-contracts';
import { Alert, Button, Loading } from '@eventflow/ui';
import { QueryProvider, SignIn, useBuyer } from '../booking/client';
import { RecommendationCards } from './cards';

const SPRING_TACTILE = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.55 };

function parseBudgetMinor(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) return undefined;
  return Math.round(parsed * 100);
}

function Interests({ profile }: { profile: RecommendationProfile }) {
  const { api, session } = useBuyer();
  const client = useQueryClient();
  const [draft, setDraft] = useState({ revision: profile.revision, interests: profile.interests });
  const syncedRef = useRef({ revision: profile.revision, interests: profile.interests });

  useEffect(() => {
    const prevSynced = syncedRef.current;
    if (prevSynced.revision === profile.revision) return;
    const serverInterestsChanged =
      prevSynced.interests.length !== profile.interests.length ||
      prevSynced.interests.some((id, idx) => id !== profile.interests[idx]);
    syncedRef.current = { revision: profile.revision, interests: profile.interests };
    setDraft((prev) =>
      serverInterestsChanged
        ? { revision: profile.revision, interests: profile.interests }
        : { ...prev, revision: profile.revision },
    );
  }, [profile.revision, profile.interests]);

  const options = useQuery({
    queryKey: ['recommendation-interests'],
    queryFn: async ({ signal }) =>
      recommendationInterestsSchema.parse(
        unwrap(await api.client.GET('/api/v1/recommendations/interests', { signal })),
      ),
  });

  const save = useMutation({
    mutationFn: async () =>
      recommendationProfileSchema.parse(
        unwrap(await api.client.PUT('/api/v1/recommendations/profile', { body: draft })),
      ),
    onSuccess: (value) => {
      syncedRef.current = { revision: value.revision, interests: value.interests };
      setDraft({ revision: value.revision, interests: value.interests });
      client.setQueryData(['recommendation-profile', session.data?.user?.sub], value);
      void client.invalidateQueries({
        queryKey: ['personal-recommendations', session.data?.user?.sub],
      });
    },
    onError: () => {
      void client.invalidateQueries({
        queryKey: ['recommendation-profile', session.data?.user?.sub],
      });
    },
  });

  return (
    <section className="preference-panel">
      <h2>Ваши интересы</h2>
      <p>Выберите до 8 тем. Подборка учитывает только этот выбор и избранное.</p>
      {options.isPending && (
        <div className="recommendations-loading" aria-busy="true">
          <Loading />
          <span className="sr-only">Загружаем темы…</span>
        </div>
      )}
      {options.isError && (
        <Alert>
          Не удалось загрузить темы.{' '}
          <Button onClick={() => void options.refetch()}>Повторить</Button>
        </Alert>
      )}
      <fieldset className="interest-fieldset" disabled={save.isPending}>
        <legend>Темы мероприятий</legend>
        <div className="interest-options">
          {options.data?.interests.map((item) => (
            <label key={item.id}>
              <input
                type="checkbox"
                checked={draft.interests.includes(item.id)}
                disabled={!draft.interests.includes(item.id) && draft.interests.length >= 8}
                onChange={(e) => {
                  save.reset();
                  setDraft({
                    ...draft,
                    interests: e.target.checked
                      ? [...draft.interests, item.id]
                      : draft.interests.filter((id) => id !== item.id),
                  });
                }}
              />
              {item.title}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="interest-actions">
        <Button disabled={save.isPending || !options.data} onClick={() => save.mutate()}>
          {save.isPending ? 'Сохраняем…' : 'Сохранить интересы'}
        </Button>
        {save.isSuccess && (
          <p className="muted" role="status">
            Интересы сохранены.
          </p>
        )}
      </div>
      {save.error && (
        <Alert>
          {save.error instanceof ApiRequestError
            ? save.error.message
            : 'Не удалось сохранить интересы.'}{' '}
          {save.error instanceof ApiRequestError &&
            save.error.problem.code === 'PROFILE_CHANGED' && (
              <Button
                variant="secondary"
                onClick={() => {
                  syncedRef.current = { revision: profile.revision, interests: profile.interests };
                  setDraft({ revision: profile.revision, interests: profile.interests });
                  save.reset();
                }}
              >
                Загрузить сохранённый выбор
              </Button>
            )}
        </Alert>
      )}
    </section>
  );
}

function PersonalFeed({ actor, profile }: { actor: string; profile: RecommendationProfile }) {
  const { api } = useBuyer();
  const searchParams = useSearchParams();
  const [filters, setFilters] = useState(() => ({
    city: searchParams.get('city') ?? '',
    from: searchParams.get('from') ?? '',
    to: searchParams.get('to') ?? '',
    budget: searchParams.get('budget') ?? '',
  }));
  const [query, setQuery] = useState(filters);

  const maxPriceMinor = parseBudgetMinor(query.budget);

  const feed = useQuery({
    queryKey: ['personal-recommendations', actor, profile.revision, query],
    queryFn: async ({ signal }) =>
      recommendationPageSchema.parse(
        unwrap(
          await api.client.GET('/api/v1/recommendations/me', {
            signal,
            params: {
              query: {
                limit: 12,
                ...(query.city ? { city: query.city } : {}),
                ...(query.from ? { from: query.from } : {}),
                ...(query.to ? { to: query.to } : {}),
                ...(maxPriceMinor !== undefined ? { maxPriceMinor } : {}),
              },
            },
          }),
        ),
      ),
  });

  const hasActiveFilters = Boolean(query.city || query.from || query.to || query.budget);

  function syncUrl(next: typeof filters) {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(next)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, '', url);
  }

  return (
    <section className="recommendations-section recommendations-feed-section">
      <h2>Для вас</h2>
      <form
        className="catalog-filters recommendations-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(filters);
          syncUrl(filters);
        }}
      >
        <div className="recommendations-filter-grid">
          <label>
            Город
            <input
              value={filters.city}
              maxLength={100}
              placeholder="Любой город"
              onChange={(e) => setFilters({ ...filters, city: e.target.value })}
            />
          </label>
          <label>
            С даты
            <input
              type="date"
              value={filters.from}
              onChange={(e) => setFilters({ ...filters, from: e.target.value })}
            />
          </label>
          <label>
            По дату
            <input
              type="date"
              value={filters.to}
              min={filters.from}
              onChange={(e) => setFilters({ ...filters, to: e.target.value })}
            />
          </label>
          <label>
            Бюджет, €
            <input
              type="number"
              min="0"
              max="1000000"
              step="0.01"
              placeholder="Любой"
              value={filters.budget}
              onChange={(e) => setFilters({ ...filters, budget: e.target.value })}
            />
          </label>
          <div className="recommendations-filter-actions">
            <Button type="submit">Применить фильтры</Button>
            {hasActiveFilters && (
              <Button
                variant="secondary"
                onClick={() => {
                  const empty = { city: '', from: '', to: '', budget: '' };
                  setFilters(empty);
                  setQuery(empty);
                  syncUrl(empty);
                }}
              >
                Сбросить
              </Button>
            )}
          </div>
        </div>
      </form>
      {feed.isPending && (
        <div className="recommendations-loading" aria-busy="true">
          <Loading />
          <span className="sr-only">Подбираем мероприятия…</span>
        </div>
      )}
      {feed.isError && (
        <Alert>
          Подборка временно недоступна.{' '}
          <Button onClick={() => void feed.refetch()}>Повторить</Button>
        </Alert>
      )}
      {feed.data && (
        <>
          {feed.data.mode === 'upcoming' && (
            <p className="muted recommendations-mode-note">
              {feed.data.degraded
                ? 'Персональная подборка готовится. Пока показываем ближайшие мероприятия.'
                : 'Выберите интересы или сохраните мероприятия, чтобы настроить подборку.'}
            </p>
          )}
          {!feed.data.items.length ? (
            <p className="empty">По этим условиям пока нет мероприятий.</p>
          ) : (
            <RecommendationCards items={feed.data.items} />
          )}
        </>
      )}
    </section>
  );
}

function Profile({ actor }: { actor: string }) {
  const { api } = useBuyer();
  const client = useQueryClient();
  const reduced = useReducedMotion();

  const profile = useQuery({
    queryKey: ['recommendation-profile', actor],
    queryFn: async ({ signal }) =>
      recommendationProfileSchema.parse(
        unwrap(await api.client.GET('/api/v1/recommendations/profile', { signal })),
      ),
  });

  const remove = useMutation({
    mutationFn: async (id: string) =>
      recommendationProfileSchema.parse(
        unwrap(
          await api.client.DELETE('/api/v1/recommendations/favorites/{id}', {
            params: { path: { id } },
          }),
        ),
      ),
    onSuccess: (updated) => {
      client.setQueryData(['recommendation-profile', actor], updated);
      void client.invalidateQueries({ queryKey: ['personal-recommendations', actor] });
    },
  });

  if (profile.isPending)
    return (
      <div className="recommendations-loading" aria-busy="true">
        <Loading />
        <span className="sr-only">Загружаем настройки…</span>
      </div>
    );
  if (profile.isError)
    return (
      <Alert>
        Не удалось загрузить настройки.{' '}
        <Button onClick={() => void profile.refetch()}>Повторить</Button>
      </Alert>
    );

  return (
    <>
      <Interests profile={profile.data} />
      <section className="preference-panel">
        <h2>Избранное</h2>
        {!profile.data.favorites.length && (
          <p className="muted">Сохраняйте мероприятия на их странице.</p>
        )}
        <ul className="favorite-list">
          <AnimatePresence mode="popLayout" initial={false}>
            {profile.data.favorites.map(({ eventId, event }) => (
              <motion.li
                key={eventId}
                layout="position"
                initial={reduced ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                {...(reduced ? {} : { exit: { opacity: 0, x: -16 } })}
                transition={reduced ? { duration: 0.01 } : SPRING_TACTILE}
              >
                <span>
                  {event ? (
                    <Link href={`/events/${eventId}`}>{event.title}</Link>
                  ) : (
                    'Мероприятие больше недоступно'
                  )}
                </span>
                <Button
                  variant="secondary"
                  disabled={remove.isPending && remove.variables === eventId}
                  onClick={() => remove.mutate(eventId)}
                  aria-label={
                    'Удалить из избранного: ' + (event?.title ?? 'недоступное мероприятие')
                  }
                >
                  {remove.isPending && remove.variables === eventId ? 'Удаляем…' : 'Удалить'}
                </Button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        {remove.error && <Alert>Не удалось удалить. Повторите запрос.</Alert>}
      </section>
      <Suspense
        fallback={
          <div className="recommendations-loading" aria-busy="true">
            <Loading />
          </div>
        }
      >
        <PersonalFeed actor={actor} profile={profile.data} />
      </Suspense>
    </>
  );
}

function SessionGate() {
  const { session } = useBuyer();
  if (session.isPending)
    return (
      <div className="recommendations-loading" aria-busy="true">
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
  if (!session.data.user)
    return <SignIn returnTo="/recommendations" label="Войдите, чтобы настроить подборку" />;
  if (!session.data.user.emailVerified)
    return <Alert>Подтвердите email для настройки подборки.</Alert>;
  return <Profile key={session.data.user.sub} actor={session.data.user.sub} />;
}

export function Preferences() {
  return (
    <QueryProvider>
      <Suspense
        fallback={
          <div className="recommendations-loading" aria-busy="true">
            <Loading />
          </div>
        }
      >
        <SessionGate />
      </Suspense>
    </QueryProvider>
  );
}
