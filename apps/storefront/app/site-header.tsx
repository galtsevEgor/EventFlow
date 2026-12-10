import Link from 'next/link';
import { Account } from './account';

export function SiteHeader({ demo = false }: { demo?: boolean }) {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <div className="brand-cluster">
          <Link className="brand" href="/" aria-label="EventFlow, афиша">
            <span className="ef-brand-mark" aria-hidden="true" />
            <span>EVENTFLOW</span>
          </Link>
          {demo && (
            <span className="demo-pill" title="Работает на локальных демонстрационных данных">
              ДЕМО · 2027
            </span>
          )}
        </div>
        <Account />
      </div>
    </header>
  );
}
