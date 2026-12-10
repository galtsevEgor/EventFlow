'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { ArrowRight, Calendar, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import type { Schemas } from '@eventflow/api-client';
import { MagneticButton } from '@eventflow/ui/motion';
import { formatEventDateTime, formatPrice } from './format';
import './catalog.css';

export function FeaturedEvents({
  events,
  searchProof,
}: {
  events: Schemas['PublicEventPage']['events'];
  searchProof: string | undefined;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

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
      <span className="featured-stamp" aria-hidden="true">
        СЕЗОН · LIVE
      </span>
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
                  <div className="featured-photo-wrap">
                    <img
                      className="featured-cover"
                      src={'/api/v1/covers/' + event.coverId}
                      alt=""
                      width={1200}
                      height={800}
                      loading="eager"
                      fetchPriority={index === 0 ? 'high' : undefined}
                    />
                  </div>
                )}
                <div className="featured-copy">
                  <p className="featured-meta">
                    <span>
                      <Calendar size={13} strokeWidth={2} aria-hidden="true" />
                      <time dateTime={event.startsAt}>
                        {formatEventDateTime(event.startsAt, event.timeZone)}
                      </time>
                    </span>
                    <span>
                      <MapPin size={13} strokeWidth={2} aria-hidden="true" />
                      {event.city}
                    </span>
                  </p>
                  <div className="featured-bottom-row">
                    <h2 id={`featured-${event.id}`}>{event.title}</h2>
                    <div className="featured-ticket">
                      <MagneticButton strength={0.12}>
                        <Link
                          href={`/events/${event.id}`}
                          aria-describedby={`featured-${event.id}`}
                        >
                          Смотреть событие
                          <ArrowRight size={15} strokeWidth={2.3} aria-hidden="true" />
                        </Link>
                      </MagneticButton>
                      <span className="featured-price-chip">
                        от {formatPrice(event.minPriceMinor)}
                      </span>
                    </div>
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
            disabled={current === 0}
            aria-disabled={current === 0}
            onClick={() => goTo(current - 1)}
          >
            <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-label="Следующее событие"
            disabled={current >= events.length - 1}
            aria-disabled={current >= events.length - 1}
            onClick={() => goTo(current + 1)}
          >
            <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </nav>
      )}
    </section>
  );
}
