import Link from 'next/link';
import { createApiClient } from '@eventflow/api-client';
import { recommendationPageSchema, type RecommendationPage } from '@eventflow/event-contracts';
import '../account-page.css';
import { buildSimilarDemoEvents, isDemoMode } from '../demo/data';
import { SimilarCarousel } from './similar-carousel';

const SIMILAR_EVENTS_REQUEST_TIMEOUT_MS = 1_800;

export async function similarEvents(id: string): Promise<RecommendationPage | null> {
  if (isDemoMode()) {
    return buildSimilarDemoEvents(id);
  }
  try {
    const client = createApiClient(process.env.BFF_URL ?? 'http://127.0.0.1:4000').client;
    const result = await client.GET('/api/v1/events/{id}/similar', {
      params: { path: { id }, query: { limit: 6 } },
      cache: 'no-store',
      signal: AbortSignal.timeout(SIMILAR_EVENTS_REQUEST_TIMEOUT_MS),
    });
    if (result.response.status === 404) return null;
    if (!result.response.ok) throw new Error('Recommendations unavailable');
    return recommendationPageSchema.parse(result.data);
  } catch {
    return { items: [], mode: 'upcoming', degraded: true };
  }
}

export async function SimilarEvents({ id }: { id: string }) {
  const page = await similarEvents(id);
  if (!page) return null;

  const heading = page.mode === 'similar' ? 'Похожие мероприятия' : 'Другие мероприятия';
  const degradedMessage = page.degraded
    ? page.items.length
      ? 'Пока показываем ближайшие события в этом городе.'
      : 'Подборка временно недоступна.'
    : undefined;

  if (!page.items.length) {
    return (
      <section aria-label="Рекомендации мероприятий" className="recommendations-section">
        <h2>{heading}</h2>
        {degradedMessage && <p className="muted">{degradedMessage}</p>}
        <p>
          Загляните в <Link href="/">каталог мероприятий</Link>.
        </p>
      </section>
    );
  }

  return <SimilarCarousel heading={heading} degradedMessage={degradedMessage} items={page.items} />;
}
