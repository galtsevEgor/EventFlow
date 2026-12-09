import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState, Loading } from '@eventflow/ui';
import { DISPLAY_LOCALE, formatMoney } from '@eventflow/ui/format';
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

function SalesChart({ series, currency }: Pick<Report, 'series' | 'currency'>) {
  const maximum = Math.max(...series.map((day) => day.revenueMinor));
  return (
    <figure className="sales-chart">
      <figcaption>Подтверждённые продажи по дням, UTC</figcaption>
      {maximum === 0 ? (
        <p>В этом периоде нет подтверждённых продаж.</p>
      ) : (
        <svg viewBox="0 0 600 150" role="img" aria-label="Сумма подтверждённых продаж по дням">
          <defs>
            <linearGradient id="ef-revenue-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffbe4f" />
              <stop offset="100%" stopColor="#f5a623" stopOpacity="0.25" />
            </linearGradient>
          </defs>
          <line
            x1="0"
            y1="40"
            x2="600"
            y2="40"
            stroke="rgba(255,255,255,0.07)"
            strokeDasharray="3 4"
          />
          <line
            x1="0"
            y1="90"
            x2="600"
            y2="90"
            stroke="rgba(255,255,255,0.07)"
            strokeDasharray="3 4"
          />
          <line x1="0" y1="140" x2="600" y2="140" stroke="rgba(255,255,255,0.12)" />
          {series.map((day, index) => {
            const height = (130 * day.revenueMinor) / maximum;
            const slot = 600 / series.length;
            const barWidth = Math.max(2, slot - 6);
            return (
              <rect
                key={day.date}
                x={index * slot + 3}
                y={140 - height}
                width={barWidth}
                height={height}
                rx={4}
                fill="url(#ef-revenue-grad)"
              >
                <title>
                  {day.date} · {formatMoney(day.revenueMinor, currency)} · заказов{' '}
                  {day.confirmedOrders}
                </title>
              </rect>
            );
          })}
        </svg>
      )}
      <details>
        <summary>Данные графика</summary>
        <div className="sales-table-scroll">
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
}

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
  const cards = data
    ? [
        ['Подтверждённые заказы', data.totals.confirmedOrders],
        ['Продано действующих мест', data.totals.soldSeats],
        ['Мест в действующих бронях', data.totals.heldSeats],
        ['Доступно мест', data.totals.availableSeats],
        ['Подтверждённые продажи', formatMoney(data.totals.revenueMinor, data.currency)],
        ['Получено оплат', formatMoney(data.totals.paidMinor, data.currency)],
        ['Завершённые возвраты', formatMoney(data.totals.refundedMinor, data.currency)],
        ['Оплаты за вычетом возвратов', formatMoney(data.totals.netMinor, data.currency)],
      ]
    : [];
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
                  <dd>{value}</dd>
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
              <nav className="section-heading" aria-label="Страницы статистики">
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
