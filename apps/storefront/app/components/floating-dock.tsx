'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

export function FloatingDock() {
  const pathname = usePathname() ?? '/';
  const router = useRouter();

  const onSearch = () => {
    const input = document.querySelector<HTMLInputElement>('form.catalog-filters input[name="q"]');
    if (input) {
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => input.focus({ preventScroll: true }), 260);
      return;
    }
    router.push('/#catalog-filters');
  };

  return (
    <div className="floating-dock-wrap">
      <nav className="floating-dock" aria-label="Быстрая навигация">
        <Link
          href="/"
          className={`dock-link${pathname === '/' || pathname.startsWith('/events') ? ' is-active' : ''}`}
        >
          <span className="dock-num" aria-hidden="true">
            01
          </span>{' '}
          АФИША
        </Link>
        <Link
          href="/orders"
          className={`dock-link${pathname.startsWith('/orders') ? ' is-active' : ''}`}
        >
          <span className="dock-num" aria-hidden="true">
            02
          </span>{' '}
          ЗАКАЗЫ
        </Link>
        <Link
          href="/recommendations"
          className={`dock-link${pathname.startsWith('/recommendations') ? ' is-active' : ''}`}
        >
          <span className="dock-num" aria-hidden="true">
            03
          </span>{' '}
          ДЛЯ ВАС
        </Link>
        <a href="/organizer/" className="dock-link">
          <span className="dock-num" aria-hidden="true">
            04
          </span>{' '}
          КАБИНЕТ
        </a>
        <button type="button" className="dock-link dock-search" onClick={onSearch}>
          ПОИСК
        </button>
      </nav>
    </div>
  );
}
