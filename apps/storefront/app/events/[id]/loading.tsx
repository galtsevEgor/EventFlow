import { Loading } from '@eventflow/ui';

export default function EventLoading() {
  return (
    <main className="event-page route-loading">
      <div className="ef-skeleton detail-loading-title" aria-hidden="true" />
      <div className="detail-grid-top">
        <div className="detail-loading-cover">
          <Loading />
        </div>
        <div className="ef-skeleton" aria-hidden="true" />
      </div>
    </main>
  );
}
