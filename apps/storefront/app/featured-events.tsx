'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Calendar, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import type { Schemas } from '@eventflow/api-client';
import { MagneticButton } from '@eventflow/ui/motion';
import type { SpotlightMood } from './demo/data';
import { formatEventDateTime, formatPrice } from './format';
import './catalog.css';

const SLIDE_MOODS: SpotlightMood[] = ['amber', 'crimson', 'amber', 'emerald'];

export function FeaturedEvents({
  events,
  searchProof,
}: {
  events: Schemas['PublicEventPage']['events'];
  searchProof: string | undefined;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const mood = SLIDE_MOODS[current % SLIDE_MOODS.length] ?? 'amber';
    window.dispatchEvent(new CustomEvent('ef:spotlight-mood', { detail: mood }));
  }, [current]);

  function goTo(index: number) {
    const element = track.current;
    if (element && index >= 0 && index < events.length) {
      element.scrollTo({ left: index * element.clientWidth });
      setCurrent(index);
    }
  }

  return (
    <section
      className="featured-events"
      aria-label="Ближайшие события"
      data-search-proof={searchProof}
    >
      <div className="featured-frame">
        <div
          className="featured-track"
          ref={track}
          onScroll={(event) => {
            const { scrollLeft, clientWidth } = event.currentTarget;
            if (clientWidth) setCurrent(Math.round(scrollLeft / clientWidth));
          }}
        >
          {events.map((event, index) => (
            <div className="featured-slide" key={event.id}>
              <article
                className="featured-event"
                data-analytics-event={event.id}
                aria-labelledby={`featured-${event.id}`}
              >
                {event.coverId && (
                  <img
                    className="featured-cover"
                    src={'/api/v1/covers/' + event.coverId}
                    alt=""
                    width={1200}
                    height={800}
                    loading="eager"
                    fetchPriority={index === 0 ? 'high' : undefined}
                  />
                )}
                <div className="featured-copy">
                  <p className="featured-meta">
                    <span>
                      <Calendar size={14} strokeWidth={2} aria-hidden="true" />
                      <time dateTime={event.startsAt}>
                        {formatEventDateTime(event.startsAt, event.timeZone)}
                      </time>
                    </span>
                    <span>
                      <MapPin size={14} strokeWidth={2} aria-hidden="true" />
                      {event.city}
                    </span>
                  </p>
                  <h2 id={`featured-${event.id}`}>{event.title}</h2>
                  <div className="featured-ticket">
                    <MagneticButton strength={0.14}>
                      <Link href={`/events/${event.id}`} aria-describedby={`featured-${event.id}`}>
                        Смотреть событие
                        <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
                      </Link>
                    </MagneticButton>
                    <span>от {formatPrice(event.minPriceMinor)}</span>
                  </div>
                </div>
              </article>
            </div>
          ))}
        </div>
      </div>
      {events.length > 1 && (
        <nav className="featured-controls" aria-label="Переключение событий">
          <div className="featured-pips" aria-hidden="true">
            {events.map((ev, idx) => (
              <button
                key={ev.id}
                type="button"
                tabIndex={-1}
                className={idx === current ? 'featured-pip active' : 'featured-pip'}
                onClick={() => goTo(idx)}
              />
            ))}
          </div>
          <span aria-live="polite" className="featured-counter">
            {current + 1} из {events.length}
          </span>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-label="Предыдущее событие"
            aria-disabled={current === 0}
            onClick={() => goTo(current - 1)}
          >
            <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-label="Следующее событие"
            aria-disabled={current === events.length - 1}
            onClick={() => goTo(current + 1)}
          >
            <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </nav>
      )}
    </section>
  );
}
