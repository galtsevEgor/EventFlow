import Link from 'next/link';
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
  return (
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
              width={640}
              height={400}
            />
          )}
          <div className="card-content">
            <h3>{event.title}</h3>
            <p>{event.city}</p>
            {reason && <p className="recommendation-reason">{reason}</p>}
          </div>
        </div>
        <div className="event-stub">
          <time dateTime={event.startsAt}>
            {formatEventDateTime(event.startsAt, event.timeZone)}
          </time>
          <p className="event-price">от {formatPrice(event.minPriceMinor)}</p>
        </div>
      </Link>
    </article>
  );
}
