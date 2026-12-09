import Link from 'next/link';
import { ArrowUpRight, MapPin } from 'lucide-react';
import type { Schemas } from '@eventflow/api-client';
import { SpotlightCard } from '@eventflow/ui/motion';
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
  return (
    <SpotlightCard className="event-spotlight-wrap">
      <article
        className="public-event-card"
        aria-label={event.title}
        data-analytics-event={analytics ? event.id : undefined}
      >
        <Link href={'/events/' + event.id} className="event-link">
          <div className={`event-poster poster-${variant % 3}`}>
            {event.coverId && (
              <img
                src={'/api/v1/covers/' + event.coverId}
                alt=""
                loading="lazy"
                width={1200}
                height={800}
              />
            )}
            <div className="card-content">
              <p className="card-city">
                <MapPin size={13} strokeWidth={2} aria-hidden="true" />
                {event.city}
              </p>
              <h3>{event.title}</h3>
              {reason && <p className="recommendation-reason">{reason}</p>}
            </div>
          </div>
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
        </Link>
      </article>
    </SpotlightCard>
  );
}
