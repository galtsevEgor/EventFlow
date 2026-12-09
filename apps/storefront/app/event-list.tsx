import Link from 'next/link';
import type { Schemas } from '@eventflow/api-client';
import { pageLink, type Search } from './catalog-api';
import { formatDate, formatPrice } from './format';

export function EventList({
  result,
  search,
  searchProof,
}: {
  result: Schemas['PublicEventPage'];
  search: Search;
  searchProof?: string | undefined;
}) {
  return (
    <section
      className="catalog-results"
      id="catalog"
      data-search-proof={searchProof}
      aria-labelledby="results-title"
    >
      <div className="results-heading">
        <h2 id="results-title">Ближайшие мероприятия</h2>
        <p>Найдено: {result.total}</p>
      </div>
      {result.events.length === 0 ? (
        <div className="empty">
          <h2>{result.total ? 'На этой странице нет мероприятий' : 'Мероприятий не найдено'}</h2>
          <p>Попробуйте изменить фильтры или загляните позже.</p>
          <Link href="/">Сбросить фильтры</Link>
        </div>
      ) : (
        <div className="public-event-grid">
          {result.events.map((event, index) => (
            <article className="public-event-card" key={event.id} data-analytics-event={event.id}>
              <Link href={`/events/${event.id}`} className="event-link">
                <div className={`event-poster poster-${index % 3}`}>
                  {event.coverId && (
                    <img
                      src={`/api/v1/covers/${event.coverId}`}
                      alt=""
                      loading="lazy"
                      width={640}
                      height={400}
                    />
                  )}
                  <div className="card-content">
                    <h3>{event.title}</h3>
                    <p>{event.city}</p>
                  </div>
                </div>
                <div className="event-stub">
                  <time dateTime={event.startsAt}>
                    {formatDate(event.startsAt, event.timeZone)}
                  </time>
                  <p className="event-price">от {formatPrice(event.minPriceMinor)}</p>
                </div>
              </Link>
            </article>
          ))}
        </div>
      )}
      {result.pages > 1 && (
        <nav className="pagination" aria-label="Страницы каталога">
          {result.page > 1 && <Link href={pageLink(search, result.page - 1)}>← Предыдущая</Link>}
          <span aria-current="page">
            Страница {result.page} из {result.pages}
          </span>
          {result.page < result.pages && (
            <Link href={pageLink(search, result.page + 1)}>Следующая →</Link>
          )}
        </nav>
      )}
    </section>
  );
}
