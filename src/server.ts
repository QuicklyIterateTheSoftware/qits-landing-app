import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express, { type RequestHandler } from 'express';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { SSR_CACHE_CONTROL, staticCacheControl } from './server/cache-control';
import { idpClient, IdpTokens, NO_AUTH, type AuthHeaders } from './server/idp-token';
import { HEALTH_PATH, IngressConfigError, ingressSetup } from './server/ingress/config';
import { ingressGate } from './server/ingress/gate';
import { tlsServer } from './server/ingress/tls';
import {
  captureTarget,
  serverTelemetryTarget,
  type CaptureTarget,
  type TelemetryTarget,
} from './server/otel-config';
import { missingAssets } from './server/missing-assets';
import { noSourceMaps } from './server/no-source-maps';
import { otelRoutes } from './server/otel-routes';
import { activeTraceparent, serverSpans, startTelemetry } from './server/otel-sdk';
import { withTraceparentMeta } from './server/trace-meta';

const browserDistFolder = join(import.meta.dirname, '../browser');

/**
 * THE PORT IS 8080 AND THAT IS A CONTRACT, not the scaffold's 4000.
 *
 * `DeploymentSpecParser.DEFAULT_UPSTREAM_PORT` is 8080 — the port every route the edge publishes
 * is forwarded to when `.config/qits/deployments.yml` says nothing — and that file deliberately
 * says nothing, because the two agreeing is cheaper than a key that can drift. The Dockerfile
 * states `ENV PORT=8080` as well, so the value is visible to `docker inspect` rather than only to
 * whoever reads this line.
 *
 * `process.env['PORT']` still wins where something sets it, which is what makes a workstation run
 * on another port a one-liner.
 */
const DEFAULT_PORT = 8080;

/** HTTPS, when the deployer hands over the platform certificate (`tls: wildcard`, qits-3260). */
const TLS_PORT = 443;

/**
 * THE GATE IS DECIDED AT START, like telemetry below (qits-3260). It stays unset unless this module
 * runs as the server, so `ng serve`, the build's route extraction and the unit tests run without
 * it; the deployed server always starts it, or refuses to start. Every request meets it first,
 * the health probe, the files and `/api/otel/*` included: ungated, the relay would carry this
 * server's bearer for anybody.
 */
let gate: RequestHandler | null = null;

const app = express();
const angularApp = new AngularNodeAppEngine();

app.use((req, res, next) => (gate ? gate(req, res, next) : next()));

/**
 * WHAT THE DEPLOYER PROBES. `health_path: /landing/health` in `.config/qits/deployments.yml`, and
 * the two are one decision: the deployer curls this path INSIDE the container and rolls the
 * deployment back if it does not answer. The derived default would have been the Quarkus shape
 * `/landing/q/health/ready`, which nothing here serves.
 *
 * It sits UNDER the published `/landing` prefix on purpose — that is the only prefix the edge
 * routes to this application on other vhosts, so a probe outside it would be answerable from
 * inside the container and from nowhere else.
 *
 * It is an EXPRESS route rather than an Angular one: a readiness answer must not depend on the
 * renderer being able to render, which is the thing it is there to notice. The gate leaves it open
 * (`HEALTH_PATH` in `server/ingress/config.ts`).
 */
app.get(HEALTH_PATH, (_req, res) => {
  res.status(200).json({ status: 'UP' });
});

/** No source map is ever served, even one that reached `browser/` (qits-2767). */
app.use(noSourceMaps());

/**
 * Serve static files from /browser: the hashed build files for a year, the rest asked again every
 * time (`server/cache-control.ts`).
 */
app.use(
  express.static(browserDistFolder, {
    cacheControl: false,
    index: false,
    redirect: false,
    setHeaders: (res, path) => res.setHeader('Cache-Control', staticCacheControl(path)),
  }),
);

/** A `.js` or `.css` file that is not there is a 404, never the app's html (qits-1686). */
app.use(missingAssets());

