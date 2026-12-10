import Link from 'next/link';
import { ArrowUpRight, MapPin } from 'lucide-react';
import type { Schemas } from '@eventflow/api-client';
import { formatEventDateTime, formatPrice } from './format';

export function EventCard({
  event,
  reason,
  analytics = false,
  variant = 0,
}: {
  event: Schemas['PublicEvent'];
  reason?: string;
  analytics?: boolean;
  variant?: number;
}) {
  const indexLabel = `№ ${String(variant + 1).padStart(2, '0')}`;
  return (
    <article
      className={`public-event-card editorial-${variant % 6}`}
      aria-label={event.title}
      data-analytics-event={analytics ? event.id : undefined}
    >
      <Link href={'/events/' + event.id} className="event-link">
        <div className="event-card-top">
          <span className="event-index">{indexLabel}</span>
          <span className="card-city">
            <MapPin size={12} strokeWidth={2.1} aria-hidden="true" />
            {event.city}
          </span>
        </div>
        <div className="event-poster">
          {event.coverId && (
            <img
              src={'/api/v1/covers/' + event.coverId}
              alt=""
              loading={variant < 6 ? 'eager' : 'lazy'}
              width={1200}
              height={800}
            />
          )}
        </div>
        <div className="card-content">
          <h3>{event.title}</h3>
          {reason && <p className="recommendation-reason">{reason}</p>}
          <div className="event-stub">
            <time dateTime={event.startsAt}>
              {formatEventDateTime(event.startsAt, event.timeZone)}
            </time>
            <div className="event-price-row">
              <p className="event-price">от {formatPrice(event.minPriceMinor)}</p>
              <span className="event-go" aria-hidden="true">
                <ArrowUpRight size={15} strokeWidth={2.2} />
              </span>
            </div>
          </div>
        </div>
      </Link>
    </article>
  );
}
