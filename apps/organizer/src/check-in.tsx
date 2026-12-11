import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Alert, Button, Field, Loading } from '@eventflow/ui';
import { formatLocalDateTime } from '@eventflow/ui/format';
import { SPRING_TACTILE } from '@eventflow/ui/motion';
import { api, ApiRequestError, unwrap, type Schemas } from './api';

const Camera = lazy(() =>
  import('./check-in-camera').then(({ CheckInCamera }) => ({ default: CheckInCamera })),
);
const codePattern = /^[A-Za-z0-9_-]{32}$/;
const results = {
  ADMITTED: 'Вход разрешён',
  ALREADY_USED: 'Билет уже использован',
  WRONG_EVENT: 'Билет на другое мероприятие',
  INVALID_TICKET: 'Билет не найден',
  WINDOW_CLOSED: 'Допуск сейчас закрыт',
  REFUND_PENDING: 'Билет заблокирован на время возврата',
  REFUNDED: 'Билет аннулирован после возврата',
} satisfies Record<Schemas['CheckInResponse']['result'], string>;

export function CheckIn({ organizationId, eventId }: { organizationId: string; eventId: string }) {
  const reduced = useReducedMotion();
  const [code, setCode] = useState('');
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const check = useMutation({
    mutationFn: async (body: Schemas['CheckInInput']) =>
      unwrap(await api.client.POST('/api/v1/check-in', { body })),
    gcTime: 0,
  });
  useEffect(() => {
    if (check.data) input.current?.focus({ preventScroll: true });
  }, [check.data]);
  const { mutate } = check;
  const submit = useCallback(
    (credential: string) => {
      if (!codePattern.test(credential)) return;
      const request = { credential, organizationId, eventId, requestId: crypto.randomUUID() };
      setCamera(false);
      setCode('');
      mutate(request);
    },
    [eventId, organizationId, mutate],
  );
  function manual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check.isPending) submit(code.trim());
  }

  const retryable =
    check.error && (!(check.error instanceof ApiRequestError) || check.error.problem.retryable);
  const admitted = check.data?.result === 'ADMITTED';

  return (
    <div className="check-in">
      <p>
        <a href={'/organizer/gate/?org=' + organizationId + '&event=' + eventId}>
          Открыть в мобильном сканере (офлайн-режим)
        </a>
      </p>
      <form onSubmit={manual}>
        <Field
          ref={input}
          label="Код билета"
          value={code}
          disabled={check.isPending}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
        />
        <Button type="submit" disabled={check.isPending || !codePattern.test(code.trim())}>
          Проверить билет
        </Button>
        <Button variant="secondary" disabled={check.isPending} onClick={() => setCamera(!camera)}>
          {camera ? 'Выключить камеру' : 'Включить камеру'}
        </Button>
      </form>
      {camera && (
        <Suspense fallback={<Loading />}>
          <Camera onCode={submit} />
        </Suspense>
      )}
      {check.isPending && <p role="status">Ждём ответ сервера…</p>}
      <AnimatePresence initial={false}>
        {check.error && (
          <motion.div
            key="check-in-error"
            initial={reduced ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={reduced ? { duration: 0 } : { duration: 0.18 }}
          >
            <Alert>
              {retryable
                ? 'Допуск не подтверждён. Проверьте связь и повторите запрос.'
                : check.error.message}
              {retryable && check.variables && (
                <Button onClick={() => check.variables && mutate(check.variables)}>
                  Повторить проверку
                </Button>
              )}
            </Alert>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence mode="wait">
        {check.data && (
          <motion.div
            key={`${check.data.result}:${check.variables?.requestId ?? ''}`}
            role="status"
            className={`check-in-result${admitted ? ' check-in-admitted' : ' check-in-rejected'}`}
            initial={
              reduced ? false : admitted ? { opacity: 0, scale: 0.96, y: 6 } : { opacity: 0, x: 0 }
            }
            animate={
              reduced
                ? { opacity: 1 }
                : admitted
                  ? { opacity: 1, scale: 1, y: 0 }
                  : { opacity: 1, x: [0, -6, 6, -4, 4, 0] }
            }
            exit={{ opacity: 0 }}
            transition={
              reduced
                ? { duration: 0 }
                : admitted
                  ? SPRING_TACTILE
                  : { duration: 0.3, ease: [0.22, 1, 0.36, 1] }
            }
          >
            <strong>{results[check.data.result]}</strong>
            {check.data.admittedAt && (
              <p>
                Первый допуск{' '}
                <time dateTime={check.data.admittedAt}>
                  {formatLocalDateTime(check.data.admittedAt)}
                </time>
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
