import {
  ApplicationConfig,
  inject,
  provideBrowserGlobalErrorListeners,
  provideEnvironmentInitializer,
} from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, withNavigationErrorHandler } from '@angular/router';
import { provideClientHydration } from '@angular/platform-browser';
import {
  provideQitsBearerSignIn,
  provideQitsIntegration,
  QITS_DOMAIN_EVENTS,
  qitsBearerInterceptor,
} from '@qits/angular';
import { provideQitsMermaid } from '@qits/ui-components/mermaid';
import { client as artifactsClient } from './api/artifacts/client.gen';
import { client as ciClient } from './api/ci/client.gen';
import { client as edgeClient } from './api/edge/client.gen';
import { client as deploymentsClient } from './api/deployments/client.gen';
import { client as eventsClient } from './api/events/client.gen';
import { client as githostClient } from './api/githost/client.gen';
import { client as idpClient } from './api/idp/client.gen';
import { client as maintenanceClient } from './api/maintenance/client.gen';
import { client as mirrorClient } from './api/mirror/client.gen';
import { client as networkAccessClient } from './api/network-access/client.gen';
import { client as observabilityClient } from './api/observability/client.gen';
import { client as orchestratorClient } from './api/orchestrator/client.gen';
import { client as projectsClient } from './api/projects/client.gen';
import { client as projectsDaemonClient } from './api/projects-daemon/client.gen';
import { client as releaseClient } from './api/release/client.gen';
import { client as systemClient } from './api/system/client.gen';
import { client as togglesClient } from './api/toggles/client.gen';
import { client as workspacesClient } from './api/workspaces/client.gen';
import { client as workspaceDaemonClient } from './api/workspace-daemon/client.gen';
import { provideHeyApiClient } from './api/projects/client/client.gen';
import { routes } from './app.routes';
import { gateSessionInterceptor, provideGateSession } from '$core/auth/gate-session';
import { DomainEvents } from '$core/events/domain-events';
import { PlatformOrigins, type PlatformApp } from '$core/platform/platform-origins';
import { provideAppUpdates } from '$core/updates/app-updates';
import { provideChunkReloadReset, reloadOnFailedImport } from '$core/updates/chunk-reload';
import { provideWorkReferences } from '$core/work/work-briefs';
import { environment } from '../environments/environment';

/**
 * Each generated client and the backend it calls. The workspace daemon is reached through
 * qits-workspaces' container proxy, so it calls qits-workspaces' origin; its store gives each call
 * the container's base (`/workspaces/container/<slot row id>`). The project desk's daemon is
 * reached through qits-projects' container proxy, whose paths its document spells in full
 * (`/projects/container/{projectId}/…`), so it calls qits-projects' origin. qits-artifacts answers on the
 * `registry` host (`HOST_LABELS`). The edge's client is not here: the edge answers its own documents
 * on every host, so its `baseUrl` stays empty and its calls go to the page's own origin (qits-2220).
 */
const CLIENTS = [
  [projectsClient, 'projects'],
  [githostClient, 'githost'],
  [eventsClient, 'events'],
  [maintenanceClient, 'maintenance'],
  [workspacesClient, 'workspaces'],
  [workspaceDaemonClient, 'workspaces'],
  [projectsDaemonClient, 'projects'],
  [ciClient, 'ci'],
  [systemClient, 'system'],
  [artifactsClient, 'artifacts'],
  [networkAccessClient, 'network-access'],
  [observabilityClient, 'observability'],
  [deploymentsClient, 'deployments'],
  [orchestratorClient, 'orchestrator'],
  [mirrorClient, 'mirror'],
  [togglesClient, 'toggles'],
  [idpClient, 'idp'],
  [releaseClient, 'release'],
] as const satisfies readonly (readonly [unknown, PlatformApp])[];

/**
 * Points each generated client at its backend's origin (`PlatformOrigins.api`), synchronously, as
 * the injector is created and so before any call. No call sends a cookie: `qitsBearerInterceptor`
 * signs each one with the bearer.
 */
function provideBackendOrigins() {
  return provideEnvironmentInitializer(() => {
    const origins = inject(PlatformOrigins);
    for (const [client, app] of CLIENTS) client.setConfig({ baseUrl: origins.api(app) });
  });
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // A lazy page whose file a release replaced loads its URL as a full page, once (qits-1686).
    provideRouter(routes, withNavigationErrorHandler(reloadOnFailedImport)),
    provideChunkReloadReset(),
    // The service worker keeps an open tab on a complete version across releases (qits-1686).
    provideAppUpdates(),
    provideClientHydration(),
    // Error records and Navigation spans; dark unless `main.ts` found a telemetry target.
    provideQitsIntegration(),
    // The bearer sign-in (epic qits-543): the idp's authorization code with PKCE, the bearer on
    // every platform call, the event stream through `fetch()`, WebSockets with the bearer as a
    // subprotocol. `auth/callback` is placed in `app.routes.ts`, outside the session guard.
    provideQitsBearerSignIn({
      clientId: environment.signInClientId,
      platformDomain: environment.platformDomain,
      callbackRoute: false,
    }),
    // A call the door's session gate refused renews the session silently and goes once more; the
    // gate is asked on its own at start, on a shown tab and on navigation (qits-3506).
    provideHttpClient(
      withFetch(),
      withInterceptors([qitsBearerInterceptor, gateSessionInterceptor]),
    ),
    provideGateSession(),
    // Each generated client sends its calls through this app's HttpClient.
    provideHeyApiClient(projectsClient),
    provideHeyApiClient(githostClient),
    provideHeyApiClient(eventsClient),
    provideHeyApiClient(maintenanceClient),
    provideHeyApiClient(workspacesClient),
    provideHeyApiClient(workspaceDaemonClient),
    provideHeyApiClient(projectsDaemonClient),
    provideHeyApiClient(ciClient),
    provideHeyApiClient(systemClient),
    provideHeyApiClient(artifactsClient),
    provideHeyApiClient(networkAccessClient),
    provideHeyApiClient(observabilityClient),
    provideHeyApiClient(deploymentsClient),
    provideHeyApiClient(orchestratorClient),
    provideHeyApiClient(mirrorClient),
    provideHeyApiClient(togglesClient),
    provideHeyApiClient(idpClient),
    provideHeyApiClient(edgeClient),
    provideHeyApiClient(releaseClient),
    provideBackendOrigins(),
    // A `qitsResource`'s `refreshOn` (qits-2145) reads the app's one live stream (qits-1270): the
    // library opens none of its own.
    { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
    // Work ids in commit subjects (`<qits-commit-message>`, qits-1897): their briefs through the
    // projects client above (`provideQitsWorkBriefs`), their links to this app's work item page.
    provideWorkReferences(),
    // `<qits-mermaid-diagram>` draws with mermaid, loaded lazily on the first diagram (the entity
    // page's ER diagram, qits-2014); without this it shows the definition as text.
    provideQitsMermaid(),
  ],
};
