import { useQuery } from '@tanstack/react-query';
import { api, ApiRequestError, unwrap, type Schemas } from '../api';

const OPERATOR_ACCESS_STALE_TIME_MS = 30_000;
const OPERATOR_ACCESS_POLL_INTERVAL_MS = 60_000;

export class OperatorAuthError extends Error {
  readonly status = 401;
  readonly problem: Schemas['ApiError'] | undefined;

  constructor(problem?: Schemas['ApiError']) {
    super(problem?.message ?? 'Сессия оператора истекла. Войдите снова.');
    this.name = 'OperatorAuthError';
    this.problem = problem;
  }
}

export function isOperatorAuthError(error: unknown): boolean {
  if (error instanceof OperatorAuthError) return true;
  if (error instanceof ApiRequestError && error.problem.code === 'UNAUTHENTICATED') return true;
  return false;
}

export function useOperatorAccess(subject: string | undefined, poll = false) {
  return useQuery({
    queryKey: ['ops-access', subject],
    enabled: Boolean(subject),
    retry: false,
    staleTime: poll ? OPERATOR_ACCESS_STALE_TIME_MS : Number.POSITIVE_INFINITY,
    refetchInterval: poll ? OPERATOR_ACCESS_POLL_INTERVAL_MS : false,
    refetchOnWindowFocus: poll,
    queryFn: async () => {
      const result = await api.client.GET('/api/v1/ops/access');
      if (result.response.status === 403) return null;
      if (result.response.status === 401) {
        throw new OperatorAuthError(result.error);
      }
      return unwrap(result);
    },
  });
}
