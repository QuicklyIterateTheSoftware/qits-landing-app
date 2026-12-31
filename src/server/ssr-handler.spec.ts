import { context, propagation, SpanStatusCode, trace } from '@opentelemetry/api';
import {
  InMemorySpanExporter,
  NodeTracerProvider,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-node';
import express, { type Request, type RequestHandler } from 'express';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { serverSpans } from './otel-sdk';
import {
  isAbortError,
  isClientAbort,
  isClientDisconnected,
  ssrHandler,
  type SsrRender,
} from './ssr-handler';

/** Flushes `setImmediate` callbacks (Express's `finalhandler` schedules `logerror` via `setImmediate`). */
async function flushImmediate(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setTimeout(resolve, 20));
}

describe('ssr-handler predicates', () => {
  it('recognizes AbortError across Error, DOMException, and plain objects', () => {
    expect(isAbortError(new DOMException('aborted', 'AbortError'))).toBe(true);
    const namedError = new Error('aborted');
    namedError.name = 'AbortError';
    expect(isAbortError(namedError)).toBe(true);
    expect(isAbortError({ name: 'AbortError' })).toBe(true);
    expect(isAbortError(new Error('boom'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
    expect(isAbortError('AbortError')).toBe(false);
  });

  it('detects disconnect on req.aborted and destroyed socket even before res closes (Node 24)', () => {
    const openSocket = { destroyed: false } as Request['socket'];
    const deadSocket = { destroyed: true } as Request['socket'];
    const openRes = { closed: false, destroyed: false, writableEnded: false };

    expect(isClientDisconnected({ aborted: false, socket: openSocket }, openRes)).toBe(false);
    expect(isClientDisconnected({ aborted: true, socket: openSocket }, openRes)).toBe(true);
    expect(isClientDisconnected({ aborted: false, socket: deadSocket }, openRes)).toBe(true);
    expect(
      isClientDisconnected(
        { aborted: false, socket: openSocket },
        { closed: true, destroyed: false, writableEnded: false },
      ),
    ).toBe(true);
    expect(
      isClientDisconnected(
        { aborted: false, socket: openSocket },
        { closed: true, destroyed: false, writableEnded: true },
      ),
    ).toBe(false);
    expect(
      isClientDisconnected(
        { aborted: false, socket: openSocket },
        { closed: false, destroyed: true, writableEnded: false },
      ),
    ).toBe(true);
  });

  it('gates isClientAbort on both AbortError and client disconnect', () => {
    const abort = new DOMException('aborted', 'AbortError');
    const boom = new Error('boom');
    const openReq = { aborted: false, socket: { destroyed: false } as Request['socket'] };
    const abortedReq = { aborted: true, socket: { destroyed: true } as Request['socket'] };
    const openRes = { closed: false, destroyed: false, writableEnded: false };

    expect(isClientAbort(abort, abortedReq, openRes)).toBe(true);
    expect(isClientAbort(abort, openReq, openRes)).toBe(false);
    expect(isClientAbort(boom, abortedReq, openRes)).toBe(false);
  });
});

describe('ssrHandler', () => {
  let server: Server;
  let port: number;
  let exporter: InMemorySpanExporter;
  let provider: NodeTracerProvider;
  let consoleError: ReturnType<typeof vi.spyOn>;

  async function startApp(options: {
    render: SsrRender;
    beforeSpans?: RequestHandler;
    afterSsr?: RequestHandler;
  }): Promise<void> {
    const app = express();
    // Production mode enables Express's default `finalhandler` -> `logerror` -> `console.error`.
    app.set('env', 'production');
    if (options.beforeSpans) app.use(options.beforeSpans);
    app.use(serverSpans());
    app.use(ssrHandler(options.render));
    if (options.afterSsr) app.use(options.afterSsr);
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    port = (server.address() as AddressInfo).port;
  }

  beforeEach(() => {
    trace.disable();
    context.disable();
    propagation.disable();
    exporter = new InMemorySpanExporter();
    provider = new NodeTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(exporter)],
    });
    provider.register();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    consoleError.mockRestore();
    if (server?.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await provider.shutdown();
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it('swallows mid-SSR TCP client disconnect AbortError with no console.error, no 500, and UNSET span', async () => {
    let renderStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      renderStarted = resolve;
    });
    let responseClosed!: () => void;
    const closed = new Promise<void>((resolve) => {
      responseClosed = resolve;
    });
    let observedStatusCode: number | undefined;

    await startApp({
      beforeSpans: (_req, res, next) => {
        res.once('close', () => {
          observedStatusCode = res.statusCode;
          responseClosed();
        });
        next();
      },
      render: (req) =>
        new Promise((_resolve, reject) => {
          renderStarted();
          req.once('aborted', () => {
            reject(
              new DOMException('Request for: https://qits.wohlben.eu/ was aborted.', 'AbortError'),
            );
          });
        }),
    });

    const clientReq = httpRequest({ host: '127.0.0.1', port, path: '/', method: 'GET' });
    clientReq.on('error', () => undefined);
    clientReq.end();

    await started;
    clientReq.destroy();
    await closed;
    await flushImmediate();

    expect(consoleError).not.toHaveBeenCalled();
    expect(observedStatusCode).not.toBe(500);
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].status.code).toBe(SpanStatusCode.UNSET);
  });

  it('skips rendering and emits no console.error or leaked span when client aborts during async upstream middleware', async () => {
    const render = vi.fn<SsrRender>(
      async () => new Response('<html><head></head><body>late</body></html>'),
    );
    let upstreamEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      upstreamEntered = resolve;
    });
    let upstreamDone!: () => void;
    const done = new Promise<void>((resolve) => {
      upstreamDone = resolve;
    });

    await startApp({
      beforeSpans: (_req, res, next) => {
        upstreamEntered();
        res.once('close', () => {
          next();
          upstreamDone();
        });
      },
      render,
    });

    const clientReq = httpRequest({ host: '127.0.0.1', port, path: '/', method: 'GET' });
    clientReq.on('error', () => undefined);
    clientReq.end();

    await entered;
    clientReq.destroy();
    await done;
    await flushImmediate();

    expect(render).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it('returns HTTP 500, logs via console.error, and marks span ERROR for genuine non-abort SSR errors', async () => {
    await startApp({
      render: async () => {
        throw new Error('SSR template failure');
      },
    });

    const response = await fetch(`http://127.0.0.1:${port}/`);
    await flushImmediate();

    expect(response.status).toBe(500);
    expect(consoleError).toHaveBeenCalled();
    expect(String(consoleError.mock.calls[0]?.[0])).toContain('SSR template failure');
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].status.code).toBe(SpanStatusCode.ERROR);
    expect(spans[0].attributes['http.response.status_code']).toBe(500);
  });

  it('returns HTTP 500, logs via console.error, and marks span ERROR for internal AbortError while client is connected', async () => {
    await startApp({
      render: async () => {
        throw new DOMException('Upstream fetch aborted', 'AbortError');
      },
    });

    const response = await fetch(`http://127.0.0.1:${port}/`);
    await flushImmediate();

    expect(response.status).toBe(500);
    expect(consoleError).toHaveBeenCalled();
    expect(String(consoleError.mock.calls[0]?.[0])).toContain('Upstream fetch aborted');
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].status.code).toBe(SpanStatusCode.ERROR);
    expect(spans[0].attributes['http.response.status_code']).toBe(500);
  });

  it('serves normal SSR HTML with Cache-Control: no-cache and <meta name="traceparent">', async () => {
    await startApp({
      render: async () =>
        new Response(
          '<!doctype html><html><head><title>qits</title></head><body>ok</body></html>',
          {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          },
        ),
    });

    const response = await fetch(`http://127.0.0.1:${port}/`);
    const html = await response.text();
    await flushImmediate();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-cache');
    expect(html).toMatch(
      /<meta name="traceparent" content="00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}">/,
    );
    expect(consoleError).not.toHaveBeenCalled();
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].status.code).toBe(SpanStatusCode.UNSET);
  });

  it('falls through to next() when render returns null', async () => {
    await startApp({
      render: async () => null,
      afterSsr: (_req, res) => {
        res.status(200).send('fallback');
      },
    });

    const response = await fetch(`http://127.0.0.1:${port}/unknown`);
    await flushImmediate();

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('fallback');
    expect(consoleError).not.toHaveBeenCalled();
  });
});
