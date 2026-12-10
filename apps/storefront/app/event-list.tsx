import Link from 'next/link';
import type { Schemas } from '@eventflow/api-client';
import { StaggerGroup, StaggerItem } from '@eventflow/ui/motion';
import { pageLink, type Search } from './catalog-api';
import { EventCard } from './event-card';

function gridItemClass(index: number, totalVisible: number): string {
  if (index === 0) {
    return totalVisible === 1
      ? 'event-grid-item event-grid-item--full'
      : 'event-grid-item event-grid-item--lead';
  }
  if (index === 1) return 'event-grid-item event-grid-item--side';
  return 'event-grid-item event-grid-item--half';
}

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
        <p className="results-count">Найдено: {result.total}</p>
      </div>
      {result.events.length === 0 ? (
        <div className="empty">
          <h2>{result.total ? 'На этой странице нет мероприятий' : 'Мероприятий не найдено'}</h2>
          <p>Попробуйте изменить фильтры или загляните позже.</p>
          <Link href="/">Сбросить фильтры</Link>
        </div>
      ) : (
        <StaggerGroup className="public-event-grid">
          {result.events.map((event, index) => (
            <StaggerItem key={event.id} className={gridItemClass(index, result.events.length)}>
              <EventCard
                event={event}
                featured={index === 0 && result.events.length > 1}
                analytics
              />
            </StaggerItem>
          ))}
        </StaggerGroup>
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
