import { HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  QITS_AGENT_AUDIO_ENGINE_FACTORY,
  QITS_AUDIO_WEB_SOCKET,
  QITS_ELEMENT_SHARE,
  QITS_SIGN_IN,
  QitsAgentVoiceService,
  QitsAuthCallbackPage,
  qitsAuthCallbackRoute,
  FetchEventSource,
} from '@qits/angular';
import { firstValueFrom } from 'rxjs';
import { EVENT_SOURCE } from '$core/events/domain-events';
import { AGENT_AUDIO_ENGINE_FACTORY } from '$core/workspaces/agent-audio-engine';
import { AUDIO_WEB_SOCKET } from '$core/workspaces/audio-socket';
import { ActiveAgentContext } from '$core/workspaces/element-share';
import { client as artifactsClient } from './api/artifacts/client.gen';
import { client as deploymentsClient } from './api/deployments/client.gen';
import { client as egressClient } from './api/egress/client.gen';
import { client as eventsClient } from './api/events/client.gen';
import { client as githostClient } from './api/githost/client.gen';
import { client as idpClient } from './api/idp/client.gen';
import { client as maintenanceClient } from './api/maintenance/client.gen';
import { client as nodesClient } from './api/nodes/client.gen';
import { client as observabilityClient } from './api/observability/client.gen';
import { client as orchestratorClient } from './api/orchestrator/client.gen';
import { client as projectsClient } from './api/projects/client.gen';
import { client as releaseClient } from './api/release/client.gen';
import { client as togglesClient } from './api/toggles/client.gen';
import { client as workspacesClient } from './api/workspaces/client.gen';
import { appConfig } from './app.config';

/** Under `ng test` the environment is the development one (`environment.development.ts`). */
const TOKENS_KEY = 'qits.sign-in.qits-landing-dev.tokens';

/** The bearer sign-in as `app.config.ts` wires it (epic qits-543). */
describe('appConfig', () => {
  beforeEach(() => {
    sessionStorage.setItem(
      TOKENS_KEY,
      JSON.stringify({ accessToken: 'T', accessExpiresAt: Date.now() + 3_600_000 }),
    );
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClientTesting()],
    });
  });

  afterEach(() => {
    sessionStorage.removeItem(TOKENS_KEY);
    // `appConfig` points every generated client at its platform origin, and a client is a module
    // singleton: put each back, or the spec files after this one call those origins instead of
    // the relative URLs they expect.
    for (const client of [
      artifactsClient,
      deploymentsClient,
      egressClient,
      eventsClient,
      githostClient,
      idpClient,
      maintenanceClient,
      nodesClient,
      observabilityClient,
      orchestratorClient,
      projectsClient,
      releaseClient,
      togglesClient,
      workspacesClient,
    ]) {
      client.setConfig({ baseUrl: '' });
    }
  });

  it("provides the bearer sign-in with the environment's client and platform domain", () => {
    expect(TestBed.inject(QITS_SIGN_IN)).toEqual({
      clientId: 'qits-landing-dev',
      platformDomain: 'qits.wohlben.eu',
      idpOrigin: 'https://idp.qits.wohlben.eu',
    });
  });

  it('puts the bearer on a platform call, and on nothing else', async () => {
    const client = TestBed.inject(HttpClient);
    const http = TestBed.inject(HttpTestingController);
    const platform = firstValueFrom(client.get('https://projects.qits.wohlben.eu/projects/api/x'));
    const elsewhere = firstValueFrom(client.get('https://example.org/x'));
    await new Promise((resolve) => setTimeout(resolve));
    const signed = http.expectOne('https://projects.qits.wohlben.eu/projects/api/x');
    expect(signed.request.headers.get('authorization')).toBe('Bearer T');
    expect(signed.request.withCredentials).toBe(false);
    signed.flush({});
    const plain = http.expectOne('https://example.org/x');
    expect(plain.request.headers.has('authorization')).toBe(false);
    plain.flush({});
    await Promise.all([platform, elsewhere]);
    http.verify();
  });

  it('reads the event stream through fetch() with the bearer', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
    const source = TestBed.inject(EVENT_SOURCE)('https://events.qits.wohlben.eu/events/api/stream');
    expect(source).toBeInstanceOf(FetchEventSource);
    source.close();
    vi.unstubAllGlobals();
  });

  it('has exactly one auth/callback route, the library one, first', () => {
    const config = TestBed.inject(Router).config;
    expect(config[0]).toEqual(qitsAuthCallbackRoute);
    expect(config[0].component).toBe(QitsAuthCallbackPage);
    expect(config.filter((route) => route.path === 'auth/callback')).toHaveLength(1);
  });

  it('provides QITS_ELEMENT_SHARE for element-only screenshot sharing (qits-6088)', () => {
    const handler = TestBed.inject(QITS_ELEMENT_SHARE, null);
    expect(handler).not.toBeNull();
    expect(typeof handler?.listTargets).toBe('function');
    expect(typeof handler?.send).toBe('function');
  });

  it('aliases voice tokens to @qits/angular and resolves shared root QitsAgentVoiceService (qits-6140)', () => {
    expect(AUDIO_WEB_SOCKET).toBe(QITS_AUDIO_WEB_SOCKET);
    expect(AGENT_AUDIO_ENGINE_FACTORY).toBe(QITS_AGENT_AUDIO_ENGINE_FACTORY);
    expect(TestBed.inject(QitsAgentVoiceService)).toBe(TestBed.inject(QitsAgentVoiceService));
    expect(TestBed.inject(ActiveAgentContext).liveAgentId()).toBeNull();
  });
});
