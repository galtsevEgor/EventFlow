import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ArrowDownRight, ArrowLeft, Calendar, Clock, MapPin } from 'lucide-react';
import { MagneticButton } from '@eventflow/ui/motion';
import { getEvent } from '../../catalog-api';
import { DetailBackdrop3D, PosterTilt } from '../../components/poster-3d';
import { formatEventDateTime } from '../../format';
import { SalePanel } from '../../sale-panel';
import { SimilarEvents } from '../../recommendations/similar';
import { FavoriteButton } from '../../recommendations/favorite';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const event = await getEvent((await params).id);
  return {
    title: `${event.title} — EventFlow`,
    description: event.description.slice(0, 160),
    alternates: { canonical: `/events/${event.id}` },
    openGraph: {
      title: event.title,
      description: event.description.slice(0, 160),
      type: 'website',
      ...(event.coverId ? { images: [`/api/v1/covers/${event.coverId}`] } : {}),
    },
  };
}
export default async function EventPage({ params }: Props) {
  const event = await getEvent((await params).id);
  const origin = process.env.PUBLIC_ORIGIN ?? 'http://127.0.0.1:18000';
  const structured = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    description: event.description,
    startDate: event.startsAt,
    endDate: event.endsAt,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    eventStatus: 'https://schema.org/EventScheduled',
    location: {
      '@type': 'Place',
      name: event.address,
      address: {
        '@type': 'PostalAddress',
        addressLocality: event.city,
        streetAddress: event.address,
      },
    },
    ...(event.coverId ? { image: new URL(`/api/v1/covers/${event.coverId}`, origin).href } : {}),
    url: new URL(`/events/${event.id}`, origin).href,
  };
  return (
    <main className="event-page">
      <section className="event-detail">
        <Link href="/" className="back-link">
          <ArrowLeft size={16} strokeWidth={1.9} aria-hidden="true" />
          Все мероприятия
        </Link>
        <div className="event-heading">
          <h1>{event.title}</h1>
          <FavoriteButton id={event.id} />
        </div>
        <DetailBackdrop3D coverId={event.coverId}>
          <div
            className={
              event.coverId ? 'detail-grid-top' : 'detail-grid-top detail-grid-top--without-cover'
            }
          >
            {event.coverId && (
              <PosterTilt maxDeg={4.5} className="detail-cover-frame">
                <img
                  className="detail-cover"
                  src={`/api/v1/covers/${event.coverId}`}
                  alt={`Афиша: ${event.title}`}
                  width={1200}
                  height={800}
                  fetchPriority="high"
                />
              </PosterTilt>
            )}
            <aside className="event-info" aria-label="Время и место">
              <div>
                <h2>Когда и где</h2>
                <p className="event-info-row">
                  <Calendar size={16} strokeWidth={1.9} aria-hidden="true" />
                  <time dateTime={event.startsAt}>
                    {formatEventDateTime(event.startsAt, event.timeZone)}
                  </time>
                </p>
                <p className="event-info-row muted">
                  <Clock size={15} strokeWidth={1.9} aria-hidden="true" />
                  Часовой пояс: {event.timeZone}
                </p>
                <p className="event-info-row">
                  <MapPin size={16} strokeWidth={1.9} aria-hidden="true" />
                  <span>
                    {event.city}, {event.address}
                  </span>
                </p>
              </div>
              <MagneticButton strength={0.14} className="event-booking-magnetic">
                <a className="event-booking-link" href="#booking">
                  К билетам
                  <ArrowDownRight size={16} strokeWidth={2} aria-hidden="true" />
                </a>
              </MagneticButton>
            </aside>
          </div>
        </DetailBackdrop3D>
        <section className="event-booking" id="booking" aria-labelledby="booking-title">
          <h2 id="booking-title" tabIndex={-1}>
            Билеты и места
          </h2>
          <SalePanel id={event.id} timeZone={event.timeZone} />
        </section>
        <div className="event-story">
          <h2>О мероприятии</h2>
          <p className="event-description">{event.description}</p>
        </div>
      </section>
      <Suspense
        fallback={
          <section className="recommendations-section" aria-busy="true">
            <h2>Подбираем мероприятия…</h2>
          </section>
        }
      >
        <SimilarEvents id={event.id} />
      </Suspense>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, '\\u003c') }}
      />
    </main>
  );
}
