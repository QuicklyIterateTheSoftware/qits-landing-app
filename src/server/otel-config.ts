/**
 * Where this server sends its telemetry, and what it calls itself. Pure: everything comes from the
 * environment it is given, so a spec can state any deployment.
 *
 * It mirrors the Quarkus services (qits-ci-service's `application.properties`, "telemetry"):
 *
 * - The receiver is qits-observability. `QITS_OBSERVABILITY_URL` (scheme, host and port, no path)
 *   names it. Without it, the receiver is its edge host, `https://observability.qits.<domain>`
 *   (`QITS_DOMAIN`, which qits-deployments injects into every container), as for the private Java
 *   services (qits-telemetry-core's `qits.telemetry.endpoint`): the landing is private
 *   (qits-2360), sits on qits-private only and resolves through the private edge, where the
 *   qits-net alias `<environment>-qits-observability` does not resolve. The edge refuses an
 *   anonymous POST there, so the exports carry the bearer of this app's idp client
 *   (`idp-token.ts`). A server without that client sends no telemetry at all
 *   (`serverTelemetryTarget`).
 * - With a client but without a domain (a server started by hand, its gate off), the address is the
 *   qits-net alias `http://<environment>-qits-observability:8080`; the fallback environment is
 *   `dev`, as in the services.
 * - The ingest path is qits-observability's own: `/observability/api/otel`. The exporters append
 *   `/v1/<signal>`, and the protocol is http/protobuf.
 * - `service.name` is the deployed application, `qits-landing` (`QITS_APPLICATION`, also injected).
 *   The deployer writes the rest of the identity (`service.version`, `deployment.environment.name`,
 *   `service.instance.id`) into `OTEL_RESOURCE_ATTRIBUTES`; this reads it from there.
 */

import { idpClient } from './idp-token';

/** The application this repository deploys as (`.config/qits/deployments.yml`). */
export const DEFAULT_SERVICE_NAME = 'qits-landing';

/** qits-observability's ingest path. The exporters append `/v1/<signal>`. */
export const OTLP_INGEST_PATH = '/observability/api/otel';

export type Env = Readonly<Record<string, string | undefined>>;

export interface TelemetryTarget {
  /** `<receiver>/observability/api/otel`, without the `/v1/<signal>`. */
  readonly endpoint: string;
  readonly serviceName: string;
  /** The resource of every record, `service.name` included. */
  readonly resourceAttributes: Readonly<Record<string, string>>;
}

/** The receiver's address: scheme, host and port, no trailing slash. */
export function observabilityUrl(env: Env): string {
  const configured = env['QITS_OBSERVABILITY_URL']?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const domain = env['QITS_DOMAIN']?.trim().replace(/^\.+|\.+$/g, '');
  if (domain) return `https://observability.qits.${domain}`;
  const environment = env['QITS_ENVIRONMENT']?.trim() || 'dev';
  return `http://${environment}-qits-observability:8080`;
}

/**
 * `OTEL_RESOURCE_ATTRIBUTES` as the OpenTelemetry spec writes it: `key=value` pairs separated by
 * commas, values percent-encoded. A pair without `=` or with an empty key is skipped.
 */
export function parseResourceAttributes(value: string | undefined): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const pair of (value ?? '').split(',')) {
    const at = pair.indexOf('=');
    if (at < 0) continue;
    const key = pair.slice(0, at).trim();
    if (!key) continue;
    const raw = pair.slice(at + 1).trim();
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      // keep a value that is not valid percent-encoding as written
    }
    attributes[key] = decoded;
  }
  return attributes;
}

/**
 * The target, or `null` when `OTEL_SDK_DISABLED=true`, the standard OpenTelemetry switch. The
 * server asks through `serverTelemetryTarget`, and only when it runs as the main module, never
 * under `ng serve`, the build or the unit tests.
 */
export function telemetryTarget(env: Env): TelemetryTarget | null {
  if (env['OTEL_SDK_DISABLED']?.trim().toLowerCase() === 'true') return null;
  const serviceName = env['QITS_APPLICATION']?.trim() || DEFAULT_SERVICE_NAME;
  return {
    endpoint: observabilityUrl(env) + OTLP_INGEST_PATH,
    serviceName,
    resourceAttributes: {
      ...parseResourceAttributes(env['OTEL_RESOURCE_ATTRIBUTES']),
      'service.name': serviceName,
    },
  };
}

/**
 * The target the server starts with: `null` also without an idp client (a server started by hand),
 * which could only export unsigned.
 */
export function serverTelemetryTarget(env: Env): TelemetryTarget | null {
  return idpClient(env) ? telemetryTarget(env) : null;
}

export interface CaptureTarget {
  /** Origin of `qits-workspaces` (scheme, host, optional port, no trailing slash). */
  readonly workspacesOrigin: string;
  /** The identity the dock requires, `qits.repository.id` among it. */
  readonly resourceAttributes: Readonly<Record<string, string>>;
}

function originOf(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Where the browser's `@qits/angular` dock reaches `qits-workspaces`, or `null` when the dock
 * stays off.
 *
 * - The origin is `QITS_WORKSPACES_URL` (trimmed, without trailing slashes) when set, else the
 *   origin of legacy `QITS_CAPTURE_URL` when set, else the edge host
 *   `https://workspaces.qits.<domain>` (`QITS_DOMAIN`). Without any of these (a workstation run)
 *   there is no target: no qits-net fallback, the dock stays dark.
 * - The identity is `OTEL_RESOURCE_ATTRIBUTES`, where the deployer puts `qits.repository.id=<uuid>`.
 *   Without it there is no target either.
 *
 * It does not look at `OTEL_SDK_DISABLED`: capture and telemetry are independent sections of the
 * relay.
 */
export function captureTarget(env: Env): CaptureTarget | null {
  const configuredWorkspaces = env['QITS_WORKSPACES_URL']?.trim().replace(/\/+$/, '');
  const legacyCaptureOrigin = originOf(env['QITS_CAPTURE_URL']);
  const domain = env['QITS_DOMAIN']?.trim().replace(/^\.+|\.+$/g, '');
  const workspacesOrigin =
    configuredWorkspaces ||
    legacyCaptureOrigin ||
    (domain ? `https://workspaces.qits.${domain}` : null);
  if (!workspacesOrigin) return null;
  const resourceAttributes = parseResourceAttributes(env['OTEL_RESOURCE_ATTRIBUTES']);
  if (!resourceAttributes['qits.repository.id']?.trim()) return null;
  return { workspacesOrigin, resourceAttributes };
}

/**
 * The body of `GET api/config.json`, the relay `@qits/angular` reads. `telemetry: null` keeps the
 * browser library's telemetry dark, `capture: null` its dock hidden; the two sections are
 * independent.
 */
export function configRelay(target: TelemetryTarget | null, capture: CaptureTarget | null = null) {
  return {
    telemetry: target
      ? { serviceName: target.serviceName, resourceAttributes: target.resourceAttributes }
      : null,
    capture: capture
      ? {
          workspacesOrigin: capture.workspacesOrigin,
          resourceAttributes: capture.resourceAttributes,
        }
      : null,
  };
}
