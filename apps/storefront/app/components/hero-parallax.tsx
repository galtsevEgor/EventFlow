'use client';

import { type PointerEvent, type ReactNode, useRef } from 'react';

export function HeroParallax({
  children,
  className,
  ariaLabelledby,
}: {
  children: ReactNode;
  className: string;
  ariaLabelledby: string;
}) {
  const ref = useRef<HTMLElement>(null);

  function handleMove(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = (event.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const dy = (event.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    el.style.setProperty('--ef-hx', `${(-dx * 8).toFixed(1)}px`);
    el.style.setProperty('--ef-hy', `${(-dy * 5).toFixed(1)}px`);
    el.style.setProperty('--ef-px', `${(dx * 10).toFixed(1)}px`);
    el.style.setProperty('--ef-py', `${(dy * 7).toFixed(1)}px`);
  }

  function handleLeave() {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--ef-hx', '0px');
    el.style.setProperty('--ef-hy', '0px');
    el.style.setProperty('--ef-px', '0px');
    el.style.setProperty('--ef-py', '0px');
  }

  return (
    <section
      ref={ref}
      className={className}
      aria-labelledby={ariaLabelledby}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      {children}
    </section>
  );
}
