import Link from 'next/link';
import { Account } from './account';

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="brand" href="/" aria-label="EventFlow, афиша">
          <span className="ef-brand-mark" aria-hidden="true" />
          EventFlow
        </Link>
        <Account />
      </div>
    </header>
  );
}
