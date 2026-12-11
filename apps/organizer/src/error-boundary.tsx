import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Alert, Button } from '@eventflow/ui';

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'ChunkLoadError') return true;
  return /Loading chunk|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(
    error.message,
  );
}

type ErrorBoundaryProps = {
  children: ReactNode;
  title?: string;
  homeHref?: string;
  homeLabel?: string;
  onReset?: () => void;
};

type ErrorBoundaryState = {
  error: Error | null;
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error UI provides explicit recovery actions to the user.
  }

  private readonly handleReload = () => {
    location.reload();
  };

  private readonly handleRetry = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const chunkError = isChunkLoadError(error);
    const homeHref = this.props.homeHref ?? '/organizer/';
    const homeLabel = this.props.homeLabel ?? 'К организациям';
    const heading = chunkError
      ? 'Обновилась версия приложения'
      : (this.props.title ?? 'Произошла ошибка интерфейса');

    return (
      <section className="panel ef-error-boundary" role="alert" aria-live="assertive">
        <h2>{heading}</h2>
        <Alert>
          {chunkError
            ? 'Не удалось загрузить модуль страницы — возможно, вышло обновление или прервалась связь. Перезагрузите страницу.'
            : 'Не удалось отобразить этот раздел. Попробуйте перезагрузить страницу или вернуться к списку организаций.'}
        </Alert>
        <div className="ef-error-boundary-actions">
          <Button onClick={this.handleReload}>Перезагрузить</Button>
          {this.props.onReset && (
            <Button variant="secondary" onClick={this.handleRetry}>
              Повторить
            </Button>
          )}
          <a className="ef-button ef-button--secondary" href={homeHref}>
            {homeLabel}
          </a>
        </div>
      </section>
    );
  }
}
