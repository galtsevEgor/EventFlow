'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import gsap from 'gsap';

export function HeroHeadline({ children, id }: { children: ReactNode; id?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { y: 18, opacity: 0.72 },
        { y: 0, opacity: 1, duration: 0.65, ease: 'power3.out', clearProps: 'transform,opacity' },
      );
    }, el);
    return () => ctx.revert();
  }, []);

  return (
    <h1 ref={ref} id={id}>
      {children}
    </h1>
  );
}
