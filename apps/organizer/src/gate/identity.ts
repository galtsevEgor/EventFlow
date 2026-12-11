import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { gateDatabase as db } from './database';
import { gateSession } from './api';
import { AUTH_SESSION_POLL_INTERVAL_MS } from '@eventflow/api-client';

class GateStorageError extends Error {}

export function useNavigatorOnline() {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export function useGateIdentity(online: boolean) {
  const session = useQuery({
    queryKey: ['gate-session'],
    enabled: online,
    retry: false,
    refetchInterval: () =>
      online && (typeof navigator === 'undefined' || navigator.onLine)
        ? AUTH_SESSION_POLL_INTERVAL_MS
        : false,
    refetchOnWindowFocus: online,
    queryFn: async () => {
      const value = await gateSession();
      try {
        await db.identity(value.user?.emailVerified ? value.user.sub : null);
      } catch {
        throw new GateStorageError('Локальное хранилище недоступно. Проверки не сохраняются.');
      }
      return value;
    },
  });
  const storedActor = useLiveQuery(() => db.activeActor(), [], null);
  const verifiedUser = session.data?.user?.emailVerified ? session.data.user : null;
  const actorMatches =
    !!storedActor &&
    !(session.error instanceof GateStorageError) &&
    (verifiedUser?.sub === storedActor || (!session.data && (session.isError || !online)));
  return {
    session,
    verifiedUser,
    actorMatches,
    actor: actorMatches ? storedActor : null,
    identityError: session.error instanceof GateStorageError ? session.error : null,
  };
}
