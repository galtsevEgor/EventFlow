import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './api';
import { ErrorBoundary } from './error-boundary';
import '@eventflow/ui/brand.css';
import './styles.css';

const root = document.getElementById('root');
const App = lazy(() => import('./app').then((m) => ({ default: m.App })));
const GateApp = lazy(() => import('./gate/app').then((m) => ({ default: m.GateApp })));
const isGateRoute = location.pathname.startsWith('/organizer/gate');

if (!root) throw new Error('Application root is missing');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary
        homeHref={isGateRoute ? '/organizer/gate/' : '/organizer/'}
        homeLabel={isGateRoute ? 'К сканеру' : 'К организациям'}
      >
        {isGateRoute ? (
          <Suspense fallback={<p className="gate-loading">Открываем сканер…</p>}>
            <GateApp />
          </Suspense>
        ) : (
          <Suspense
            fallback={
              <div className="ef-skeleton" role="status">
                Загрузка кабинета…
              </div>
            }
          >
            <App />
          </Suspense>
        )}
      </ErrorBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
