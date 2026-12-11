import { Loading } from '@eventflow/ui';

export default function CatalogLoading() {
  return (
    <main className="catalog-page route-loading">
      <div className="catalog-loading-hero">
        <Loading />
      </div>
      <div className="ef-skeleton catalog-loading-command" aria-hidden="true" />
      <div className="public-event-grid" aria-hidden="true">
        <div className="ef-skeleton catalog-loading-card" />
        <div className="ef-skeleton catalog-loading-card" />
        <div className="ef-skeleton catalog-loading-card" />
      </div>
    </main>
  );
}
