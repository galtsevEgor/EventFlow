'use client';

import Link from 'next/link';
import { ArrowUpRight, MapPin } from 'lucide-react';
import { motion } from 'motion/react';
import type { Schemas } from '@eventflow/api-client';
import { PosterTilt } from './components/poster-3d';
import { useReducedMotion } from './components/use-reduced-motion';
import { formatPrice, formatPublicEventDateTime } from './format';

export function EventCard({
  event,
  reason,
  analytics = false,
}: {
  event: Schemas['PublicEvent'];
  reason?: string;
  analytics?: boolean;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.article
      className="public-event-card"
      aria-label={event.title}
      data-analytics-event={analytics ? event.id : undefined}
      layout={reduced ? false : 'position'}
      initial={reduced ? false : { opacity: 0.88, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      <Link href={'/events/' + event.id} className="event-link">
        <PosterTilt maxDeg={3.5} className="event-poster">
          {event.coverId ? (
            <img
              src={'/api/v1/covers/' + event.coverId}
              alt=""
              loading="lazy"
              decoding="async"
              width={1200}
              height={800}
            />
          ) : (
            <div className="poster-fallback" aria-hidden="true">
              <span>{event.title}</span>
            </div>
          )}
          <span className="card-city-pill">
            <MapPin size={12} strokeWidth={2} aria-hidden="true" />
            {event.city}
          </span>
        </PosterTilt>
        <div className="card-content">
          <div className="card-head">
            <time className="card-date" dateTime={event.startsAt}>
              {formatPublicEventDateTime(event.startsAt, event.timeZone)}
            </time>
            <h3>{event.title}</h3>
            {reason && <p className="recommendation-reason">{reason}</p>}
          </div>
          <div className="event-stub">
            <div className="event-price-row">
              <p className="event-price">от {formatPrice(event.minPriceMinor, event.currency)}</p>
              <span className="event-go" aria-hidden="true">
                <ArrowUpRight size={15} strokeWidth={2} />
              </span>
            </div>
          </div>
        </div>
      </Link>
    </motion.article>
  );
}
