'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { Heart } from 'lucide-react';
import { unwrap } from '@eventflow/api-client';
import { recommendationProfileSchema } from '@eventflow/event-contracts';
import { Alert, Button } from '@eventflow/ui';
import '../account-page.css';
import { QueryProvider, useBuyer } from '../booking/client';

const SPRING_TACTILE = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.55 };

function Favorite({ id, actor }: { id: string; actor: string }) {
  const { api } = useBuyer();
  const cache = useQueryClient();
  const reduced = useReducedMotion();
  const [popped, setPopped] = useState(false);

  const profile = useQuery({
    queryKey: ['recommendation-profile', actor],
    queryFn: async ({ signal }) =>
      recommendationProfileSchema.parse(
        unwrap(await api.client.GET('/api/v1/recommendations/profile', { signal })),
      ),
  });

  const saved = profile.data?.favorites.some((item) => item.eventId === id) ?? false;

  const mutation = useMutation({
    mutationFn: async () => {
      const result = saved
        ? await api.client.DELETE('/api/v1/recommendations/favorites/{id}', {
            params: { path: { id } },
          })
        : await api.client.PUT('/api/v1/recommendations/favorites/{id}', {
            params: { path: { id } },
          });
      return recommendationProfileSchema.parse(unwrap(result));
    },
    onSuccess: (updated) => {
      const nowSaved = updated.favorites.some((item) => item.eventId === id);
      setPopped(nowSaved);
      cache.setQueryData(['recommendation-profile', actor], updated);
      void cache.invalidateQueries({ queryKey: ['personal-recommendations', actor] });
    },
  });

  return (
    <div className="favorite-control">
      <Button
        variant="secondary"
        aria-pressed={saved}
        disabled={!profile.data || mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        <motion.span
          className="favorite-heart-icon"
          aria-hidden="true"
          animate={!reduced && saved && popped ? { scale: [1, 1.28, 1] } : { scale: 1 }}
          transition={
            !reduced && saved && popped
              ? { duration: 0.36, times: [0, 0.45, 1], ease: [0.22, 1, 0.36, 1] }
              : SPRING_TACTILE
          }
        >
          <Heart
            size={15}
            strokeWidth={2}
            fill={saved ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </motion.span>
        {saved ? 'Убрать из избранного' : 'В избранное'}
      </Button>
      {profile.isError && (
        <Button variant="secondary" onClick={() => void profile.refetch()}>
          Повторить загрузку избранного
        </Button>
      )}
      {mutation.isError && <Alert>Не удалось сохранить. Повторите запрос.</Alert>}
    </div>
  );
}

function GuestFavoriteLink({ id }: { id: string }) {
  const [target, setTarget] = useState(`/events/${id}`);
  useEffect(() => {
    const full = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    setTarget(full || `/events/${id}`);
  }, [id]);

  return (
    <div className="favorite-control">
      <a
        className="ef-button ef-button--secondary favorite-guest-link"
        href={`/api/v1/auth/login?returnTo=${encodeURIComponent(target)}`}
      >
        <Heart size={15} strokeWidth={2} aria-hidden="true" />
        Войти для избранного
      </a>
    </div>
  );
}

const subscribeToHydration = () => () => {};

function Gate({ id }: { id: string }) {
  const { session } = useBuyer();
  // The header can populate the shared session before this streamed subtree hydrates.
  // Match the server's empty control on hydration, even when the cache is warm.
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  if (!hydrated || session.isPending) return null;
  if (session.isError || !session.data.user) return <GuestFavoriteLink id={id} />;
  if (!session.data.user.emailVerified) {
    return (
      <div className="favorite-control">
        <span className="muted favorite-verify-note">Подтвердите email для избранного</span>
      </div>
    );
  }
  return <Favorite key={session.data.user.sub} id={id} actor={session.data.user.sub} />;
}

export function FavoriteButton({ id }: { id: string }) {
  return (
    <QueryProvider>
      <Gate id={id} />
    </QueryProvider>
  );
}
