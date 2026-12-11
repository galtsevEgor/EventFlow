import Link from 'next/link';

export default function OrderNotFound() {
  return (
    <section className="order-card order-error-card" aria-label="Заказ не найден">
      <h1>Заказ не найден</h1>
      <p className="muted">Проверьте ссылку или перейдите к списку ваших заказов.</p>
      <p className="order-links">
        <Link className="site-action" href="/orders">
          К заказам
        </Link>
        <Link className="back-link" href="/">
          К афише
        </Link>
      </p>
    </section>
  );
}
