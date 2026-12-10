import Link from 'next/link';
import type { Schemas } from '@eventflow/api-client';
import { formatPrice } from '../format';

type EventItem = Schemas['PublicEventPage']['events'][number];

const shortDate = new Intl.DateTimeFormat('ru', {
  day: '2-digit',
  month: 'short',
  timeZone: 'UTC',
});

function formatShortDate(iso: string) {
  return shortDate.format(new Date(iso)).replace('.', '').toUpperCase();
}

export function EventMarquee({ events }: { events: EventItem[] }) {
  if (!events.length) return null;
  const items = events.slice(0, 8);
  return (
    <div className="event-marquee" aria-label="Ближайшие анонсы">
      <div className="event-marquee-track">
        {[0, 1].map((pass) => (
          <div className="event-marquee-group" key={pass} aria-hidden={pass === 1 || undefined}>
            {items.map((event) => (
              <Link
                key={`${pass}-${event.id}`}
                href={`/events/${event.id}`}
                tabIndex={pass === 1 ? -1 : undefined}
                className="event-marquee-item"
              >
                <span className="marquee-date">{formatShortDate(event.startsAt)}</span>
                <span className="marquee-title">{event.title}</span>
                <span className="marquee-price">от {formatPrice(event.minPriceMinor)}</span>
                <span className="marquee-diamond" aria-hidden="true">
                  ◆
                </span>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
