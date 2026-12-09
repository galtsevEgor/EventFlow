import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@eventflow/ui/brand.css';
import './styles.css';
import './theme.css';
import { SiteHeader } from './site-header';
import { AnalyticsCollector } from './analytics';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.PUBLIC_ORIGIN ?? 'http://127.0.0.1:18000'),
  title: 'EventFlow — события и билеты',
  description: 'Находите мероприятия и сохраняйте билеты в одном месте.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru" data-scroll-behavior="smooth">
      <body>
        <AnalyticsCollector />
        <a href="#page-content" className="skip-link">
          К содержанию
        </a>
        <SiteHeader />
        <div id="page-content" tabIndex={-1}>
          {children}
        </div>
        <footer className="site-footer">
          <span>EventFlow</span>
          <span>Афиша и билеты</span>
        </footer>
      </body>
    </html>
  );
}
