import { context, propagation, SpanStatusCode, trace } from '@opentelemetry/api';
import {
  InMemorySpanExporter,
  NodeTracerProvider,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-node';
import express from 'express';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { telemetryTarget } from './otel-config';
import { serverSpans, startTelemetry } from './otel-sdk';

/**
 * The SDK's exporters carry the headers they are given (qits-2360): a local receiver records what
 * reaches `/observability/api/otel/v1/<signal>` when the SDK flushes on stop.
 */
describe('startTelemetry', () => {
  let server: Server;
  let receiver: string;
  let received: { signal: string; authorization: string | undefined }[];

  beforeEach(async () => {
    received = [];
    const app = express();
    app.post(
      '/observability/api/otel/v1/:signal',
      express.raw({ type: () => true }),
      (req, res) => {
        received.push({
          signal: String(req.params['signal']),
          authorization: req.get('Authorization'),
        });
        res.status(200).type('application/x-protobuf').send(Buffer.alloc(0));
      },
    );
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    receiver = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('signs every export with the bearer it is handed', async () => {
    const headers = vi.fn(async () => ({ Authorization: 'Bearer server-token' }));
    const stop = startTelemetry(telemetryTarget({ QITS_OBSERVABILITY_URL: receiver })!, headers, [
      'https://idp.qits.example.com',
    ]);
    trace.getTracer('spec').startSpan('render').end();
    console.info('a log record');
    await stop();

    const signals = new Set(received.map(({ signal }) => signal));
    expect(signals.has('traces')).toBe(true);
    expect(signals.has('logs')).toBe(true);
    expect(received.every(({ authorization }) => authorization === 'Bearer server-token')).toBe(
      true,
    );
    expect(headers).toHaveBeenCalled();
    trace.disable();
    context.disable();
    propagation.disable();
  });
});

describe('serverSpans', () => {
  let server: Server;
  let port: number;
  let exporter: InMemorySpanExporter;
  let provider: NodeTracerProvider;

  beforeEach(() => {
    trace.disable();
    context.disable();
    propagation.disable();
    exporter = new InMemorySpanExporter();
    provider = new NodeTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(exporter)],
    });
    provider.register();
  });

  afterEach(async () => {
    if (server?.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await provider.shutdown();
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it('ends mid-SSR aborted requests with UNSET status rather than ERROR', async () => {
    let handlerEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      handlerEntered = resolve;
    });
    let closedResolve!: () => void;
    const closed = new Promise<void>((resolve) => {
      closedResolve = resolve;
    });

    const app = express();
    app.use(serverSpans());
    app.use((req, res) => {
      res.once('close', closedResolve);
      handlerEntered();
      req.once('aborted', () => {
        if (!res.writableEnded && !res.destroyed) res.end();
      });
    });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    port = (server.address() as AddressInfo).port;

    const clientReq = httpRequest({ host: '127.0.0.1', port, path: '/', method: 'GET' });
    clientReq.on('error', () => undefined);
    clientReq.end();

    await entered;
    clientReq.destroy();
    await closed;

    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].status.code).toBe(SpanStatusCode.UNSET);
  });

  it('skips creating a span when the response is already closed or destroyed on entry', async () => {
    const startSpan = vi.spyOn(trace.getTracer('qits-landing-server'), 'startSpan');
    const next = vi.fn();
    const middleware = serverSpans();

    middleware(
      { method: 'GET', path: '/', protocol: 'http', headers: {}, get: () => undefined } as never,
      { closed: true, destroyed: false } as never,
      next,
    );
    middleware(
      { method: 'GET', path: '/', protocol: 'http', headers: {}, get: () => undefined } as never,
      { closed: false, destroyed: true } as never,
      next,
    );

    expect(next).toHaveBeenCalledTimes(2);
    expect(startSpan).not.toHaveBeenCalled();
    expect(exporter.getFinishedSpans()).toHaveLength(0);
    startSpan.mockRestore();
  });
});
