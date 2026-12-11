import {
  Controller,
  Get,
  Inject,
  Injectable,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  APPROVED_COVER_MIME_TYPE,
  COVER_MULTIPART_LIMITS,
  COVER_UPLOAD_FIELD,
} from '@eventflow/event-contracts';
import { ApiError, parseInput } from '@eventflow/service-runtime';
import { z } from 'zod';
import { AuthService } from './auth/auth.service';
import type { Session } from './auth/session-store';

const COVER_UPLOAD_RATE_LIMIT = 8;
const COVER_READ_RATE_LIMIT = 240;
const COVER_PROXY_TIMEOUT_MS = 20_000;

interface CoverRequest extends Request {
  session: Session;
}
type ImageUpload = { buffer: Buffer; mimetype: string; size: number };
@Injectable()
export class CoverSessionGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<CoverRequest>();
    const { session } = await this.auth.requireSession(request);
    if (request.method === 'POST') {
      this.auth.assertCsrf(request, session.csrf);
      await this.auth.store.rateLimit(`cover:${session.user.sub}`, COVER_UPLOAD_RATE_LIMIT);
    }
    request.session = session;
    return true;
  }
}

@Controller('api/v1')
export class CoverProxyController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}
  @Post('organizations/:id/events/:eventId/cover')
  @UseGuards(CoverSessionGuard)
  @UseInterceptors(FileInterceptor(COVER_UPLOAD_FIELD, { limits: COVER_MULTIPART_LIMITS }))
  async upload(
    @Req() request: CoverRequest,
    @Res() response: Response,
    @UploadedFile() file: ImageUpload | undefined,
  ) {
    const path = this.organizerPath(request);
    if (!file) throw new ApiError(422, 'FILE_REQUIRED', 'Выберите файл афиши.');
    const body = new FormData();
    body.set(
      COVER_UPLOAD_FIELD,
      new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }),
      'cover',
    );
    return this.forward(path, request.method, response, request.session.accessToken, body);
  }
  @Get('organizations/:id/events/:eventId/cover')
  @UseGuards(CoverSessionGuard)
  preview(@Req() request: CoverRequest, @Res() response: Response) {
    return this.forward(
      this.organizerPath(request),
      request.method,
      response,
      request.session.accessToken,
    );
  }
  @Get('covers/:id') async publicCover(@Req() request: Request, @Res() response: Response) {
    await this.auth.store?.rateLimit(
      `public-covers:${request.ip ?? 'unknown'}`,
      COVER_READ_RATE_LIMIT,
    );
    const id = parseInput(z.uuid(), request.params.id);
    return this.forward(`/api/v1/covers/${id}`, request.method, response);
  }

  private organizerPath(request: Request) {
    const id = parseInput(z.uuid(), request.params.id);
    const eventId = parseInput(z.uuid(), request.params.eventId);
    return `/api/v1/organizations/${id}/events/${eventId}/cover`;
  }

  private async forward(
    path: string,
    method: string,
    response: Response,
    token?: string,
    body?: FormData,
  ) {
    try {
      const upstream = await fetch(new URL(path, this.auth.config.CATALOG_URL), {
        method,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'x-request-id': response.locals.requestId,
          traceparent: response.locals.traceparent,
        },
        ...(body ? { body } : {}),
        signal: AbortSignal.timeout(COVER_PROXY_TIMEOUT_MS),
        redirect: 'error',
      });
      if (upstream.status >= 500) {
        await upstream.body?.cancel();
        throw new Error('Cover upstream unavailable');
      }
      if (upstream.headers.get('content-type')?.startsWith(APPROVED_COVER_MIME_TYPE)) {
        const image = Buffer.from(await upstream.arrayBuffer());
        response.setHeader('content-type', APPROVED_COVER_MIME_TYPE);
        response.setHeader(
          'cache-control',
          upstream.headers.get('cache-control') ?? 'private, no-store',
        );
        const etag = upstream.headers.get('etag');
        if (etag) response.setHeader('etag', etag);
        response.status(upstream.status).send(image);
      } else {
        const result: unknown = await upstream.json();
        response.status(upstream.status).json(result);
      }
    } catch {
      throw new ApiError(503, 'COVER_UNAVAILABLE', 'Работа с афишами временно недоступна.');
    }
  }
}
