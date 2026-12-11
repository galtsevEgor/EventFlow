import { ApiError } from '@eventflow/service-runtime';

const dotSegment = /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i;

export function upstreamUrl(base: string, path: string, originalUrl: string) {
  for (const target of [path, originalUrl]) {
    const pathname = target.split(/[?#]/, 1)[0]!.trim();
    if (pathname.includes('\\') || /[\t\r\n]/.test(pathname) || dotSegment.test(pathname))
      throw new ApiError(404, 'NOT_FOUND', 'Маршрут не найден.');
  }
  const url = new URL(path, base);
  if (url.origin !== new URL(base).origin)
    throw new ApiError(404, 'NOT_FOUND', 'Маршрут не найден.');
  // Absolute-form HTTP targets may supply a query, never an upstream origin.
  url.search = new URL(originalUrl, 'http://request.invalid').search;
  return url;
}
