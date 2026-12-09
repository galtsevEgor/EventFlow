import type { ReactNode } from 'react';
export const metadata = {
  title: 'Мои заказы — EventFlow',
  robots: { index: false, follow: false },
};
export default function OrdersLayout({ children }: { children: ReactNode }) {
  return <main className="order-page">{children}</main>;
}
