import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import type { Schemas } from '@eventflow/api-client';
import { pageLink } from './catalog-api';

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
      <h2 id="agenda-dates-heading">
        <CalendarDays size={16} strokeWidth={2} aria-hidden="true" />
        Ближайшие даты
      </h2>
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
