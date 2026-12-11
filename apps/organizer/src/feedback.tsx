import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Alert } from '@eventflow/ui';
import { ApiRequestError } from './api';

export function ErrorMessage({ error }: { error: unknown }) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {error ? (
        <motion.div
          key="error-message"
          initial={reduced ? false : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={reduced ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          <Alert>
            {error instanceof ApiRequestError ? (
              <>
                {error.message}
                {error.problem.fieldErrors && (
                  <ul>
                    {Object.values(error.problem.fieldErrors)
                      .flat()
                      .map((message, index) => (
                        <li key={index}>{message}</li>
                      ))}
                  </ul>
                )}
                <small className="request-id">Код обращения: {error.problem.requestId}</small>
                {error.problem.code === 'UNAUTHENTICATED' && (
                  <a
                    href={`/api/v1/auth/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
                  >
                    Войти снова
                  </a>
                )}
              </>
            ) : (
              'Не удалось выполнить запрос. Проверьте соединение и повторите попытку.'
            )}
          </Alert>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
