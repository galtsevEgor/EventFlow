import type { Metadata } from 'next';
import Link from 'next/link';
import Form from 'next/form';
import { Search } from 'lucide-react';
import { ApiRequestError, type Schemas } from '@eventflow/api-client';
import { AgendaDates } from './agenda';
import { hasActiveFilters, listEvents, pageLink, type Search as SearchQuery } from './catalog-api';
import { EventList } from './event-list';
import { FeaturedEvents } from './featured-events';
import { searchEvents, SearchInputError } from './search-api';
import { SearchBox } from './search-box';
import { CityPills, FilterPopover } from './components/catalog-filters';
import { formatEventCount } from './format';
import { isDemoMode } from './demo/data';

export const dynamic = 'force-dynamic';
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchQuery>;
}): Promise<Metadata> {
  const search = await searchParams;
  return {
    title: 'EventFlow — концерты, кино и билеты',
    alternates: { canonical: '/' },
    robots: hasActiveFilters(search)
      ? { index: false, follow: true }
      : { index: true, follow: true },
  };
}

export default async function Home({ searchParams }: { searchParams: Promise<SearchQuery> }) {
  const search = await searchParams;
  const enhanced = process.env.SEARCH_ENABLED === 'true' || isDemoMode();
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
  const hasFilters = hasActiveFilters(search);
  const filters = (
    <CatalogFilters search={search} enhanced={enhanced} facets={facets} events={result?.events} />
  );
  const featured = result?.events.slice(0, 4) ?? [];
  return (
    <main className="catalog-page">
      {hasFilters ? (
        <section className="catalog-browse" aria-labelledby="catalog-heading">
          <div className="browse-heading">
            <h1 id="catalog-heading">Поиск событий</h1>
            <Link className="reset-filters-link" href="/">
              Сбросить фильтры
            </Link>
          </div>
        </section>
      ) : (
        <section
          className={featured.length ? 'catalog-hero' : 'catalog-hero catalog-hero--empty'}
          aria-labelledby="headline"
        >
          <h1 id="headline" className="sr-only">
            EventFlow — концерты, кино и камерная сцена
          </h1>
          {featured.length > 0 && <FeaturedEvents events={featured} searchProof={searchProof} />}
        </section>
      )}
      <div className="catalog-command-wrap">
        {filters}
        {!hasFilters && result && <AgendaDates events={result.events} />}
      </div>
      {limited && (
        <p role="status" className="search-notice">
          Сейчас доступен упрощённый поиск по названию и описанию. Фильтры продолжают работать.
        </p>
      )}
      {error && (
        <div role="alert" className="empty catalog-error">
          {error} <Link href="/">Сбросить фильтры</Link>
        </div>
      )}
      {result && (
        <EventList
          result={result}
          search={search}
          searchProof={searchProof}
          filtered={hasFilters}
        />
      )}
    </main>
  );
}

function CatalogFilters({
  search,
  enhanced,
  facets,
  events,
}: {
  search: SearchQuery;
  enhanced: boolean;
  facets: Schemas['SearchPage']['facets'] | undefined;
  events: Schemas['PublicEvent'][] | undefined;
}) {
  const value = (key: string) => (typeof search[key] === 'string' ? search[key] : '');
  const activeCity = value('city');
  const advancedFilterCount = ['from', 'to', 'minPrice', 'maxPrice'].filter((key) =>
    value(key),
  ).length;

  const quickCities = (() => {
    if (facets?.cities?.length) {
      return [...facets.cities]
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ru'))
        .slice(0, 5);
    }
    const counts = new Map<string, number>();
    for (const ev of events ?? []) {
      counts.set(ev.city, (counts.get(ev.city) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([cityName, count]) => ({ value: cityName, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ru'))
      .slice(0, 5);
  })();

  const cityInQuickPills = quickCities.some(
    (c) => c.value.toLocaleLowerCase('ru') === activeCity.trim().toLocaleLowerCase('ru'),
  );
  const sortActive = Boolean(value('sort') && value('sort') !== 'date');
  const badgeCount =
    advancedFilterCount + Number(Boolean(activeCity && !cityInQuickPills)) + Number(sortActive);
  const applied = {
    city: activeCity,
    from: value('from'),
    to: value('to'),
    ...(enhanced && {
      minPrice: value('minPrice'),
      maxPrice: value('maxPrice'),
      sort: value('sort'),
    }),
  };
  const filterKey = JSON.stringify(applied);
  const queryKey = JSON.stringify([value('q'), filterKey]);
  const selectableCities = quickCities.map((city) => ({
    label: city.value,
    count: city.count,
    countLabel: formatEventCount(city.count),
    selected: activeCity.trim().toLocaleLowerCase('ru') === city.value.toLocaleLowerCase('ru'),
    href: pageLink({ ...search, city: city.value }, 1),
  }));

  return (
    <Form
      action="/"
      className="catalog-filters"
      id="catalog-filters"
      aria-label="Фильтры мероприятий"
    >
      <div className="catalog-bar">
        <div className="search-ticket">
          <Search size={17} strokeWidth={2} className="search-icon" aria-hidden="true" />
          {enhanced ? (
            <SearchBox initialValue={value('q')} key={queryKey} />
          ) : (
            <label className="search-box" key={queryKey}>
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
          <button className="search-submit" type="submit" aria-label="Найти события">
            Найти
          </button>
        </div>
        {quickCities.length > 0 && (
          <CityPills
            allHref={pageLink({ ...search, city: undefined }, 1)}
            allSelected={!activeCity}
            cities={selectableCities}
          />
        )}
        <FilterPopover key={filterKey} badgeCount={badgeCount} applied={applied}>
          <div className="catalog-filter-fields">
            <label>
              Город
              <input
                key={`city:${activeCity}`}
                name="city"
                maxLength={100}
                defaultValue={activeCity}
                placeholder="Все города"
                list={enhanced ? 'search-cities' : undefined}
              />
            </label>
            {enhanced && (
              <datalist id="search-cities">
                {facets?.cities.map((city) => (
                  <option key={city.value} value={city.value}>
                    {formatEventCount(city.count)}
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
                  <select name="sort" defaultValue={value('sort')}>
                    <option value="">По умолчанию</option>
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
        </FilterPopover>
      </div>
      {value('pageSize') && <input type="hidden" name="pageSize" value={value('pageSize')} />}
    </Form>
  );
}
