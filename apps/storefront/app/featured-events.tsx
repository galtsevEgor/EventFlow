'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Calendar, ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import type { Schemas } from '@eventflow/api-client';
import { MagneticButton } from '@eventflow/ui/motion';
import { PosterStage3D } from './components/poster-3d';
import { formatEventDateTime, formatPrice } from './format';
import './catalog.css';

export function FeaturedEvents({
  events,
  searchProof,
}: {
  events: Schemas['PublicEventPage']['events'];
  searchProof: string | undefined;
}) {
  const [current, setCurrent] = useState(0);
  const active = events[current] ?? events[0];
  if (!active) return null;

  const next1 = events.length > 1 ? events[(current + 1) % events.length] : undefined;
  const next2 = events.length > 2 ? events[(current + 2) % events.length] : undefined;

  function goTo(index: number) {
    if (index >= 0 && index < events.length) {
      setCurrent(index);
    }
  }

  return (
    <section
      className="featured-events"
      aria-label="Ближайшие события"
      data-search-proof={searchProof}
    >
      <PosterStage3D
        covers={events.map((item) => ({ id: item.id, coverId: item.coverId }))}
        activeId={active.id}
      >
        <article
          className="featured-event"
          data-analytics-event={active.id}
          aria-labelledby={`featured-${active.id}`}
        >
          <div className="featured-copy">
            <span className="featured-eyebrow">Главное событие</span>
            <h2 id={`featured-${active.id}`}>{active.title}</h2>
            <p className="featured-excerpt">{active.description}</p>
            <p className="featured-meta">
              <span>
                <Calendar size={14} strokeWidth={1.9} aria-hidden="true" />
                <time dateTime={active.startsAt}>
                  {formatEventDateTime(active.startsAt, active.timeZone)}
                </time>
              </span>
              <span>
                <MapPin size={14} strokeWidth={1.9} aria-hidden="true" />
                {active.city}
              </span>
            </p>
            <div className="featured-ticket">
              <MagneticButton strength={0.12}>
                <Link href={`/events/${active.id}`} aria-describedby={`featured-${active.id}`}>
                  Смотреть событие
                  <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
                </Link>
              </MagneticButton>
              <span className="featured-price-chip">от {formatPrice(active.minPriceMinor)}</span>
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
                  <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ef-button ef-button--secondary"
                  aria-label="Следующее событие"
                  disabled={current >= events.length - 1}
                  aria-disabled={current >= events.length - 1}
                  onClick={() => goTo(current + 1)}
                >
                  <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
                </button>
              </nav>
            )}
          </div>
          <div className="featured-deck-scene">
            <div className="featured-deck-3d">
              {next2 && next2.coverId && (
                <div className="poster-plane poster-plane--back2" aria-hidden="true">
                  <img
                    className="featured-cover"
                    src={`/api/v1/covers/${next2.coverId}`}
                    alt=""
                    width={1200}
                    height={800}
                    loading="eager"
                  />
                </div>
              )}
              {next1 && next1.coverId && (
                <button
                  type="button"
                  className="poster-plane poster-plane--back1"
                  aria-label={`Показать событие: ${next1.title}`}
                  onClick={() => goTo((current + 1) % events.length)}
                >
                  <img
                    className="featured-cover"
                    src={`/api/v1/covers/${next1.coverId}`}
                    alt=""
                    width={1200}
                    height={800}
                    loading="eager"
                  />
                </button>
              )}
              <div className="poster-plane poster-plane--front">
                {active.coverId && (
                  <img
                    className="featured-cover"
                    src={`/api/v1/covers/${active.coverId}`}
                    alt=""
                    width={1200}
                    height={800}
                    loading="eager"
                    fetchPriority="high"
                  />
                )}
                <div className="poster-glare" aria-hidden="true" />
                <span className="poster-float-chip">
                  {active.city} · от {formatPrice(active.minPriceMinor)}
                </span>
              </div>
            </div>
          </div>
        </article>
      </PosterStage3D>
    </section>
  );
}
