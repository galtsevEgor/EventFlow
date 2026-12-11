'use client';

import { useEffect, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { useReducedMotion } from './use-reduced-motion';

type Tilt = { x: number; y: number; glare: number };
const rest: Tilt = { x: 0, y: 0, glare: 0 };

function usePointerTilt(enabled: boolean, paint: (element: HTMLDivElement, tilt: Tilt) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const rect = useRef<DOMRect | null>(null);
  const measuredScroll = useRef({ x: 0, y: 0 });
  const frame = useRef<number | null>(null);
  const current = useRef(rest);
  const target = useRef(rest);

  function measure() {
    rect.current = ref.current?.getBoundingClientRect() ?? null;
    measuredScroll.current = { x: window.scrollX, y: window.scrollY };
  }

  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const observer = new ResizeObserver(() => {
      if (rect.current) measure();
    });
    observer.observe(element);
    function reset() {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      rect.current = null;
      current.current = rest;
      target.current = rest;
      paint(element!, rest);
    }
    preference.addEventListener('change', reset);
    return () => {
      observer.disconnect();
      preference.removeEventListener('change', reset);
      reset();
    };
  }, [enabled, paint]);

  function schedule() {
    if (frame.current !== null) return;
    function draw() {
      frame.current = null;
      if (!ref.current) return;
      const next = target.current;
      const previous = current.current;
      const settled =
        Math.max(
          Math.abs(next.x - previous.x),
          Math.abs(next.y - previous.y),
          Math.abs(next.glare - previous.glare),
        ) < 0.002;
      current.current = settled
        ? next
        : {
            x: previous.x + (next.x - previous.x) * 0.22,
            y: previous.y + (next.y - previous.y) * 0.22,
            glare: previous.glare + (next.glare - previous.glare) * 0.22,
          };
      paint(ref.current, current.current);
      if (!settled) frame.current = requestAnimationFrame(draw);
    }
    frame.current = requestAnimationFrame(draw);
  }

  function canTilt(event: PointerEvent<HTMLDivElement>) {
    return (
      enabled &&
      event.pointerType === 'mouse' &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  return {
    ref,
    onPointerEnter(event: PointerEvent<HTMLDivElement>) {
      if (canTilt(event)) measure();
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      if (!rect.current || !enabled) return;
      const { left, top, width, height } = rect.current;
      const clamp = (value: number) => Math.max(-0.5, Math.min(0.5, value));
      target.current = {
        x: clamp(
          (event.clientX - left + window.scrollX - measuredScroll.current.x) / Math.max(width, 1) -
            0.5,
        ),
        y: clamp(
          (event.clientY - top + window.scrollY - measuredScroll.current.y) / Math.max(height, 1) -
            0.5,
        ),
        glare: 1,
      };
      schedule();
    },
    onPointerLeave() {
      if (!rect.current) return;
      rect.current = null;
      target.current = rest;
      schedule();
    },
  };
}

function paintPosterTilt(element: HTMLDivElement, { x, y, glare }: Tilt) {
  element.style.setProperty('--tilt-x', y.toFixed(4));
  element.style.setProperty('--tilt-y', x.toFixed(4));
  element.style.setProperty('--glare-x', `${(x * 52).toFixed(2)}%`);
  element.style.setProperty('--glare-y', `${(y * 52).toFixed(2)}%`);
  element.style.setProperty('--glare-o', (glare * 0.24).toFixed(3));
}

function paintDetailTilt(element: HTMLDivElement, { x, y }: Tilt) {
  element.style.setProperty('--detail-x', `${(-x * 22).toFixed(2)}px`);
  element.style.setProperty('--detail-y', `${(-y * 14).toFixed(2)}px`);
}

export function PosterStage3D({ children }: { children: ReactNode }) {
  const tilt = usePointerTilt(true, paintPosterTilt);
  return (
    <div className="featured-stage" {...tilt}>
      {children}
    </div>
  );
}

export function PosterTilt({
  children,
  className = '',
  maxDeg = 5,
}: {
  children: ReactNode;
  className?: string;
  maxDeg?: number;
}) {
  const tilt = usePointerTilt(true, paintPosterTilt);
  return (
    <div className="poster-tilt-target" {...tilt}>
      <div
        className={`poster-tilt ${className}`.trim()}
        style={{ '--tilt-angle': `${2 * maxDeg}deg` } as CSSProperties}
      >
        {children}
        <div className="poster-glare" aria-hidden="true" />
      </div>
    </div>
  );
}

export function DetailBackdrop3D({
  coverId,
  children,
}: {
  coverId: string | null;
  children: ReactNode;
}) {
  const tilt = usePointerTilt(Boolean(coverId), paintDetailTilt);
  const reduced = useReducedMotion();
  return (
    <motion.div
      className="detail-hero-stage"
      initial={reduced ? false : { opacity: 0.86, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      {...tilt}
    >
      {coverId && <div className="detail-ambient-bg" aria-hidden="true" />}
      <div className="detail-hero-inner">{children}</div>
    </motion.div>
  );
}

export function DetailInfo({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.aside
      className="event-info"
      aria-label="Время и место"
      initial={reduced ? false : { opacity: 0.84, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.08, duration: 0.24, ease: 'easeOut' }}
    >
      {children}
    </motion.aside>
  );
}
