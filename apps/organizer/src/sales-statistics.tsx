import { memo, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button, EmptyState, Loading } from '@eventflow/ui';
import { DISPLAY_LOCALE, formatMoney } from '@eventflow/ui/format';
import { RollingNumber, SPRING_TACTILE } from '@eventflow/ui/motion';
import { api, unwrap, type Schemas } from './api';
import { eventListOptions } from './event-queries';
import { ErrorMessage } from './feedback';

const SALES_REPORT_POLL_INTERVAL_MS = 30_000;

const utcReportTimestamp = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'UTC',
});
type Report = Schemas['SalesStatistics'];

const SalesChart = memo(function SalesChart({
  series,
  currency,
}: Pick<Report, 'series' | 'currency'>) {
  const reduced = useReducedMotion();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const maximum = useMemo(() => Math.max(0, ...series.map((day) => day.revenueMinor)), [series]);
  const activeIndex =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < series.length
      ? hoveredIndex
      : null;
  const activeDay = activeIndex !== null ? series[activeIndex] : null;
  const slot = series.length > 0 ? 600 / series.length : 600;
  const tooltipPercent =
    activeIndex !== null && series.length > 0
      ? Math.min(86, Math.max(14, ((activeIndex + 0.5) / series.length) * 100))
      : 50;

  return (
    <figure className="sales-chart">
      <figcaption>Подтверждённые продажи по дням, UTC</figcaption>
      {maximum === 0 ? (
        <p>В этом периоде нет подтверждённых продаж.</p>
      ) : (
        <div className="chart-stage" onMouseLeave={() => setHoveredIndex(null)}>
          <AnimatePresence>
            {activeDay && (
              <motion.div
                key={activeDay.date}
                className="chart-tooltip"
                style={{ left: `${tooltipPercent}%` }}
                initial={reduced ? false : { opacity: 0, y: 4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }}
                transition={reduced ? { duration: 0 } : SPRING_TACTILE}
                aria-hidden="true"
              >
                <strong>{activeDay.date}</strong>
                <span>{formatMoney(activeDay.revenueMinor, currency)}</span>
                <small>Заказов: {activeDay.confirmedOrders}</small>
              </motion.div>
            )}
          </AnimatePresence>
          <svg viewBox="0 0 600 150" role="img" aria-label="Сумма подтверждённых продаж по дням">
            <line x1="0" y1="40" x2="600" y2="40" stroke="#e5e0d8" strokeDasharray="3 4" />
            <line x1="0" y1="90" x2="600" y2="90" stroke="#e5e0d8" strokeDasharray="3 4" />
            <line x1="0" y1="140" x2="600" y2="140" stroke="#cfc9be" strokeWidth="1.5" />
            {series.map((day, index) => {
              const height = (130 * day.revenueMinor) / maximum;
              const barWidth = Math.max(2, slot - 6);
              const isPeak = day.revenueMinor === maximum;
              const isActive = activeIndex === index;
              return (
                <g
                  key={day.date}
                  onMouseEnter={() => setHoveredIndex(index)}
                  onFocus={() => setHoveredIndex(index)}
                >
                  <rect x={index * slot} y={0} width={slot} height={150} fill="transparent" />
                  <motion.rect
                    x={index * slot + 3}
                    y={140 - height}
                    width={barWidth}
                    height={height}
                    rx={4}
                    fill={isActive || isPeak ? '#c94d2f' : '#2c2a27'}
                    style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}
                    initial={reduced ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : {
                            duration: 0.38,
                            delay: Math.min(index * 0.015, 0.25),
                            ease: [0.22, 1, 0.36, 1],
                          }
                    }
                  />
                  <title>
                    {day.date} · {formatMoney(day.revenueMinor, currency)} · заказов{' '}
                    {day.confirmedOrders}
                  </title>
                </g>
              );
            })}
          </svg>
        </div>
      )}
      <details>
        <summary>Данные графика</summary>
        <div
          className="sales-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Таблица продаж по дням"
        >
          <table>
            <caption>Подтверждённые продажи по дням</caption>
            <thead>
              <tr>
                <th scope="col">Дата UTC</th>
                <th scope="col">Заказы</th>
                <th scope="col">Сумма</th>
              </tr>
            </thead>
            <tbody>
              {series.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{day.date}</th>
                  <td>{day.confirmedOrders}</td>
                  <td>{formatMoney(day.revenueMinor, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
});

export function SalesStatistics({ id }: { id: string }) {
  const [draft, setDraft] = useState({ from: '', to: '', eventId: '' });
  const [filters, setFilters] = useState({ ...draft, page: 1 });
  const events = useQuery(eventListOptions(id));
  const report = useQuery({
    queryKey: ['sales-statistics', id, filters],
    refetchInterval: SALES_REPORT_POLL_INTERVAL_MS,
    queryFn: async () =>
      unwrap(
        await api.client.GET('/api/v1/organizations/{id}/statistics', {
          params: {
            path: { id },
            query: {
              ...(filters.from ? { from: filters.from } : {}),
              ...(filters.to ? { to: filters.to } : {}),
              ...(filters.eventId ? { eventId: filters.eventId } : {}),
              page: filters.page,
            },
          },
        }),
      ),
  });
  const data = report.data;
  const cards = useMemo(
    () =>
      data
        ? ([
            ['Подтверждённые заказы', String(data.totals.confirmedOrders)],
            ['Продано действующих мест', String(data.totals.soldSeats)],
            ['Мест в действующих бронях', String(data.totals.heldSeats)],
            ['Доступно мест', String(data.totals.availableSeats)],
            ['Подтверждённые продажи', formatMoney(data.totals.revenueMinor, data.currency)],
            ['Получено оплат', formatMoney(data.totals.paidMinor, data.currency)],
            ['Завершённые возвраты', formatMoney(data.totals.refundedMinor, data.currency)],
            ['Оплаты за вычетом возвратов', formatMoney(data.totals.netMinor, data.currency)],
          ] as const)
        : [],
    [data],
  );
  return (
    <section aria-labelledby="sales-heading" aria-busy={report.isFetching}>
      <div className="section-heading sales-heading">
        <h2 id="sales-heading">Статистика продаж</h2>
        <Button
          variant="secondary"
          disabled={report.isFetching}
          onClick={() => void report.refetch()}
        >
          Обновить статистику
        </Button>
      </div>
      <form
        className="sales-filters"
        aria-label="Фильтры статистики"
        onSubmit={(event) => {
          event.preventDefault();
          setFilters({ ...draft, page: 1 });
        }}
      >
        <label>
          Мероприятие
          <select
            aria-label="Мероприятие"
            value={draft.eventId}
            onChange={(event) => setDraft({ ...draft, eventId: event.target.value })}
          >
            <option value="">Все мероприятия</option>
            {events.data?.events
              .filter((event) => event.publication?.state === 'PUBLISHED')
              .map((event) => (
                <option key={event.id} value={event.id}>
                  {event.title}
                </option>
              ))}
          </select>
        </label>
        <label>
          С даты, UTC
          <input
            type="date"
            value={draft.from}
            onChange={(event) => setDraft({ ...draft, from: event.target.value })}
          />
        </label>
        <label>
          По дату, UTC
          <input
            type="date"
            value={draft.to}
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
          />
        </label>
        <Button type="submit" disabled={report.isFetching}>
          Применить фильтры
        </Button>
      </form>
      <p className="muted">Период до 366 дней. Без дат отображаются последние 30 дней UTC.</p>
      <ErrorMessage error={report.error ?? events.error} />
      {report.isPending ? (
        <Loading />
      ) : (
        data &&
        !report.error && (
          <>
            <p>
              Период {data.from} — {data.to}, UTC.
            </p>
            <p className="muted">
              Суммы учитываются по дате подтверждения, оплаты и завершения возврата. Снимок мест
              включает всё время и обновляется по мере поступления событий.
            </p>
            <p className="muted">
              События обработаны{' '}
              {data.lastUpdatedAt
                ? utcReportTimestamp.format(new Date(data.lastUpdatedAt)) + ' UTC'
                : '— ожидаются данные'}
              . Отчёт сформирован {utcReportTimestamp.format(new Date(data.asOf))} UTC.
            </p>
            <dl className="sales-metrics">
              {cards.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <RollingNumber value={value} />
                  </dd>
                </div>
              ))}
            </dl>
            <SalesChart series={data.series} currency={data.currency} />
            {data.total === 0 ? (
              <EmptyState title="Опубликованных мероприятий пока нет">
                Статистика появится после публикации мероприятия.
              </EmptyState>
            ) : (
              <div
                className="sales-table-scroll"
                tabIndex={0}
                role="region"
                aria-label="Таблица статистики мероприятий"
              >
                <table>
                  <caption>Статистика мероприятий</caption>
                  <thead>
                    <tr>
                      <th scope="col">Мероприятие</th>
                      <th scope="col">Продано мест</th>
                      <th scope="col">В бронях</th>
                      <th scope="col">Доступно</th>
                      <th scope="col">Заказы за период</th>
                      <th scope="col">Продажи</th>
                      <th scope="col">Оплаты</th>
                      <th scope="col">Возвраты</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.map((event) => (
                      <tr key={event.id}>
                        <th scope="row">{event.title}</th>
                        <td>{event.soldSeats}</td>
                        <td>{event.heldSeats}</td>
                        <td>{event.availableSeats}</td>
                        <td>{event.confirmedOrders}</td>
                        <td>{formatMoney(event.revenueMinor, data.currency)}</td>
                        <td>{formatMoney(event.paidMinor, data.currency)}</td>
                        <td>{formatMoney(event.refundedMinor, data.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data.pages > 1 && (
              <nav className="pagination" aria-label="Страницы статистики">
                <Button
                  variant="secondary"
                  disabled={data.page === 1 || report.isFetching}
                  onClick={() => setFilters({ ...filters, page: data.page - 1 })}
                >
                  Предыдущая
                </Button>
                <span>
                  Страница {data.page} из {data.pages}
                </span>
                <Button
                  variant="secondary"
                  disabled={data.page >= data.pages || report.isFetching}
                  onClick={() => setFilters({ ...filters, page: data.page + 1 })}
                >
                  Следующая
                </Button>
              </nav>
            )}
          </>
        )
      )}
    </section>
  );
}
