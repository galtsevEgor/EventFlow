import { Controller, Get, Inject, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiError, parseInput } from '@eventflow/service-runtime';
import {
  MAX_SEARCH_SUGGESTIONS,
  searchPageSchema,
  searchQuerySchema,
  searchSuggestionsSchema,
} from '@eventflow/event-contracts';
import { AnalyticsBridge } from './analytics/service';
import { AuthService } from './auth/auth.service';

const SEARCH_READ_RATE_LIMIT = 120;

@Controller('api/v1/search')
export class SearchProxy {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AnalyticsBridge) private readonly analytics: AnalyticsBridge,
  ) {}
  @Get('events') async list(
    @Query() input: unknown,
    @Res({ passthrough: true }) response: Response,
    @Req() request: Request,
  ) {
    await this.auth.store?.rateLimit(
      `search-events:${request.ip ?? 'unknown'}`,
      SEARCH_READ_RATE_LIMIT,
    );
    return this.read(input, response, false);
  }
  @Get('suggest') async suggest(
    @Query() input: unknown,
    @Res({ passthrough: true }) response: Response,
    @Req() request: Request,
  ) {
    await this.auth.store?.rateLimit(
      `search-suggest:${request.ip ?? 'unknown'}`,
      SEARCH_READ_RATE_LIMIT,
    );
    return this.read(input, response, true);
  }
  private async read(input: unknown, response: Response, suggest: boolean) {
    const query = parseInput(searchQuerySchema, input);
    response.setHeader('cache-control', 'no-store');
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined) params.set(key, String(value));
    if (this.auth.config.SEARCH_ENABLED === 'true') {
      try {
        const url = new URL(
          '/api/v1/search/' + (suggest ? 'suggest' : 'events'),
          this.auth.config.SEARCH_URL,
        );
        url.search = params.toString();
        const result = await this.fetch(url, response);
        return suggest
          ? searchSuggestionsSchema.parse(result)
          : this.analytics.search(searchPageSchema.parse(result));
      } catch {
        // Discovery can use the authoritative catalog while its projection recovers.
      }
    }
    try {
      const url = new URL('/api/v1/search/fallback', this.auth.config.CATALOG_URL);
      if (suggest) {
        params.set('page', '1');
        params.set('pageSize', String(MAX_SEARCH_SUGGESTIONS));
      }
      url.search = params.toString();
      const page = searchPageSchema.parse(await this.fetch(url, response));
      return suggest
        ? {
            suggestions: page.events.map(({ id, title, city }) => ({ id, title, city })),
            limited: true,
          }
        : this.analytics.search(page);
    } catch {
      throw new ApiError(503, 'SEARCH_UNAVAILABLE', 'Поиск временно недоступен. Повторите позже.');
    }
  }
  private async fetch(url: URL, response: Response) {
    const result = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
      headers: {
        'x-request-id': response.locals.requestId,
        traceparent: response.locals.traceparent,
      },
    });
    if (!result.ok) {
      await result.body?.cancel();
      throw new Error('Search upstream unavailable');
    }
    return result.json();
  }
}