/**
 * TELEMETRY IS DECIDED AT START, NOT HERE. It stays `null` (off) unless this module runs as the
 * server (the block at the end), so `ng serve`, the build's route extraction and the unit tests
 * never start an SDK or export anything, like `%dev`/`%test.quarkus.otel.sdk.disabled=true` in
 * the services. The relay reads it per request, so the browser library is on exactly when the
 * server's own telemetry is.
 *
 * It also stays `null` without an idp client (a server started by hand). With one
 * (`resources: idp:client`, `server/idp-token.ts`), `exportHeaders` is its bearer, which the
 * receiver's edge host requires (qits-2360).
 */
let telemetry: TelemetryTarget | null = null;
let exportHeaders: AuthHeaders = NO_AUTH;
/**
 * The capture target (qits-5088) is decided at start too, for the same reason, but apart from
 * telemetry: `OTEL_SDK_DISABLED=true` leaves it lit. The browser posts to the ingest itself.
 */
let capture: CaptureTarget | null = null;

app.use(
  otelRoutes(
    () => telemetry,
    fetch,
    () => exportHeaders,
    () => capture,
  ),
);

/**
 * Below the health probe, the static files and the telemetry routes: only what reaches the
 * renderer gets a server span.
 */
app.use(serverSpans());

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then(async (response) => {
      if (!response) return next();
      // A rendered page is asked again every time; a header the render set itself wins.
      res.setHeader('Cache-Control', SSR_CACHE_CONTROL);
      return writeResponseToNodeResponse(await withTraceMeta(response), res);
    })
    .catch(next);
});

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
 * Start the server if this module is the main entry point, or it is ran via PM2.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  // Read before anything listens: a setup that cannot work stops the server here, with its reason.
  let ingress;
  try {
    ingress = ingressSetup(process.env);
  } catch (error) {
    if (!(error instanceof IngressConfigError)) throw error;
    console.error(`qits-landing refuses to start: ${error.message}`);
    process.exit(1);
  }
  gate = ingress.gate ? ingressGate(ingress.gate) : null;
  if (!gate) console.warn('qits-landing: the gate is off (QITS_INGRESS_AUTH_ENABLED=false)');

  telemetry = serverTelemetryTarget(process.env);
  capture = captureTarget(process.env);
  const client = idpClient(process.env);
  if (!client) console.warn('qits-landing: telemetry is off (no idp client)');
  const tokens = telemetry && client ? new IdpTokens(client) : null;
  exportHeaders = tokens?.headers ?? NO_AUTH;
  const stopTelemetry = telemetry
    ? startTelemetry(telemetry, exportHeaders, tokens ? [tokens.origin] : [])
    : async () => undefined;
  // Flush what is buffered before the container stops, but never hold the stop for long.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
      void Promise.race([stopTelemetry(), timeout]).finally(() => process.exit(0));
    });
  }

  const fail = (error: Error) => {
    console.error(`qits-landing could not listen: ${error.message}`);
    process.exit(1);
  };
  const gated = gate ? 'gate on' : 'gate OFF';

  // Plain HTTP on 8080 stays: the deployer's health probe, and the edge until the name points here.
  const port = Number(process.env['PORT'] || DEFAULT_PORT);
  createServer(app)
    .on('error', fail)
    .listen(port, () => {
      console.log(
        `qits-landing listening on http://0.0.0.0:${port} (${gated}, health at ${HEALTH_PATH}, telemetry ${
          telemetry ? `to ${telemetry.endpoint} with a bearer` : 'off'
        })`,
      );
    });

  // HTTPS on 443 when the deployer handed over the certificate (`tls: wildcard`).
  if (ingress.tls) {
    let server;
    try {
      server = tlsServer(app, ingress.tls, ingress.servedHosts);
    } catch (error) {
      console.error(`qits-landing refuses to start: ${(error as Error).message}`);
      process.exit(1);
    }
    server.on('error', fail).listen(TLS_PORT, () => {
      console.log(
        `qits-landing listening on https://0.0.0.0:${TLS_PORT} (${gated}, serving ${
          ingress.servedHosts.length ? ingress.servedHosts.join(', ') : 'every name'
        })`,
      );
    });
  }
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build).
 */
export const reqHandler = createNodeRequestHandler(app);
