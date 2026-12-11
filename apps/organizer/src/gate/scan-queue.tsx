import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button } from '@eventflow/ui';
import { formatLocalDateTime } from '@eventflow/ui/format';
import { SPRING_TACTILE } from '@eventflow/ui/motion';
import type { Scan } from './database';

const MAX_VISIBLE_SCAN_RESULTS = 50;
const MINUTE_MS = 60_000;
const CLOCK_TICK_MS = 1_000;

const labels = {
  ADMITTED: 'Допуск подтверждён сервером',
  ALREADY_USED: 'Конфликт: билет уже использован',
  WRONG_EVENT: 'Билет другого мероприятия',
  INVALID_TICKET: 'Билет не найден',
  WINDOW_CLOSED: 'Окно допуска закрыто',
  REFUND_PENDING: 'Возврат проверяется',
  REFUNDED: 'Билет аннулирован',
};

function resultLabel({ state, result }: Scan) {
  if (state === 'PENDING') return 'Сохранено на устройстве — ожидает синхронизации';
  if (!result) return 'Нет результата';
  if (result.reason === 'SNAPSHOT_EXPIRED') return 'Снимок истёк до синхронизации';
  if (result.reason === 'NOT_IN_SNAPSHOT') return 'Билет отсутствует в снимке';
  return labels[result.result];
}

function ScanResult({ scan, reduced }: { scan: Scan; reduced: boolean | null }) {
  const status =
    scan.state === 'PENDING'
      ? 'pending'
      : scan.result?.result === 'ADMITTED'
        ? 'confirmed'
        : 'conflict';
  return (
    <motion.li
      layout={!reduced}
      className={'gate-result ' + status}
      initial={reduced ? false : { opacity: 0, y: -10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
      transition={reduced ? { duration: 0 } : SPRING_TACTILE}
    >
      <strong>{resultLabel(scan)}</strong>
      <small>
        {formatLocalDateTime(scan.capturedAt)} · операция {scan.requestId.slice(0, 8)}
      </small>
    </motion.li>
  );
}

function OldestPendingDuration({ oldestCapturedAt }: { oldestCapturedAt: number }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const oldestMinutes = Math.max(0, Math.floor((now - oldestCapturedAt) / MINUTE_MS));
  return <> · Старейшая проверка ожидает {oldestMinutes} мин.</>;
}

export function GateScanQueue({
  rows,
  canSync,
  syncing,
  onSync,
}: {
  rows: Scan[];
  canSync: boolean;
  syncing: boolean;
  onSync: () => void;
}) {
  const reduced = useReducedMotion();
  const pendingRows = rows.filter((scan) => scan.state === 'PENDING');
  const confirmed = rows.filter((scan) => scan.result?.result === 'ADMITTED').length;
  const attention = rows.length - pendingRows.length - confirmed;
  const oldestCapture = pendingRows.reduce(
    (oldest, scan) => Math.min(oldest, Date.parse(scan.capturedAt)),
    Number.POSITIVE_INFINITY,
  );

  return (
    <section aria-label="Очередь синхронизации">
      <h2>Очередь: {pendingRows.length}</h2>
      <p className="muted">
        Подтверждено: {confirmed} · Требует внимания: {attention}
        {pendingRows.length > 0 && Number.isFinite(oldestCapture) && (
          <OldestPendingDuration oldestCapturedAt={oldestCapture} />
        )}
      </p>
      <Button disabled={!canSync} onClick={onSync}>
        {syncing ? 'Синхронизируем…' : 'Синхронизировать'}
      </Button>
      <p className="muted">
        Отправляем при открытом приложении. При потере ответа повторяем сохранённую операцию.
      </p>
      <ol className="gate-results">
        <AnimatePresence initial={false}>
          {rows
            .slice(-MAX_VISIBLE_SCAN_RESULTS)
            .reverse()
            .map((scan) => (
              <ScanResult key={scan.requestId} scan={scan} reduced={reduced} />
            ))}
        </AnimatePresence>
      </ol>
      {rows.length === 0 && <p>На этом устройстве пока нет проверок.</p>}
    </section>
  );
}
