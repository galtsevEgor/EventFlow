import type { Metadata } from 'next';
import { ApiRequestError, type Schemas } from '@eventflow/api-client';
import { AgendaDates } from './agenda';
import { listEvents, type Search } from './catalog-api';
import { EventList } from './event-list';
import { FeaturedEvents } from './featured-events';
import { searchEvents, SearchInputError } from './search-api';
import { SearchBox } from './search-box';

export const dynamic = 'force-dynamic';
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Search>;
}): Promise<Metadata> {
  const search = await searchParams;
  return {
    title: 'EventFlow — афиша мероприятий и билеты',
    alternates: { canonical: '/' },
    robots: Object.values(search).some(Boolean)
      ? { index: false, follow: true }
      : { index: true, follow: true },
  };
}

export default async function Home({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const enhanced = process.env.SEARCH_ENABLED === 'true';
  let result: Schemas['PublicEventPage'] | undefined;
  let searchProof: string | undefined;
  let facets: Schemas['SearchPage']['facets'] | undefined;
  let limited = false,
    error = '';
  try {
    if (enhanced) {
      const page = await searchEvents(search);
      result = page;
      searchProof = page.searchProof;
      facets = page.facets;
      limited = page.limited;
    } else result = await listEvents(search);
  } catch (cause) {
    error =
      cause instanceof SearchInputError ||
      (cause instanceof ApiRequestError && !cause.problem.retryable)
        ? cause.message
        : 'Каталог временно недоступен. Попробуйте обновить страницу.';
  }
  const hasFilters = Object.values(search).some(Boolean);
  const filters = <CatalogFilters search={search} enhanced={enhanced} facets={facets} />;
  const featured = result?.events.slice(0, 3) ?? [];
  return (
    <main className="catalog-page">
      {hasFilters ? (
        <section className="catalog-browse" aria-labelledby="catalog-heading">
          <div className="browse-heading">
            <h1 id="catalog-heading">Поиск событий</h1>
            <a href="/">Сбросить фильтры</a>
          </div>
          {filters}
        </section>
      ) : (
        <section
          className={featured.length ? 'catalog-hero' : 'catalog-hero catalog-hero--empty'}
          aria-labelledby="headline"
        >
          <div className="hero-copy">
            <h1 id="headline">
              Планы <br />
              на вечер
            </h1>
            <p className="intro">Концерты, кино и театр в вашем городе.</p>
            {filters}
            {result && <AgendaDates events={result.events} />}
          </div>
          {featured.length > 0 && <FeaturedEvents events={featured} searchProof={searchProof} />}
        </section>
      )}
      {limited && (
        <p role="status" className="search-notice">
          Сейчас доступен упрощённый поиск по названию и описанию. Фильтры продолжают работать.
        </p>
      )}
      {error && (
        <div role="alert" className="empty">
          {error} <a href="/">Сбросить фильтры</a>
        </div>
      )}
      {result && <EventList result={result} search={search} searchProof={searchProof} />}
    </main>
  );
}

function CatalogFilters({
  search,
  enhanced,
  facets,
}: {
  search: Search;
  enhanced: boolean;
  facets: Schemas['SearchPage']['facets'] | undefined;
}) {
  const value = (key: string) => (typeof search[key] === 'string' ? search[key] : '');
  const filterCount = ['city', 'from', 'to', 'minPrice', 'maxPrice'].filter((key) =>
    value(key),
  ).length;
  const showFilters = Boolean(filterCount || (value('sort') && value('sort') !== 'date'));
  return (
    <form action="/" method="get" className="catalog-filters" aria-label="Фильтры мероприятий">
      <div className="search-ticket">
        <span className="search-mark" aria-hidden="true" />
        {enhanced ? (
          <SearchBox initialValue={value('q')} key={value('q')} />
        ) : (
          <label className="search-box">
            <span className="sr-only">Название</span>
            <input
              name="q"
              type="search"
              maxLength={160}
              defaultValue={value('q')}
              placeholder="Что ищем?"
            />
          </label>
        )}
        <button className="search-submit" type="submit">
          Найти события
        </button>
      </div>
      {value('pageSize') && <input type="hidden" name="pageSize" value={value('pageSize')} />}
      <details className="catalog-filter-drawer" open={showFilters}>
        <summary>Фильтры{filterCount > 0 && <span>{filterCount}</span>}</summary>
        <div className="catalog-filter-fields">
          <label>
            Город
            <input
              name="city"
              maxLength={100}
              defaultValue={value('city')}
              placeholder="Все города"
              list={enhanced ? 'search-cities' : undefined}
            />
          </label>
          {enhanced && (
            <datalist id="search-cities">
              {facets?.cities.map((city) => (
                <option key={city.value} value={city.value}>
                  {city.count} событий
                </option>
              ))}
            </datalist>
          )}
          <label>
            С даты
            <input name="from" type="date" defaultValue={value('from')} />
          </label>
          <label>
            По дату
            <input name="to" type="date" defaultValue={value('to')} />
          </label>
          {enhanced && (
            <>
              <label>
                Цена от, €
                <input
                  name="minPrice"
                  type="number"
                  min="0"
                  max="1000000"
                  step="0.01"
                  defaultValue={value('minPrice')}
                  placeholder="Любая"
                />
              </label>
              <label>
                Цена до, €
                <input
                  name="maxPrice"
                  type="number"
                  min="0"
                  max="1000000"
                  step="0.01"
                  defaultValue={value('maxPrice')}
                  placeholder="Любая"
                />
              </label>
              <label>
                Сортировка
                <select
                  name="sort"
                  defaultValue={value('sort') || (value('q') ? 'relevance' : 'date')}
                >
                  <option value="relevance">По соответствию</option>
                  <option value="date">По дате</option>
                  <option value="price_asc">Сначала дешевле</option>
                  <option value="price_desc">Сначала дороже</option>
                </select>
              </label>
            </>
          )}
        </div>
        <p className="filter-hint">Даты указаны по местному времени мероприятия.</p>
        <button className="filter-apply" type="submit">
          Применить фильтры
        </button>
      </details>
    </form>
  );
}
