'use client';

import Link from 'next/link';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { ArrowRight, Calendar, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import { AnimatePresence, motion, useIsPresent, useMotionValue, type Variants } from 'motion/react';
import type { Schemas } from '@eventflow/api-client';
import { SPRING_STAGE, SPRING_TACTILE } from '@eventflow/ui/motion';
import { PosterStage3D } from './components/poster-3d';
import { useReducedMotion } from './components/use-reduced-motion';
import {
  formatCapacity,
  formatPrice,
  formatPublicEventDateTime,
  formatShortEventDate,
} from './format';
import './catalog.css';

const AUTO_ADVANCE_MS = 7_000;
const poses = [
  { x: '0%', y: '0%', z: 0, rotateY: 0, rotateZ: 0, scale: 1, opacity: 1 },
  { x: '10%', y: '-1%', z: -45, rotateY: -3, rotateZ: 3, scale: 0.96, opacity: 0.94 },
  { x: '18%', y: '-3%', z: -90, rotateY: -5, rotateZ: 5, scale: 0.91, opacity: 0.8 },
  { x: '25%', y: '-5%', z: -135, rotateY: -8, rotateZ: 7, scale: 0.86, opacity: 0.64 },
];

const copyVariants: Variants = {
  enter: { transition: { staggerChildren: 0.045 } },
  exit: { opacity: 0, transition: { duration: 0.12 } },
};

const copyItem: Variants = {
  initial: (reduced: boolean) => ({ opacity: 0, y: reduced ? 0 : 7 }),
  enter: (reduced: boolean) => ({
    opacity: 1,
    y: 0,
    transition: { duration: reduced ? 0.14 : 0.22, ease: 'easeOut' },
  }),
};

type PublicEvent = Schemas['PublicEvent'];

function FeaturedCopy({ event, reduced }: { event: PublicEvent; reduced: boolean }) {
  const present = useIsPresent();
  return (
    <motion.div
      className="featured-slide-copy"
      variants={copyVariants}
      initial="initial"
      animate="enter"
      exit="exit"
      inert={!present}
    >
      <motion.div className="featured-eyebrow-row" custom={reduced} variants={copyItem}>
        <span className="featured-capacity">{formatCapacity(event.capacity)}</span>
      </motion.div>
      <motion.h2 custom={reduced} variants={copyItem}>
        {event.title}
      </motion.h2>
      <motion.div custom={reduced} variants={copyItem}>
        <p className="featured-excerpt">{event.description}</p>
        <p className="featured-meta">
          <span>
            <Calendar size={14} aria-hidden="true" />
            <time dateTime={event.startsAt}>
              {formatPublicEventDateTime(event.startsAt, event.timeZone)}
            </time>
          </span>
          <span>
            <MapPin size={14} aria-hidden="true" />
            {event.city}, {event.address}
          </span>
        </p>
      </motion.div>
      <motion.div className="featured-ticket" custom={reduced} variants={copyItem}>
        <Link className="featured-cta-primary" href={`/events/${event.id}#booking`}>
          Выбрать места <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
        </Link>
        <Link className="featured-cta-secondary" href={`/events/${event.id}`}>
          Подробнее
        </Link>
        <span className="featured-price-chip">
          от {formatPrice(event.minPriceMinor, event.currency)}
        </span>
      </motion.div>
    </motion.div>
  );
}

export function FeaturedEvents({
  events,
  searchProof,
}: {
  events: PublicEvent[];
  searchProof: string | undefined;
}) {
  const [slide, setSlide] = useState({ index: 0, previous: 0, direction: 1 });
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [visible, setVisible] = useState(false);
  const [foreground, setForeground] = useState(false);
  const reduced = useReducedMotion();
  const region = useRef<HTMLElement>(null);
  const dragEndedAt = useRef(-Infinity);
  const progress = useMotionValue(0);
  const count = Math.min(events.length, poses.length);
  const index = count ? slide.index % count : 0;
  const active = events[index];
  const paused = reduced || hovered || focused || dragging || !visible || !foreground;
  const posters = reduced ? [active] : events.slice(0, count);

  useEffect(() => {
    const element = region.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(Boolean(entry?.isIntersecting)),
    );
    observer.observe(element);
    function updateVisibility() {
      setForeground(document.visibilityState === 'visible');
    }
    updateVisibility();
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);

  useEffect(() => {
    if (paused || count <= 1) return;
    let previous = performance.now();
    let frame = requestAnimationFrame(tick);
    function tick(now: number) {
      if (document.visibilityState !== 'visible') return;
      const next = progress.get() + (now - previous) / AUTO_ADVANCE_MS;
      if (next >= 1) {
        progress.set(0);
        setSlide((current) => ({
          index: (current.index + 1) % count,
          previous: current.index % count,
          direction: 1,
        }));
        return;
      }
      progress.set(next);
      previous = now;
      frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [count, paused, progress, slide]);

  if (!active) return null;

  function goTo(target: number, direction: number) {
    progress.set(0);
    setSlide((current) => ({
      index: (target + count) % count,
      previous: current.index % count,
      direction,
    }));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (count <= 1 || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey)
      return;
    if (
      event.target instanceof Element &&
      event.target.closest('a,input,select,textarea,[contenteditable]')
    )
      return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    goTo(index + direction, direction);
  }

  return (
    <section
      ref={region}
      className="featured-events"
      aria-label="Ближайшие события"
      aria-roledescription="carousel"
      tabIndex={0}
      data-search-proof={searchProof}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      onKeyDown={handleKeyDown}
    >
      <PosterStage3D>
        <article
          className="featured-event"
          data-analytics-event={active.id}
          aria-label={active.title}
        >
          <div className="featured-copy">
            <AnimatePresence mode="wait" initial={false}>
              <FeaturedCopy key={active.id} event={active} reduced={reduced} />
            </AnimatePresence>
            {count > 1 && (
              <nav className="featured-controls" aria-label="Навигация по главным событиям">
                <span aria-live={paused ? 'polite' : 'off'} className="featured-counter">
                  {index + 1} из {count}
                  <span className="sr-only">. {active.title}</span>
                </span>
                <div className="featured-arrows">
                  <button
                    type="button"
                    className="featured-arrow-btn"
                    aria-label="Предыдущее событие"
                    onClick={() => goTo(index - 1, -1)}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="featured-arrow-btn"
                    aria-label="Следующее событие"
                    onClick={() => goTo(index + 1, 1)}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </nav>
            )}
          </div>
          <div className="featured-deck-scene">
            <motion.div
              className="featured-deck-drag"
              drag={!reduced && count > 1 ? 'x' : false}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.24}
              dragMomentum={false}
              onDragStart={() => setDragging(true)}
              onDragEnd={(_, { offset, velocity }) => {
                dragEndedAt.current = performance.now();
                setDragging(false);
                const movement =
                  Math.abs(offset.x) > 50 ? offset.x : Math.abs(velocity.x) > 500 ? velocity.x : 0;
                if (movement) {
                  const direction = movement < 0 ? 1 : -1;
                  goTo(index + direction, direction);
                }
              }}
            >
              <div className="featured-deck-3d">
                <AnimatePresence mode="popLayout" custom={slide.direction} initial={false}>
                  {posters.map((event, position) => {
                    if (!event) return null;
                    const depth = reduced ? 0 : (position - index + count) % count;
                    const front = depth === 0;
                    const pose = poses[depth]!;
                    const shufflingOut = !reduced && position === slide.previous && !front;
                    const priority = front && slide.index === 0 && slide.previous === 0;
                    return (
                      <motion.div
                        className={`poster-plane${front ? ' poster-plane--front' : ''}`}
                        key={event.id}
                        initial={{ opacity: 0 }}
                        animate={
                          reduced
                            ? { opacity: 1 }
                            : shufflingOut
                              ? {
                                  ...pose,
                                  x: ['0%', `${-slide.direction * 24}%`, pose.x],
                                  rotateZ: [0, -slide.direction * 9, pose.rotateZ],
                                  z: [0, 35, pose.z],
                                }
                              : pose
                        }
                        exit="exit"
                        variants={{
                          exit: (direction: number) =>
                            reduced
                              ? { opacity: 0 }
                              : { opacity: 0, x: `${-direction * 24}%`, rotateZ: -direction * 9 },
                        }}
                        transition={
                          reduced
                            ? { duration: 0.2 }
                            : shufflingOut
                              ? { duration: 0.46, times: [0, 0.34, 1], ease: 'easeInOut' }
                              : { type: 'spring', ...SPRING_STAGE }
                        }
                        style={{ zIndex: count - depth }}
                      >
                        {event.coverId ? (
                          <img
                            className="featured-cover"
                            src={`/api/v1/covers/${event.coverId}`}
                            alt=""
                            width={1200}
                            height={800}
                            loading={priority ? 'eager' : 'lazy'}
                            fetchPriority={priority ? 'high' : undefined}
                            decoding={priority ? 'auto' : 'async'}
                            draggable={false}
                          />
                        ) : (
                          <div className="poster-fallback" aria-hidden="true">
                            <span>{event.title}</span>
                          </div>
                        )}
                        {front && <div className="poster-glare" aria-hidden="true" />}
                        {!front && (
                          <button
                            type="button"
                            className="poster-plane-select"
                            aria-label={`Показать событие: ${event.title}`}
                            onClick={(click) => {
                              if (click.detail && performance.now() - dragEndedAt.current < 180)
                                return;
                              if (!click.detail) region.current?.focus({ preventScroll: true });
                              goTo(position, 1);
                            }}
                          />
                        )}
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            </motion.div>
          </div>
        </article>
        {count > 1 && (
          <div className="featured-rail" role="group" aria-label="Выбор главного события">
            {events.slice(0, count).map((event, position) => {
              const selected = position === index;
              return (
                <button
                  key={event.id}
                  type="button"
                  className={`featured-rail-tab${selected ? ' is-active' : ''}`}
                  aria-pressed={selected}
                  onClick={() => goTo(position, position < index ? -1 : 1)}
                >
                  <span className="featured-rail-meta">
                    {formatShortEventDate(event.startsAt, event.timeZone)}
                  </span>
                  <span className="featured-rail-title">{event.title}</span>
                  {selected && !reduced && (
                    <motion.span
                      className="featured-rail-progress"
                      style={{ scaleX: progress }}
                      aria-hidden="true"
                    />
                  )}
                  {selected && (
                    <motion.span
                      className="featured-rail-indicator"
                      {...(!reduced && { layoutId: 'featured-rail-selection' })}
                      transition={{ type: 'spring', ...SPRING_TACTILE }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </PosterStage3D>
    </section>
  );
}
