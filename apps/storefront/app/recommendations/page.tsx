import type { Metadata } from 'next';
import { Preferences } from './preferences';
import '../account-page.css';

export const metadata: Metadata = {
  title: 'Ваши мероприятия — EventFlow',
  description: 'Персональная подборка мероприятий по вашим интересам и избранному.',
  robots: { index: false, follow: false },
};

export default function RecommendationsPage() {
  return (
    <main className="account-page">
      <div className="account-page-content">
        <div className="account-page-heading">
          <h1>Ваши мероприятия</h1>
          <p>Отметьте интересные темы и управляйте избранным для точных рекомендаций.</p>
        </div>
        <Preferences />
      </div>
    </main>
  );
}
