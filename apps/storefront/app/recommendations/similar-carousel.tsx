'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { RecommendationPage } from '@eventflow/event-contracts';
import { Reveal, StaggerGroup, StaggerItem } from '@eventflow/ui/motion';
import { EventCard } from '../event-card';
import { recommendationReasons } from './cards';

const SPRING_TACTILE = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.55 };
const DRAG_THRESHOLD_PX = 6;

function CarouselArrowButton({
  label,
  disabled,
  reduced,
  onClick,
  icon,
}: {
  label: string;
  disabled: boolean;
  reduced: boolean | null;
  onClick: () => void;
  icon: ReactNode;
}) {
  return (
    <motion.button
      type="button"
      className="similar-arrow-btn"
      aria-label={label}
      disabled={disabled}
      {...(reduced || disabled
        ? {}
        : {
            whileHover: { scale: 1.05 },
            whileTap: { scale: 0.94 },
          })}
      transition={SPRING_TACTILE}
      onClick={onClick}
    >
      {icon}
    </motion.button>
  );
}

export function SimilarCarousel({
  heading,
  degradedMessage,
  items,
}: {
  heading: string;
  degradedMessage?: string | undefined;
  items: RecommendationPage['items'];
}) {
  const reduced = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startScroll: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startScroll: 0,
    moved: false,
  });
  const [dragging, setDragging] = useState(false);
  const [edges, setEdges] = useState({ atStart: true, atEnd: false });

  const useCarousel = items.length > 3;

  const updateEdges = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setEdges({
      atStart: el.scrollLeft <= 4,
      atEnd: el.scrollLeft >= maxScroll - 4,
    });
  }, []);

  useEffect(() => {
    if (!useCarousel) return;
    const el = trackRef.current;
    if (!el) return;
    updateEdges();
    const observer = new ResizeObserver(updateEdges);
    observer.observe(el);
    return () => observer.disconnect();
  }, [useCarousel, items.length, updateEdges]);

  function scrollByStep(direction: -1 | 1) {
    const el = trackRef.current;
    if (!el) return;
    const firstSlide = el.firstElementChild as HTMLElement | null;
    const step = firstSlide ? firstSlide.offsetWidth + 20 : Math.max(280, el.clientWidth * 0.72);
    el.scrollBy({
      left: direction * step,
      behavior: reduced ? 'auto' : 'smooth',
    });
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const el = trackRef.current;
    if (!el) return;
    dragRef.current = {
      active: true,
      startX: event.clientX,
      startScroll: el.scrollLeft,
      moved: false,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragRef.current.active) return;
    const el = trackRef.current;
    if (!el) return;
    const delta = event.clientX - dragRef.current.startX;
    if (Math.abs(delta) > DRAG_THRESHOLD_PX && !dragRef.current.moved) {
      dragRef.current.moved = true;
      setDragging(true);
    }
    if (dragRef.current.moved) {
      el.scrollLeft = dragRef.current.startScroll - delta;
    }
  }

  function endDrag() {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);
    // Clear moved flag right after any synchronous click event fires.
    setTimeout(() => {
      dragRef.current.moved = false;
    }, 0);
  }

  function handleClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (dragRef.current.moved) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!useCarousel) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      scrollByStep(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      scrollByStep(-1);
    }
  }

  return (
    <section
      aria-label="Рекомендации мероприятий"
      className="recommendations-section"
      onKeyDown={handleKeyDown}
    >
      <div className="similar-header">
        <div>
          <h2>{heading}</h2>
          {degradedMessage && <p className="muted similar-degraded">{degradedMessage}</p>}
        </div>
        {useCarousel && (
          <div className="similar-controls" role="group" aria-label="Прокрутка похожих мероприятий">
            <CarouselArrowButton
              label="Предыдущие мероприятия"
              disabled={edges.atStart}
              reduced={reduced}
              onClick={() => scrollByStep(-1)}
              icon={<ChevronLeft size={18} strokeWidth={2} aria-hidden="true" />}
            />
            <CarouselArrowButton
              label="Следующие мероприятия"
              disabled={edges.atEnd}
              reduced={reduced}
              onClick={() => scrollByStep(1)}
              icon={<ChevronRight size={18} strokeWidth={2} aria-hidden="true" />}
            />
          </div>
        )}
      </div>
      {useCarousel ? (
        <div
          className="similar-carousel-viewport"
          data-at-start={edges.atStart ? 'true' : 'false'}
          data-at-end={edges.atEnd ? 'true' : 'false'}
        >
          <div
            ref={trackRef}
            className="similar-carousel-track"
            data-dragging={dragging ? 'true' : undefined}
            role="region"
            aria-label="Карусель похожих мероприятий"
            tabIndex={0}
            onScroll={updateEdges}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerLeave={endDrag}
            onClickCapture={handleClickCapture}
          >
            {items.map(({ event, reason }) => (
              <div className="similar-carousel-slide" key={event.id}>
                <EventCard event={event} reason={recommendationReasons[reason]} />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <Reveal>
          <StaggerGroup className="recommendations-grid recommendations-grid--three">
            {items.map(({ event, reason }) => (
              <StaggerItem key={event.id} className="event-grid-item">
                <EventCard event={event} reason={recommendationReasons[reason]} />
              </StaggerItem>
            ))}
          </StaggerGroup>
        </Reveal>
      )}
    </section>
  );
}
