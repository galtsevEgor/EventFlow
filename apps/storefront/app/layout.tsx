import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import '@eventflow/ui/brand.css';
import './styles.css';
import './theme.css';
import { isDemoMode } from './demo/data';
import { SiteHeader } from './site-header';
import { AnalyticsCollector } from './analytics';
import { SmoothScrollProvider } from './components/smooth-scroll';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.PUBLIC_ORIGIN ?? 'http://127.0.0.1:18000'),
  title: 'EventFlow — события и билеты',
  description: 'Находите мероприятия, выбирайте места в зале и сохраняйте билеты в одном месте.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const demo = isDemoMode();
  return (
    <html lang="ru" data-scroll-behavior="smooth">
      <body>
        <SmoothScrollProvider>
          <AnalyticsCollector />
          <a href="#page-content" className="skip-link">
            К содержанию
          </a>
          <SiteHeader />
          <div id="page-content" tabIndex={-1}>
            {children}
          </div>
          <footer className="site-footer">
            <div className="site-footer-brand">
              <span className="ef-brand-mark" aria-hidden="true" />
              <div>
                <strong>EventFlow</strong>
                <span>
                  {demo
                    ? 'Афиша, схема зала и билеты · Демо-данные 2027'
                    : 'Афиша, схема зала и электронные билеты'}
                </span>
              </div>
            </div>
            <nav className="site-footer-links" aria-label="Разделы сайта">
              <Link href="/">Афиша</Link>
              <Link href="/orders">Мои заказы</Link>
              <a href="/organizer/">Кабинет организатора</a>
            </nav>
          </footer>
        </SmoothScrollProvider>
      </body>
    </html>
  );
}
