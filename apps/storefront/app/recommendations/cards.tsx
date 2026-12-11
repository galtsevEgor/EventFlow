import type { RecommendationPage } from '@eventflow/event-contracts';
import { EventCard } from '../event-card';

export const recommendationReasons = {
  SIMILAR: 'Похоже на это мероприятие',
  INTERESTS: 'По вашим интересам',
  FAVORITES: 'С учётом избранного',
  UPCOMING: 'Ближайшее мероприятие',
} satisfies Record<RecommendationPage['items'][number]['reason'], string>;

export function RecommendationCards({
  items,
  className = 'recommendations-grid',
}: {
  items: RecommendationPage['items'];
  className?: string;
}) {
  return (
    <div className={className}>
      {items.map(({ event, reason }) => (
        <EventCard event={event} key={event.id} reason={recommendationReasons[reason]} />
      ))}
    </div>
  );
}
