import { memo, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button, Loading } from '@eventflow/ui';
import { formatPercent, formatUtcDateTime } from '@eventflow/ui/format';
import { RollingNumber, SPRING_TACTILE } from '@eventflow/ui/motion';
import {
  analyticsReportSchema,
  analyticsPeriodSchema,
  type AnalyticsReportData,
} from '@eventflow/event-contracts';
import { api, unwrap } from './api';
import { eventListOptions } from './event-queries';
import { ErrorMessage } from './feedback';
import './product-analytics.css';

const PRODUCT_ANALYTICS_POLL_INTERVAL_MS = 10_000;

const day = (date: Date) => date.toISOString().slice(0, 10);
const labels = {
  impressions: 'Показы',
  views: 'Просмотры',
  held: 'Бронирования',
  confirmed: 'Покупки',
} as const;
type Metric = keyof typeof labels;
type SeriesPoint = { date: string; current: number; previous: number };

const TrendTable = memo(function TrendTable({
  metric,
  series,
  onSelect,
}: {
  metric: Metric;
  series: SeriesPoint[];
  onSelect: (index: number) => void;
}) {
  return (
    <details>
      <summary>Данные графика</summary>
      <div
        className="sales-table-scroll"
        tabIndex={0}
        role="region"
        aria-label="Таблица динамики по дням"
      >
        <table>
          <caption>{labels[metric] + ' по дням UTC'}</caption>
          <thead>
            <tr>
              <th>Дата</th>
              <th>Выбранный</th>
              <th>Предыдущий</th>
            </tr>
          </thead>
          <tbody>
            {series.map((d, i) => (
              <tr key={d.date}>
                <th>
                  <button type="button" onFocus={() => onSelect(i)} onClick={() => onSelect(i)}>
                    {d.date}
                  </button>
                </th>
                <td>{d.current}</td>
                <td>{d.previous}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
});

const TrendInteractiveChart = memo(function TrendInteractiveChart({
  metric,
  series,
  max,
}: {
  metric: Metric;
  series: SeriesPoint[];
  max: number;
}) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState<number | null>(null);
  const safeActive = active !== null && active >= 0 && active < series.length ? active : null;
  const activePoint = safeActive !== null ? (series[safeActive] ?? null) : null;
  const days = Math.max(1, series.length);
  const slotWidth = 600 / days;
  const barWidth = Math.max(2, 270 / days);
  const tooltipPercent =
    safeActive !== null ? Math.min(86, Math.max(14, ((safeActive + 0.5) / days) * 100)) : 50;

  return (
    <>
      <div className="chart-stage" onMouseLeave={() => setActive(null)}>
        <AnimatePresence>
          {activePoint && (
            <motion.div
              key={`${metric}:${activePoint.date}`}
              className="chart-tooltip"
              style={{ left: `${tooltipPercent}%` }}
              initial={reduced ? false : { opacity: 0, y: 4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }}
              transition={reduced ? { duration: 0 } : SPRING_TACTILE}
              aria-hidden="true"
            >
              <strong>{activePoint.date}</strong>
              <span>
                {labels[metric]}: {activePoint.current}
              </span>
              <small>Предыдущий период: {activePoint.previous}</small>
            </motion.div>
          )}
        </AnimatePresence>
        <svg viewBox="0 0 620 180" role="img" aria-label={labels[metric] + ' по дням'}>
          <line x1="10" y1="50" x2="610" y2="50" stroke="#e5e0d8" strokeDasharray="3 4" />
          <line x1="10" y1="105" x2="610" y2="105" stroke="#e5e0d8" strokeDasharray="3 4" />
          <line x1="10" y1="160" x2="610" y2="160" stroke="#cfc9be" strokeWidth="1.5" />
          {series.map((item, i) => {
            const prevHeight = (item.previous / max) * 140;
            const currHeight = (item.current / max) * 140;
            return (
              <g key={item.date} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)}>
                <rect
                  x={i * slotWidth + 10}
                  y={0}
                  width={slotWidth}
                  height={180}
                  fill="transparent"
                />
                <motion.rect
                  x={i * slotWidth + 10}
                  y={160 - prevHeight}
                  width={barWidth}
                  height={prevHeight}
                  rx={4}
                  fill="#d8d2c7"
                  style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}
                  initial={reduced ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={
                    reduced
                      ? { duration: 0 }
                      : {
                          duration: 0.36,
                          delay: Math.min(i * 0.014, 0.24),
                          ease: [0.22, 1, 0.36, 1],
                        }
                  }
                />
                <motion.rect
                  x={i * slotWidth + 10 + 280 / days}
                  y={160 - currHeight}
                  width={barWidth}
                  height={currHeight}
                  rx={4}
                  fill={safeActive === i ? '#c94d2f' : '#2c2a27'}
                  style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}
                  initial={reduced ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={
                    reduced
                      ? { duration: 0 }
                      : {
                          duration: 0.38,
                          delay: Math.min(i * 0.014 + 0.04, 0.28),
                          ease: [0.22, 1, 0.36, 1],
                        }
                  }
                />
                <title>{item.date + ': ' + item.current + '; предыдущий ' + item.previous}</title>
              </g>
            );
          })}
        </svg>
      </div>
      <p aria-live="polite">
        {!activePoint
          ? 'Наведите на столбец или выберите дату в таблице.'
          : `${activePoint.date}: ${activePoint.current}; предыдущий ${activePoint.previous}`}
      </p>
      <TrendTable metric={metric} series={series} onSelect={setActive} />
    </>
  );
});

function Trend({ report }: { report: AnalyticsReportData }) {
  const [metric, setMetric] = useState<Metric>('confirmed');

  const { series, max } = useMemo(() => {
    const days = Math.max(
      1,
      Math.round((Date.parse(report.period.to) - Date.parse(report.period.from)) / 86400000) + 1,
    );
    const currentByDate = new Map<string, number>();
    for (const row of report.current.groups) {
      currentByDate.set(row.date, (currentByDate.get(row.date) ?? 0) + row[metric]);
    }
    const previousByDate = new Map<string, number>();
    for (const row of report.previous.groups) {
      previousByDate.set(row.date, (previousByDate.get(row.date) ?? 0) + row[metric]);
    }
    const fromMs = Date.parse(report.period.from);
    const prevFromMs = Date.parse(report.previousPeriod.from);
    const computedSeries = Array.from({ length: days }, (_, i) => {
      const date = day(new Date(fromMs + i * 86400000));
      const prev = day(new Date(prevFromMs + i * 86400000));
      return {
        date,
        current: currentByDate.get(date) ?? 0,
        previous: previousByDate.get(prev) ?? 0,
      };
    });
    const peak = Math.max(1, ...computedSeries.flatMap((d) => [d.current, d.previous]));
    return { series: computedSeries, max: peak };
  }, [report, metric]);

  return (
    <figure className="product-trend">
      <figcaption>Динамика и предыдущий период</figcaption>
      <label>
        Показатель{' '}
        <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
          {Object.entries(labels).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p>Чёрный — выбранный период; серый — предыдущий период той же длины.</p>
      <TrendInteractiveChart metric={metric} series={series} max={max} />
    </figure>
  );
}

export function ProductAnalytics({ id }: { id: string }) {
  const [from, setFrom] = useState(() => day(new Date(Date.now() - 6 * 86400000))),
    [to, setTo] = useState(() => day(new Date()));
  const [eventId, setEventId] = useState(''),
    [source, setSource] = useState('');
  const query = { from, to, ...(eventId ? { eventId } : {}), ...(source ? { source } : {}) };
  const valid = analyticsPeriodSchema.safeParse(query);
  const events = useQuery(eventListOptions(id));
  const report = useQuery({
    queryKey: ['product-analytics', id, from, to, eventId, source],
    enabled: valid.success,
    queryFn: async () =>
      analyticsReportSchema.parse(
        unwrap(
          await api.client.GET('/api/v1/organizations/{id}/analytics', {
            params: {
              path: { id },
              query: {
                from,
                to,
                ...(eventId ? { eventId } : {}),
                ...(valid.success && valid.data.source ? { source: valid.data.source } : {}),
              },
            },
          }),
        ),
      ),
    refetchInterval: PRODUCT_ANALYTICS_POLL_INTERVAL_MS,
  });
  const data = report.data;
  return (
    <section className="product-analytics" aria-label="Продуктовая аналитика">
      <h2>Продуктовая аналитика</h2>
      <p>
        Сессия браузера — до 24 часов. Воронка: первый показ карточки или прямое открытие → просмотр
        → бронь → подтверждённый заказ. Шаги идут по порядку в пределах 24 часов; покупка относится
        к тому же заказу. Все даты UTC.
      </p>
      <div className="product-filters">
        <label>
          С{' '}
          <input
            aria-label="Аналитика с"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          По{' '}
          <input
            aria-label="Аналитика по"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          Мероприятие{' '}
          <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">Все мероприятия</option>
            {events.data?.events.map((e) => (
              <option value={e.id} key={e.id}>
                {e.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Источник{' '}
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Все источники</option>
            <option value="search">Поиск</option>
            <option value="catalog">Каталог</option>
            <option value="direct">Прямой переход</option>
          </select>
        </label>
      </div>
      {!valid.success && <p role="alert">Выберите корректный период до 31 дня.</p>}
      <ErrorMessage error={report.error ?? events.error} />
      {report.isError && (
        <Button onClick={() => void report.refetch()}>Повторить загрузку аналитики</Button>
      )}
      {report.isPending && valid.success && <Loading />}
      {data && valid.success && (
        <>
          <p role="status">
            {report.isError
              ? 'Не удалось обновить отчёт. Показаны последние загруженные данные.'
              : data.status.stale
                ? 'Обрабатываем новые события. Ожидает: ' + data.status.pending
                : 'Данные обновлены.'}{' '}
            Обновлено: {formatUtcDateTime(data.status.updatedAt)} UTC.
          </p>
          {data.current.impressions === 0 && (
            <p>
              В этом периоде пока нет показов. Это не означает отсутствия продаж: заказы без сессии
              не входят в воронку.
            </p>
          )}
          <p>
            Сравнение с {data.previousPeriod.from} — {data.previousPeriod.to}, UTC.
          </p>
          <dl className="product-kpis">
            {Object.entries(labels).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  <RollingNumber value={String(data.current[key as Metric])} />
                  <small>ранее {data.previous[key as Metric]}</small>
                </dd>
              </div>
            ))}
            <div>
              <dt>Конверсия в покупку</dt>
              <dd>
                <RollingNumber value={formatPercent(data.current.conversion)} />
                <small>ранее {formatPercent(data.previous.conversion)}</small>
              </dd>
            </div>
            <div>
              <dt>Переходы из поиска</dt>
              <dd>
                <RollingNumber value={formatPercent(data.current.ctr)} />
                <small>клики / сессии с показом из поиска</small>
              </dd>
            </div>
          </dl>
          <Trend report={data} />
        </>
      )}
    </section>
  );
}
