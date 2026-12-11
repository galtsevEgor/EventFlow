import { useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';
import { Badge, Button, Loading } from '@eventflow/ui';
import { formatLocalDateTime, formatMoney } from '@eventflow/ui/format';
import { EVENT_CURRENCY } from '@eventflow/event-contracts';
import { api, unwrap } from '../api';
import { ErrorMessage } from '../feedback';
import { isWorking, kindNames, sourceNames, stateName, type Target } from './model';
import { RecoveryControl } from './recovery';
import { readPending, recoveryKey } from './pending';

const ACTIVE_CASE_POLL_WINDOW_MS = 120_000;
const ACTIVE_CASE_POLL_INTERVAL_MS = 3_000;
const unexpectedCaseError = new Error('Некорректный ответ карточки инцидента.');

export function OperatorCase({
  actor,
  target,
  canRecover,
}: {
  actor: string;
  target: Target;
  canRecover: boolean;
}) {
  const reduced = useReducedMotion();
  const [pollUntil, setPollUntil] = useState(() => Date.now() + ACTIVE_CASE_POLL_WINDOW_MS),
    button = useRef<HTMLButtonElement>(null);
  const detail = useQuery({
    queryKey: ['ops', actor, 'case', target.service, target.kind, target.id],
    queryFn: async () =>
      unwrap(
        await api.client.GET('/api/v1/ops/issues/{service}/{kind}/{id}', {
          params: { path: target },
        }),
      ),
    refetchInterval: (query) => {
      const issue = query.state.data?.issue;
      return issue &&
        typeof issue.state === 'string' &&
        (isWorking(issue.state) || readPending(recoveryKey(actor, target))) &&
        Date.now() < pollUntil
        ? ACTIVE_CASE_POLL_INTERVAL_MS
        : false;
    },
  });
  const refetch = detail.refetch;
  const refresh = useCallback(
    (focus = false) => {
      setPollUntil(Date.now() + ACTIVE_CASE_POLL_WINDOW_MS);
      void refetch();
      if (focus) requestAnimationFrame(() => button.current?.focus());
    },
    [refetch],
  );
  const data = detail.data;
  const issue =
    data?.issue && typeof data.issue === 'object' && typeof data.issue.state === 'string'
      ? data.issue
      : null;
  const facts = data?.facts && typeof data.facts === 'object' ? data.facts : null;
  const actions = Array.isArray(data?.actions) ? data.actions : [];
  const hasValidDetail = Boolean(issue && facts && typeof data?.version === 'string');

  return (
    <section className="panel ops-case" aria-label="Карточка расследования">
      <a href={`/organizer/ops?source=${target.service}`}>← К списку проблем</a>
      <div className="ops-heading">
        <div>
          <p className="muted">{sourceNames[target.service]}</p>
          <h2>{kindNames[target.kind]}</h2>
          <p className="ops-id">{target.id}</p>
        </div>
        <Button
          ref={button}
          variant="secondary"
          disabled={detail.isFetching}
          onClick={() => refresh()}
        >
          Обновить статус
        </Button>
      </div>
      <ErrorMessage
        error={detail.error ?? (data && !hasValidDetail ? unexpectedCaseError : null)}
      />
      {detail.isPending && <Loading />}
      {data && hasValidDetail && issue && facts && (
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduced ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <Badge>{stateName(issue.state)}</Badge>
          {detail.isError && <p className="muted">Показаны последние полученные данные.</p>}
          <dl className="ops-facts">
            <div>
              <dt>Дата записи</dt>
              <dd>{formatLocalDateTime(issue.recordedAt)}</dd>
            </div>
            <div>
              <dt>Попытки обработки</dt>
              <dd>{facts.attempts ?? 0}</dd>
            </div>
            {facts.amountMinor !== undefined && (
              <div>
                <dt>Сумма операции</dt>
                <dd>{formatMoney(facts.amountMinor, facts.currency ?? EVENT_CURRENCY)}</dd>
              </div>
            )}
            {issue.code && (
              <div>
                <dt>Код причины</dt>
                <dd>{issue.code}</dd>
              </div>
            )}
            {facts.bookingState && (
              <div>
                <dt>Состояние связи с заказом</dt>
                <dd>{stateName(facts.bookingState)}</dd>
              </div>
            )}
            {facts.nextRunAt && isWorking(issue.state) && (
              <div>
                <dt>План обработки</dt>
                <dd>{formatLocalDateTime(facts.nextRunAt)}</dd>
              </div>
            )}
          </dl>
          {issue.orderId && (
            <section aria-label="Связанный заказ">
              <h3>Связанный заказ</h3>
              <p className="ops-id">{issue.orderId}</p>
              {data.orderStatus === 'available' && data.order ? (
                <p>
                  {stateName(data.order.state)} · {data.order.seatCount} мест ·{' '}
                  {formatMoney(data.order.totalMinor, data.order.currency)}
                </p>
              ) : (
                <p role="status">
                  {data.orderStatus === 'missing'
                    ? 'Заказ не найден в системе бронирования.'
                    : 'Система бронирования временно недоступна. Статус заказа не подтверждён.'}
                </p>
              )}
            </section>
          )}
          <section aria-label="Диагностика">
            <h3>Диагностика</h3>
            {data.traceUrl ? (
              <a href={data.traceUrl} target="_blank" rel="noreferrer">
                Открыть трассу
              </a>
            ) : (
              <p>Трасса для этой записи не сохранена.</p>
            )}
            <p className="muted">
              Доступность трассы зависит от выборки и срока хранения. Журнал действий хранится
              отдельно.
            </p>
          </section>
          {canRecover ? (
            <RecoveryControl actor={actor} target={target} detail={data} refresh={refresh} />
          ) : (
            <p className="muted">Режим просмотра. Запуск восстановления недоступен.</p>
          )}
          {isWorking(issue.state) && Date.now() >= pollUntil && (
            <p role="status">Обработка продолжается. Обновите статус вручную.</p>
          )}
          <section aria-label="Журнал действий">
            <h3>Журнал действий</h3>
            {actions.length === 0 ? (
              <p>Ручных действий пока нет.</p>
            ) : (
              <ol className="ops-audit">
                {actions.map((action) => (
                  <li key={action.key}>
                    <strong>
                      {action.actorType === 'HUMAN' ? 'Оператор' : 'Служебная операция'}
                    </strong>{' '}
                    ·{' '}
                    <time dateTime={action.createdAt}>{formatLocalDateTime(action.createdAt)}</time>
                    <p className="ops-id">Учётная запись: {action.actor}</p>
                    {action.reason && <p>{action.reason}</p>}
                    <small className="ops-id">{action.key}</small>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </motion.div>
      )}
    </section>
  );
}
