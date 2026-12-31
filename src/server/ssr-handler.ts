import { writeResponseToNodeResponse } from '@angular/ssr/node';
import type { Request, RequestHandler, Response as ExpressResponse } from 'express';
import { SSR_CACHE_CONTROL } from './cache-control';
import { activeTraceparent } from './otel-sdk';
import { withTraceparentMeta } from './trace-meta';

export type SsrRender = (req: Request) => Promise<Response | null>;
export type SsrWriteResponse = (source: Response, destination: ExpressResponse) => Promise<void>;

/**
 * Whether the incoming client connection is already gone.
 *
 * In Node 24, at the moment `req` emits `'aborted'` and `.catch` runs on the microtask queue,
 * `req.aborted` and `req.socket.destroyed` are already `true` while `res.destroyed` and
 * `res.closed` are still `false` until the next tick.
 */
export function isClientDisconnected(
  req: Pick<Request, 'aborted' | 'socket'>,
  res: Pick<ExpressResponse, 'closed' | 'destroyed' | 'writableEnded'>,
): boolean {
  return (
    req.aborted ||
    res.destroyed ||
    (res.closed && !res.writableEnded) ||
    Boolean(req.socket?.destroyed)
  );
}

/** Realm-safe `AbortError` check across Node and jsdom `DOMException` / `Error`. */
export function isAbortError(error: unknown): boolean {
  return (
    error != null &&
    typeof error === 'object' &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

/**
 * True only when both the rejection is an `AbortError` and the incoming client connection is gone.
 *
 * Gating on both preserves HTTP 500 and ERROR logging for internal `AbortError`s (such as an
 * aborted outbound fetch during SSR) while the client is still waiting for a response.
 */
export function isClientAbort(
  error: unknown,
  req: Pick<Request, 'aborted' | 'socket'>,
  res: Pick<ExpressResponse, 'closed' | 'destroyed' | 'writableEnded'>,
): boolean {
  return isAbortError(error) && isClientDisconnected(req, res);
}

function endQuietly(res: ExpressResponse): void {
  if (!res.writableEnded && !res.destroyed) {
    res.end();
  }
}

/** Adds the render's `traceparent` to an html page, so the browser's page load joins its trace. */
async function withTraceMeta(response: Response): Promise<Response> {
  const traceparent = activeTraceparent();
  if (!traceparent || !response.headers.get('Content-Type')?.startsWith('text/html')) {
    return response;
  }
  const html = withTraceparentMeta(await response.text(), traceparent);
  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}

/**
 * Express middleware that renders the Angular application and swallows client-aborted SSR
 * rejections instead of handing them to Express's default error handler (`console.error` -> OTLP
 * ERROR log and HTTP 500 -> ERROR server span, qits-6080).
 */
export function ssrHandler(
  render: SsrRender,
  writeResponse: SsrWriteResponse = writeResponseToNodeResponse,
): RequestHandler {
  return (req, res, next) => {
    if (isClientDisconnected(req, res)) {
      endQuietly(res);
      return;
    }
    const handle = async (): Promise<void> => {
      const response = await render(req);
      if (!response) {
        next();
        return;
      }
      if (isClientDisconnected(req, res)) {
        endQuietly(res);
        return;
      }
      const traced = await withTraceMeta(response);
      if (isClientDisconnected(req, res)) {
        endQuietly(res);
        return;
      }
      // A rendered page is asked again every time; a header the render set itself wins.
      res.setHeader('Cache-Control', SSR_CACHE_CONTROL);
      await writeResponse(traced, res);
    };
    void handle().catch((error: unknown) => {
      if (isClientAbort(error, req, res)) {
        endQuietly(res);
        return;
      }
      next(error);
    });
  };
}
