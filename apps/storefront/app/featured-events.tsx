'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import type { Schemas } from '@eventflow/api-client';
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
    if (element && index >= 0 && index < events.length)
      element.scrollTo({ left: index * element.clientWidth });
  }

  return (
    <section
      className="featured-events"
      aria-label="Ближайшие события"
      data-search-proof={searchProof}
    >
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
              {index > 0 && event.coverId && (
                <img
                  className="featured-cover"
                  src={'/api/v1/covers/' + event.coverId}
                  alt=""
                  width={640}
                  height={400}
                  loading="lazy"
                />
              )}
              <div className="featured-copy">
                <h2 id={`featured-${event.id}`}>{event.title}</h2>
                <p>
                  <time dateTime={event.startsAt}>
                    {formatEventDateTime(event.startsAt, event.timeZone)}
                  </time>
                  <span>{event.city}</span>
                </p>
                <div className="featured-ticket">
                  <Link href={`/events/${event.id}`} aria-describedby={`featured-${event.id}`}>
                    Смотреть событие
                  </Link>
                  <span>от {formatPrice(event.minPriceMinor)}</span>
                </div>
              </div>
            </article>
          </div>
        ))}
      </div>
      {events.length > 1 && (
        <nav className="featured-controls" aria-label="Переключение событий">
          <span aria-live="polite">
            {current + 1} из {events.length}
          </span>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-label="Предыдущее событие"
            aria-disabled={current === 0}
            onClick={() => goTo(current - 1)}
          >
            <span aria-hidden="true">←</span>
          </button>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-label="Следующее событие"
            aria-disabled={current === events.length - 1}
            onClick={() => goTo(current + 1)}
          >
            <span aria-hidden="true">→</span>
          </button>
        </nav>
      )}
    </section>
  );
}
