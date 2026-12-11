import Link from 'next/link';
import type { Schemas } from '@eventflow/api-client';
import { pageLink, type Search } from './catalog-api';
import { EventCard } from './event-card';
import { formatEventCount } from './format';

export function EventList({
  result,
  search,
  searchProof,
  filtered,
}: {
  result: Schemas['PublicEventPage'];
  search: Search;
  searchProof?: string | undefined;
  filtered: boolean;
}) {
  return (
    <section
      className="catalog-results"
      id="catalog"
      data-search-proof={searchProof}
      aria-labelledby="results-title"
    >
      <div className="results-heading">
        <h2 id="results-title">{filtered ? 'Результаты поиска' : 'Ближайшие мероприятия'}</h2>
        <p className="results-count">{formatEventCount(result.total)}</p>
      </div>
      {result.events.length === 0 ? (
        <div className="empty">
          <h3>{result.total ? 'На этой странице нет мероприятий' : 'Мероприятий не найдено'}</h3>
          <p>Попробуйте изменить фильтры или загляните позже.</p>
          <Link href="/">Сбросить фильтры</Link>
        </div>
      ) : (
        <div className="public-event-grid">
          {result.events.map((event) => (
            <EventCard key={event.id} event={event} analytics />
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
