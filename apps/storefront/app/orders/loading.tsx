import { Loading } from '@eventflow/ui';

export default function OrdersLoading() {
  return (
    <div className="route-loading">
      <div className="ef-skeleton detail-loading-title" aria-hidden="true" />
      <div className="orders-loading-row">
        <Loading />
      </div>
      <div className="ef-skeleton orders-loading-row" aria-hidden="true" />
    </div>
  );
}
