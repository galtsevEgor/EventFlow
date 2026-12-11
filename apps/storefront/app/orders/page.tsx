import { OrderList } from '../booking/order-list';

export default function OrdersPage() {
  return (
    <>
      <div className="account-page-heading">
        <h1>Мои заказы</h1>
        <p>Активные брони, билеты с QR-кодами и подписки в листе ожидания.</p>
      </div>
      <OrderList />
    </>
  );
}
