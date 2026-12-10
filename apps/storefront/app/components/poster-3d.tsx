'use client';

import { type PointerEvent, type ReactNode, useEffect, useRef } from 'react';

type CoverItem = {
  id: string;
  coverId: string | null;
};

type MotionTarget = {
  px: number;
  py: number;
  gx: number;
  gy: number;
  go: number;
};

const REST_STATE: MotionTarget = { px: 0, py: 0, gx: 50, gy: 40, go: 0 };

function isReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Interactive 3D showcase stage that drives the blurred ambient poster plane behind
 * the showcase, layered poster deck perspective, glare sheen, and scroll depth.
 */
export function PosterStage3D({
  covers,
  activeId,
  className = '',
  children,
}: {
  covers: CoverItem[];
  activeId: string;
  className?: string;
  children: ReactNode;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<MotionTarget>({ ...REST_STATE });
  const currentRef = useRef<MotionTarget>({ ...REST_STATE });
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || isReducedMotion()) return;

    const updateScroll = () => {
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const raw = (rect.top + rect.height / 2 - vh / 2) / vh;
      const clamped = Math.max(-1, Math.min(1, raw));
      el.style.setProperty('--p3d-scroll-rx', `${(-clamped * 2.4).toFixed(2)}deg`);
      el.style.setProperty('--p3d-scroll-y', `${(clamped * 12).toFixed(1)}px`);
    };

    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    window.addEventListener('resize', updateScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', updateScroll);
      window.removeEventListener('resize', updateScroll);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  function scheduleLerp() {
    if (rafRef.current !== null) return;
    const step = () => {
      const el = stageRef.current;
      if (!el) {
        rafRef.current = null;
        return;
      }
      const cur = currentRef.current;
      const tgt = targetRef.current;
      const k = 0.14;
      cur.px += (tgt.px - cur.px) * k;
      cur.py += (tgt.py - cur.py) * k;
      cur.gx += (tgt.gx - cur.gx) * k;
      cur.gy += (tgt.gy - cur.gy) * k;
      cur.go += (tgt.go - cur.go) * k;

      el.style.setProperty('--p3d-rx', `${(-cur.py * 5.2).toFixed(2)}deg`);
      el.style.setProperty('--p3d-ry', `${(cur.px * 7.2).toFixed(2)}deg`);
      el.style.setProperty('--p3d-bg-x', `${(-cur.px * 22).toFixed(1)}px`);
      el.style.setProperty('--p3d-bg-y', `${(-cur.py * 16).toFixed(1)}px`);
      el.style.setProperty('--p3d-glare-x', `${cur.gx.toFixed(1)}%`);
      el.style.setProperty('--p3d-glare-y', `${cur.gy.toFixed(1)}%`);
      el.style.setProperty('--p3d-glare-o', `${cur.go.toFixed(3)}`);
      el.style.setProperty('--p3d-shadow-x', `${(-cur.px * 12).toFixed(1)}px`);
      el.style.setProperty('--p3d-shadow-y', `${(-cur.py * 8 + 18).toFixed(1)}px`);

      const settled =
        Math.abs(tgt.px - cur.px) < 0.001 &&
        Math.abs(tgt.py - cur.py) < 0.001 &&
        Math.abs(tgt.go - cur.go) < 0.002;
      if (settled) {
        rafRef.current = null;
      } else {
        rafRef.current = requestAnimationFrame(step);
      }
    };
    rafRef.current = requestAnimationFrame(step);
  }

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || isReducedMotion()) return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (event.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (event.clientY - rect.top) / Math.max(1, rect.height);
    targetRef.current = {
      px: nx - 0.5,
      py: ny - 0.5,
      gx: nx * 100,
      gy: ny * 100,
      go: 0.24,
    };
    scheduleLerp();
  }

  function handleLeave() {
    if (isReducedMotion()) return;
    targetRef.current = { ...REST_STATE };
    scheduleLerp();
  }

  const uniqueCovers = covers.filter(
    (item, idx, arr) =>
      Boolean(item.coverId) && arr.findIndex((other) => other.id === item.id) === idx,
  );

  return (
    <div
      ref={stageRef}
      className={`featured-stage ${className}`.trim()}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      {uniqueCovers.length > 0 && (
        <div className="featured-ambient-bg" aria-hidden="true">
          {uniqueCovers.map((item) => (
            <img
              key={item.id}
              className="featured-ambient-img"
              data-active={item.id === activeId ? 'true' : 'false'}
              src={`/api/v1/covers/${item.coverId}`}
              alt=""
              width={1200}
              height={800}
              loading="eager"
            />
          ))}
          <div className="featured-ambient-scrim" />
        </div>
      )}
      <div className="featured-stage-content">{children}</div>
    </div>
  );
}

/**
 * Lightweight 3D perspective tilt wrapper with subtle specular glare for poster frames.
 */
export function PosterTilt({
  children,
  className = '',
  maxDeg = 5,
}: {
  children: ReactNode;
  className?: string;
  maxDeg?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || isReducedMotion()) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (event.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (event.clientY - rect.top) / Math.max(1, rect.height);
    const rx = (0.5 - ny) * maxDeg * 2;
    const ry = (nx - 0.5) * maxDeg * 2;
    el.style.setProperty('--tilt-rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--tilt-ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--glare-x', `${(nx * 100).toFixed(1)}%`);
    el.style.setProperty('--glare-y', `${(ny * 100).toFixed(1)}%`);
    el.style.setProperty('--glare-o', '0.22');
  }

  function handleLeave() {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--tilt-rx', '0deg');
    el.style.setProperty('--tilt-ry', '0deg');
    el.style.setProperty('--glare-o', '0');
  }

  return (
    <div
      ref={ref}
      className={`poster-tilt ${className}`.trim()}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      {children}
      <div className="poster-glare" aria-hidden="true" />
    </div>
  );
}

/**
 * Atmospheric 3D background poster depth container for event detail pages.
 */
export function DetailBackdrop3D({
  coverId,
  className = '',
  children,
}: {
  coverId: string | null;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !coverId || isReducedMotion()) return;

    const updateScroll = () => {
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const raw = (rect.top + rect.height / 2 - vh / 2) / vh;
      const clamped = Math.max(-1, Math.min(1, raw));
      el.style.setProperty('--d3d-scroll-y', `${(clamped * 16).toFixed(1)}px`);
    };

    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    window.addEventListener('resize', updateScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateScroll);
      window.removeEventListener('resize', updateScroll);
    };
  }, [coverId]);

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    if (!coverId || event.pointerType !== 'mouse' || isReducedMotion()) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = (event.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const dy = (event.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    el.style.setProperty('--d3d-bg-x', `${(-dx * 22).toFixed(1)}px`);
    el.style.setProperty('--d3d-bg-y', `${(-dy * 14).toFixed(1)}px`);
  }

  function handleLeave() {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--d3d-bg-x', '0px');
    el.style.setProperty('--d3d-bg-y', '0px');
  }

  return (
    <div
      ref={ref}
      className={`detail-hero-stage ${className}`.trim()}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      {coverId && (
        <div className="detail-ambient-bg" aria-hidden="true">
          <img
            className="detail-ambient-img"
            src={`/api/v1/covers/${coverId}`}
            alt=""
            width={1200}
            height={800}
            loading="eager"
          />
          <div className="detail-ambient-scrim" />
        </div>
      )}
      <div className="detail-hero-inner">{children}</div>
    </div>
  );
}
