import Link from 'next/link';
import { ArrowUpRight, MapPin } from 'lucide-react';
import type { Schemas } from '@eventflow/api-client';
import { PosterTilt } from './components/poster-3d';
import { formatEventDateTime, formatPrice } from './format';

export function EventCard({
  event,
  reason,
  analytics = false,
  featured = false,
}: {
  event: Schemas['PublicEvent'];
  reason?: string;
  analytics?: boolean;
  featured?: boolean;
}) {
  return (
    <article
      className={featured ? 'public-event-card public-event-card--lead' : 'public-event-card'}
      aria-label={event.title}
      data-analytics-event={analytics ? event.id : undefined}
    >
      <Link href={'/events/' + event.id} className="event-link">
        <PosterTilt maxDeg={3.5} className="event-poster">
          {event.coverId && (
            <img
              src={'/api/v1/covers/' + event.coverId}
              alt=""
              loading="eager"
              width={1200}
              height={800}
            />
          )}
          <span className="card-city-pill">
            <MapPin size={12} strokeWidth={2} aria-hidden="true" />
            {event.city}
          </span>
        </PosterTilt>
        <div className="card-content">
          <div className="card-head">
            <time className="card-date" dateTime={event.startsAt}>
              {formatEventDateTime(event.startsAt, event.timeZone)}
            </time>
            <h3>{event.title}</h3>
            {featured && event.description && <p className="card-excerpt">{event.description}</p>}
            {reason && <p className="recommendation-reason">{reason}</p>}
          </div>
          <div className="event-stub">
            <div className="event-price-row">
              <p className="event-price">от {formatPrice(event.minPriceMinor)}</p>
              <span className="event-go" aria-hidden="true">
                <ArrowUpRight size={15} strokeWidth={2} />
              </span>
            </div>
          </div>
        </div>
      </Link>
    </article>
  );
}
