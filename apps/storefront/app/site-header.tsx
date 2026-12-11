'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutGroup, motion, useMotionValueEvent, useScroll } from 'motion/react';
import { Account, AccountPlaceholder } from './account';

export function SiteHeader() {
  const pathname = usePathname();
  const [elevated, setElevated] = useState(false);
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, 'change', (position) => setElevated(position > 8));

  return (
    <header className="site-header" data-elevated={elevated}>
      <div className="site-header-inner">
        <LayoutGroup id="storefront-header">
          <div className="brand-cluster">
            <Link
              className="brand"
              href="/"
              aria-label="EventFlow, афиша"
              aria-current={pathname === '/' ? 'page' : undefined}
            >
              {pathname === '/' && (
                <motion.span
                  layoutId="active-route"
                  className="header-route-pill"
                  aria-hidden="true"
                />
              )}
              <span className="ef-brand-mark" aria-hidden="true" />
              <span>EventFlow</span>
            </Link>
          </div>
          <Suspense fallback={<AccountPlaceholder />}>
            <Account />
          </Suspense>
        </LayoutGroup>
      </div>
    </header>
  );
}
