import Link from 'next/link';
import type { Schemas } from '@eventflow/api-client';
import { pageLink } from './catalog-api';
import { formatDate, formatPrice } from './format';

type Event = Schemas['PublicEventPage']['events'][number];

const dayLabel = new Intl.DateTimeFormat('ru', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

export function AgendaDates({ events }: { events: Event[] }) {
  const dates = [...new Set(events.map((event) => event.localDate))].sort().slice(0, 4);
  if (!dates.length) return null;
  return (
    <nav className="agenda-dates" aria-labelledby="agenda-dates-heading">
      <h2 id="agenda-dates-heading">Ближайшие даты</h2>
      <ul>
        {dates.map((date) => (
          <li key={date}>
            <Link href={pageLink({ from: date, to: date }, 1)}>
              <time dateTime={date}>{dayLabel.format(new Date(date))}</time>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function FeaturedEvent({ event }: { event: Event }) {
  return (
    <article className="featured-event" aria-labelledby="featured-title">
      <div className="featured-copy">
        <h2 id="featured-title">{event.title}</h2>
        <p>
          <time dateTime={event.startsAt}>{formatDate(event.startsAt, event.timeZone)}</time>
          <span>{event.city}</span>
        </p>
        <div className="featured-ticket">
          <Link href={`/events/${event.id}`} aria-describedby="featured-title">
            Смотреть событие
          </Link>
          <span>от {formatPrice(event.minPriceMinor)}</span>
        </div>
      </div>
    </article>
  );
}
