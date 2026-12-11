'use client';

import Link from 'next/link';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="storefront-page">
      <section className="site-message">
        <h1>Не удалось загрузить страницу</h1>
        <p>Попробуйте ещё раз через несколько секунд.</p>
        <div className="site-message-actions">
          <button className="site-action" type="button" onClick={reset}>
            Повторить
          </button>
          <Link className="back-link" href="/">
            Вернуться в каталог
          </Link>
        </div>
      </section>
    </main>
  );
}
