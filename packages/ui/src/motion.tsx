'use client';

import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';

export const SPRING_TACTILE = { stiffness: 360, damping: 28, mass: 0.6 } as const;
export const SPRING_STAGE = { stiffness: 260, damping: 28, mass: 0.85 } as const;
export const SPRING_TILT = { stiffness: 220, damping: 24, mass: 0.7 } as const;
const EASE_OUT = [0.22, 1, 0.36, 1] as const;

function usePointerRectTracker<T extends HTMLElement>(
  reduced: boolean | null,
  onMove: (node: T, rect: DOMRect, clientX: number, clientY: number) => void,
  onLeave?: () => void,
) {
  const ref = useRef<T>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const rafRef = useRef<number | null>(null);
  const coordsRef = useRef<{ x: number; y: number } | null>(null);
  const onMoveRef = useRef(onMove);
  const onLeaveRef = useRef(onLeave);

  useEffect(() => {
    onMoveRef.current = onMove;
    onLeaveRef.current = onLeave;
  });

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      rectRef.current = node.getBoundingClientRect();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  function handlePointerEnter(event: PointerEvent<T>) {
    if (reduced || event.pointerType !== 'mouse') return;
    const node = ref.current;
    if (!node) return;
    rectRef.current = node.getBoundingClientRect();
  }

  function handlePointerMove(event: PointerEvent<T>) {
    if (reduced || event.pointerType !== 'mouse') return;
    coordsRef.current = { x: event.clientX, y: event.clientY };
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const node = ref.current;
      const coords = coordsRef.current;
      if (!node || !coords) return;
      const rect = rectRef.current ?? (rectRef.current = node.getBoundingClientRect());
      onMoveRef.current(node, rect, coords.x, coords.y);
    });
  }

  function handlePointerLeave() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    coordsRef.current = null;
    rectRef.current = null;
    onLeaveRef.current?.();
  }

  return { ref, handlePointerEnter, handlePointerMove, handlePointerLeave };
}

function useScrollReveal<T extends HTMLElement>(reduced: boolean | null) {
  const ref = useRef<T>(null);
  const [phase, setPhase] = useState<'hidden' | 'visible'>('visible');

  useEffect(() => {
    if (reduced) {
      setPhase('visible');
      return;
    }
    const node = ref.current;
    if (!node || typeof window === 'undefined') return;
    const checkVisible = () => node.getBoundingClientRect().top <= window.innerHeight + 48;
    if (checkVisible() || typeof IntersectionObserver === 'undefined') {
      setPhase('visible');
      return;
    }
    setPhase('hidden');
    let rafId: number | null = null;
    let observer: IntersectionObserver | null = null;
    const reveal = () => {
      setPhase('visible');
      observer?.disconnect();
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (checkVisible()) reveal();
      });
    };
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight + 48) {
            reveal();
            break;
          }
        }
      },
      { rootMargin: '48px 0px 48px 0px', threshold: 0 },
    );
    observer.observe(node);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [reduced]);

  return { ref, phase: reduced ? 'visible' : phase };
}

export function SpotlightCard({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const { ref, handlePointerEnter, handlePointerMove, handlePointerLeave } =
    usePointerRectTracker<HTMLDivElement>(reduced, (node, rect, clientX, clientY) => {
      node.style.setProperty('--ef-mx', `${clientX - rect.left}px`);
      node.style.setProperty('--ef-my', `${clientY - rect.top}px`);
    });

  return (
    <div
      ref={ref}
      className={`ef-spotlight ${className}`.trim()}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {children}
    </div>
  );
}

export function MagneticButton({
  children,
  className = '',
  strength = 0.2,
}: {
  children: ReactNode;
  className?: string;
  strength?: number;
}) {
  const reduced = useReducedMotion();
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, SPRING_TACTILE);
  const y = useSpring(rawY, SPRING_TACTILE);

  const { ref, handlePointerEnter, handlePointerMove, handlePointerLeave } =
    usePointerRectTracker<HTMLDivElement>(
      reduced,
      (_node, rect, clientX, clientY) => {
        const dx = Math.max(-7, Math.min(7, (clientX - rect.left - rect.width / 2) * strength));
        const dy = Math.max(-6, Math.min(6, (clientY - rect.top - rect.height / 2) * strength));
        rawX.set(dx);
        rawY.set(dy);
      },
      () => {
        rawX.set(0);
        rawY.set(0);
      },
    );

  return (
    <motion.div
      ref={ref}
      className={`ef-magnetic ${className}`.trim()}
      {...(reduced ? {} : { style: { x, y } })}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {children}
    </motion.div>
  );
}

export function Reveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduced = useReducedMotion();
  const { ref, phase } = useScrollReveal<HTMLDivElement>(reduced);
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={false}
      animate={phase}
      variants={{
        hidden: { opacity: 0, y: 16, transition: { duration: 0 } },
        visible: {
          opacity: 1,
          y: 0,
          transition: reduced ? { duration: 0 } : { duration: 0.42, delay, ease: EASE_OUT },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerGroup({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const { ref, phase } = useScrollReveal<HTMLDivElement>(reduced);
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={false}
      animate={phase}
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: reduced ? 0 : 0.06,
          },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      variants={
        reduced
          ? {
              hidden: { opacity: 1, y: 0 },
              visible: { opacity: 1, y: 0, transition: { duration: 0 } },
            }
          : {
              hidden: { opacity: 0, y: 18, transition: { duration: 0 } },
              visible: {
                opacity: 1,
                y: 0,
                transition: { duration: 0.42, ease: EASE_OUT },
              },
            }
      }
    >
      {children}
    </motion.div>
  );
}

function parseNumericValue(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.,-]/g, '');
  if (!cleaned || !/\d/.test(cleaned)) return null;
  const normalized =
    /,\d{1,2}$/.test(cleaned) && !cleaned.includes('.')
      ? cleaned.replace(',', '.')
      : cleaned.replace(/,/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function detectRollDirection(prevValue: string, nextValue: string): 1 | -1 | null {
  const prevNum = parseNumericValue(prevValue);
  const nextNum = parseNumericValue(nextValue);
  if (prevNum === null || nextNum === null || prevNum === nextNum) return null;
  return nextNum > prevNum ? 1 : -1;
}

const rollingVariants = {
  enter: (dir: 1 | -1) => ({ y: dir * 10, opacity: 0 }),
  center: { y: 0, opacity: 1 },
  exit: (dir: 1 | -1) => ({ y: dir * -10, opacity: 0 }),
};

export function RollingNumber({
  value,
  className = '',
  direction,
}: {
  value: string;
  className?: string;
  direction?: (1 | -1) | undefined;
}) {
  const reduced = useReducedMotion();
  const [track, setTrack] = useState<{ value: string; dir: 1 | -1 }>({
    value,
    dir: direction ?? 1,
  });

  if (track.value !== value) {
    const detected = detectRollDirection(track.value, value);
    setTrack({ value, dir: direction ?? detected ?? track.dir });
  }

  const activeDir = direction ?? track.dir;

  return (
    <span className={`ef-rolling-number ${className}`.trim()}>
      <AnimatePresence mode="popLayout" initial={false} custom={activeDir}>
        <motion.span
          key={value}
          custom={activeDir}
          {...(reduced ? {} : { variants: rollingVariants })}
          initial={reduced ? false : 'enter'}
          animate={reduced ? { opacity: 1, y: 0 } : 'center'}
          {...(reduced ? {} : { exit: 'exit' })}
          transition={reduced ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
          style={{ display: 'inline-block' }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
