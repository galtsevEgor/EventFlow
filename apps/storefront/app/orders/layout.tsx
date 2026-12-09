import type { ReactNode } from 'react';
import '../account-page.css';
export const metadata = {
  title: 'Мои заказы — EventFlow',
  robots: { index: false, follow: false },
};
export default function OrdersLayout({ children }: { children: ReactNode }) {
  return (
    <main className="order-page account-page">
      <div className="account-page-content">{children}</div>
    </main>
  );
}
