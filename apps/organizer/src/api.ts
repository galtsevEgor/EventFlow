import { createApiClient, unwrap, ApiRequestError } from '@eventflow/api-client';
import { QueryClient } from '@tanstack/react-query';
import { clearOperatorRequests } from './ops/pending';
import { clearDraftCopies } from './collaboration/cache';

export const api = createApiClient();
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 15_000 }, mutations: { retry: false } },
});
export { unwrap, ApiRequestError };
export type { Schemas } from '@eventflow/api-client';

let hadSignedInUser = false;

export async function loadSession() {
  const session = await api.getSession();
  api.setCsrfToken(session.user ? session.csrfToken : '');
  if (session.user) {
    hadSignedInUser = true;
    return session;
  }
  const preserveOpsSession =
    hadSignedInUser &&
    typeof location !== 'undefined' &&
    location.pathname.replace(/\/$/, '') === '/organizer/ops';
  await import('./gate/database').then((m) => m.gateDatabase.identity(null)).catch(() => {});
  clearDraftCopies();
  if (!preserveOpsSession) {
    clearOperatorRequests();
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
  }
  return session;
}

export const roles = { OWNER: 'Владелец', MANAGER: 'Менеджер', STAFF: 'Сотрудник' } as const;
