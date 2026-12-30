import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as deploymentsClient } from '../../../../../../api/deployments/client.gen';
import { provideHeyApiClient } from '../../../../../../api/deployments/client/client.gen';
import { client as observabilityClient } from '../../../../../../api/observability/client.gen';
import { client as nodesClient } from '../../../../../../api/nodes/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { SelectedProject } from '$core/projects/selected-project';
import {
  deploymentsGoldenMaster,
  deploymentsGoldenMasters,
  isRecorded,
  nodesGoldenMaster,
} from '../../../../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../../../../testing/live-release';
import { DeploymentRequestPage } from './deployment-request.page';

/** Runs the effects a read starts on, then the generated client's few awaits. */
const settle = async () => {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  }
};

const DEPLOYED = 'a deployment request that deployed';
const HELD = 'a deployment request held for approval';
const HELD_FOR_DECLINE = 'a deployment request held for decline';
const IN_TIER = 'the deployments of an environment asked for by its name';

const CAN_WAIT = 'a held deployment request that can wait for a release request';
const WAITS = 'a held deployment request that waits for a release request';
const STARTED = 'a deployment request started by its criterion';
const CIRCLE = 'a held deployment request that another one waits for';

const REQUESTS = '/deployments/api/deployment-requests';
const TIER = '/deployments/api/deployments';
const SERVICES = '/nodes/api/services';

/**
 * One deployment request's page (qits-2322) on qits-deployments' recordings, for what a screenshot
 * cannot show: the writes and their refusals, the tiles a failed side read degrades, and which
 * domain events read the request again. The recorded requests and the tier's deployments share their
 * names (application `contract-app-00000001` in tier `contract-00000001`). The project's release requests are the shell's
 * (`ProjectReleaseRequests`), stood in for by a release request of the recorded repository.
 */
describe.skipIf(!isRecorded(DEPLOYED, 'getDeploymentRequest', deploymentsGoldenMasters))(
  'DeploymentRequestPage',
  () => {
    let http: HttpTestingController;
    let events: Subject<DomainEvent>;
    let streams: FakeLiveStreams;
    /** What was asked of the use of its containers. */
    let usage: string[];
    /** The answer to that. */
    let used: object;
    const releaseReload = vi.fn();
    const recorded = (state: string) => deploymentsGoldenMaster(state, 'getDeploymentRequest');

    beforeEach(() => {
      events = new Subject<DomainEvent>();
      used = { owners: [] };
      streams = new FakeLiveStreams();
      streams.exist = false;
      releaseReload.mockReset();
      const request = recorded(DEPLOYED).deploymentRequest;
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          streams.provider,
          provideRouter([
            {
              path: 'projects/:slug/deployments/requests/:requestId',
              component: DeploymentRequestPage,
            },
          ]),
          provideHttpClient(),
          provideHttpClientTesting(),
          provideHeyApiClient(deploymentsClient),
          provideHeyApiClient(nodesClient),
          provideHeyApiClient(observabilityClient),
          { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
          {
            provide: DomainEvents,
            useValue: {
              on: (names: readonly string[]) =>
                events.pipe(filter((event) => names.includes(event.name ?? ''))),
            },
          },
          {
            provide: SelectedProject,
            useValue: {
              project: signal({ slug: request.projectSlug }),
              slug: signal(request.projectSlug),
              url: signal(''),
            },
          },
          {
            provide: ProjectReleaseRequests,
            useValue: {
              state: signal('loaded'),
              requests: signal([
                {
                  repoName: request.repositoryName,
                  version: request.version,
                  mergedToMainAt: '2026-01-02T00:00:00Z',
                },
              ]),
              resource: { reload: releaseReload },
            },
          },
        ],
      });
      http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
      // What its containers use is asked too once an answer brings the deployment.
      reads('/observability/api/memory/containers');
      http.verify();
    });

    const reads = (path: string) =>
      http.match((req) => req.urlWithParams.split('?')[0] === path && req.method === 'GET');

    /** The page at the request of `state`, the request read answered (and the side reads too). */
    async function render(state: string, answerSides = true, services: object[] | number = []) {
      const id = recorded(state).deploymentRequest.id as string;
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(`/projects/p/deployments/requests/${id}`);
      await settle();
      http.expectOne(`${REQUESTS}/${id}`).flush(recorded(state));
      await settle();
      // Which services nodes-control runs: asked for a deployment with a container.
      for (const read of reads(SERVICES)) {
        if (typeof services === 'number') read.flush(null, { status: services, statusText: 'No' });
        else read.flush(services);
      }
      usage = reads('/observability/api/memory/containers').map((read) => {
        read.flush(used);
        return read.request.urlWithParams;
      });
      await settle();
      if (answerSides) {
        const [tier] = reads(TIER);
        expect(
          new URL(tier.request.urlWithParams, 'http://x').searchParams.get('environmentId'),
        ).toBe(recorded(state).deploymentRequest.environmentName);
        tier.flush(deploymentsGoldenMaster(IN_TIER, 'listDeployments'));
        await settle();
      }
      harness.fixture.detectChanges();
      return { id, harness, element: harness.routeNativeElement as HTMLElement };
    }

    const tile = (element: HTMLElement, id: string) =>
      element.querySelector(`[data-stage="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim();

    const button = (element: HTMLElement, label: RegExp) =>
      Array.from(element.querySelectorAll('button')).find((b) => label.test(b.textContent ?? ''))!;

    const alertText = (element: HTMLElement) =>
      Array.from(element.querySelectorAll('[role=alert]'))
        .filter((alert) => !alert.closest('.hidden'))
        .map((alert) => alert.textContent?.replace(/\s+/g, ' ').trim());

    /** Sends `sent` as one burst and lets the debounce pass. */
    async function after(...sent: DomainEvent[]) {
      vi.useFakeTimers();
      try {
        for (const event of sent) events.next(event);
        vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      } finally {
        vi.useRealTimers();
      }
      await settle();
    }

    const event = (name: string, payload: object): DomainEvent => ({
      name,
      payload: JSON.stringify(payload),
    });

    it('shows a deployed version running in its tier and merged', async () => {
      const { element } = await render(DEPLOYED);
      const request = recorded(DEPLOYED).deploymentRequest;
      expect(element.querySelector('h1')?.textContent?.trim()).toBe(
        `${request.version} · ${request.applicationName}`,
      );
      expect(tile(element, 'released')).toContain(`Released ${request.version}`);
      expect(tile(element, 'tier')).toContain('Running in contract-00000001');
      expect(tile(element, 'tier')).toContain('reached');
      expect(tile(element, 'merged')).toContain('2 Jan 2026 00:00:00Z');
      expect(element.textContent).toContain('Gate met');
      expect(element.querySelector('pre')).toBeNull();
      const commit = element.querySelector('code[title]');
      expect(commit?.getAttribute('title')).toBe(recorded(DEPLOYED).deployment.commitSha);
      expect(commit?.textContent?.trim()).toBe(recorded(DEPLOYED).deployment.commitSha.slice(0, 7));
    });

    it('asks what the containers of its application use, once it was deployed (nodes-146)', async () => {
      await render(DEPLOYED);
      const { applicationName } = recorded(DEPLOYED).deploymentRequest;
      expect(usage).toHaveLength(1);
      expect(usage[0]).toContain(`?kind=deployment&id=${applicationName}`);
    });

    it('knows its containers by the commit of the deployment, not by the release version (nodes-146)', async () => {
      const { deployment, deploymentRequest } = recorded(DEPLOYED);
      expect(deployment.commitSha).not.toBe(deploymentRequest.version);
      const container = (id: string, version: string) => ({
        id,
        name: `box-${id}`,
        node: 'alpha',
        version,
        state: 'running',
        seenAt: '2026-12-30T11:00:05Z',
        use: { running: 1, oomKills: 0, limitHits: 0 },
      });
      const versions = [deployment.commitSha, 'b'.repeat(40)].map((version) => ({
        version,
        use: { running: 1, oomKills: 0, limitHits: 0 },
      }));
      used = {
        measuredAt: '2026-12-30T11:00:05Z',
        owners: [
          {
            kind: 'deployment',
            id: deploymentRequest.applicationName,
            use: { running: 2, oomKills: 0, limitHits: 0 },
            versions,
            containers: [
              container('own', versions[0].version),
              container('old', versions[1].version),
            ],
          },
        ],
      };
      const { element } = await render(DEPLOYED);
      const [own, all] = [...element.querySelectorAll('app-container-use app-use-figures')];
      expect(own.textContent).toContain('on alpha');
      expect(own.querySelector('ul')).toBeNull();
      expect(all.querySelectorAll('li')).toHaveLength(2);
    });

    it('asks nothing of it before a deployment (nodes-146)', async () => {
      await render(HELD);
      expect(usage).toEqual([]);
    });

    it('leads from the container to the page of its service in Nodes (qits-5769)', async () => {
      const name = recorded(DEPLOYED).deployment.containerName;
      const [service] = nodesGoldenMaster(
        'a service that was taken over, asked by an admin',
        'listServices',
      );
      // Derived: the recorded service has another name than the recorded deployment.
      const { element } = await render(DEPLOYED, true, [{ ...service, name }]);
      const link = element.querySelector('[data-service]');
      expect(link?.textContent?.trim()).toBe(name);
      expect(link?.getAttribute('href')).toBe(`/nodes/-/services/${service.id}`);
    });

    it.each([
      ['another consumer has one of that name', 'consumer'],
      ['nodes-control does not run it', 'none'],
      ['nodes-control does not answer', 'away'],
    ])('renders plain text for the service when %s (qits-5352)', async (_, why) => {
      const name = recorded(DEPLOYED).deployment.containerName;
      const [service] = nodesGoldenMaster(
        'a service that was taken over, asked by an admin',
        'listServices',
      );
      const services =
        why === 'away' ? 503 : why === 'none' ? [] : [{ ...service, name, consumer: 'other' }];
      const { element } = await render(DEPLOYED, true, services);
      expect(element.querySelector('[data-service]')).toBeNull();
      expect(element.textContent).toContain(name);
      expect(alertText(element)).toEqual([]);
    });

    it('degrades only the tiles whose reads failed', async () => {
      const { element } = await render(DEPLOYED, false);
      reads(TIER)[0].flush(null, { status: 500, statusText: 'Server Error' });
      await settle();
      const { environmentName } = recorded(DEPLOYED).deploymentRequest;
      expect(tile(element, 'tier')).toContain(`Running in ${environmentName}`);
      expect(tile(element, 'tier')).toContain('the tier’s deployments could not be read');
      expect(element.textContent).toContain('Gate met');
      expect(alertText(element)).toEqual([]);
    });

    it('approves a held request on the second press and shows the answer in its place', async () => {
      const { id, element } = await render(HELD);
      expect(element.textContent).toContain('Held for manual deployment');
      expect(element.textContent).toContain('No deployment was queued for this request.');
      expect(element.textContent).toContain(
        'A decline is final — the release request ends WITHDRAWN.',
      );
      button(element, /^\s*Approve\s*$/).click();
      await settle();
      expect(http.match(`${REQUESTS}/${id}/approve`)).toHaveLength(0);
      button(element, /Confirm approve\?/).click();
      await settle();
      const approve = http.expectOne(`${REQUESTS}/${id}/approve`);
      expect(approve.request.method).toBe('POST');
      approve.flush(deploymentsGoldenMaster(HELD, 'approveDeploymentRequest'));
      await settle();
      TestBed.tick();
      expect(element.textContent).toContain('Approved by an-operator');
      expect(element.textContent).toContain('Queued');
      expect(reads(`${REQUESTS}/${id}`)).toHaveLength(0);
    });

    it('declines with the note typed, then clears it', async () => {
      const { id, element } = await render(HELD_FOR_DECLINE);
      const input = element.querySelector('input') as HTMLInputElement;
      input.value = 'the change is wrong';
      input.dispatchEvent(new Event('input'));
      button(element, /^\s*Decline\s*$/).click();
      await settle();
      button(element, /Confirm decline\?/).click();
      await settle();
      const decline = http.expectOne(`${REQUESTS}/${id}/decline`);
      expect(decline.request.body).toEqual({ note: 'the change is wrong' });
      decline.flush(deploymentsGoldenMaster(HELD_FOR_DECLINE, 'declineDeploymentRequest'));
      await settle();
      TestBed.tick();
      expect(element.textContent).toContain('Declined by an-operator at');
      expect(element.querySelector('input')).toBeNull();
    });

    it('says a 409 means somebody settled it first, and reads the request again', async () => {
      const { id, element } = await render(HELD);
      button(element, /^\s*Approve\s*$/).click();
      await settle();
      button(element, /Confirm approve\?/).click();
      await settle();
      http
        .expectOne(`${REQUESTS}/${id}/approve`)
        .flush(null, { status: 409, statusText: 'Conflict' });
      await settle();
      TestBed.tick();
      expect(alertText(element)).toEqual([
        'This request is no longer held: somebody settled it first. Reading it again.',
      ]);
      const [again] = reads(`${REQUESTS}/${id}`);
      expect(again).toBeDefined();
      again.flush(recorded(HELD));
      await settle();
    });

    it('names a refused decline beside the buttons, the page kept', async () => {
      const { id, element } = await render(HELD);
      button(element, /^\s*Decline\s*$/).click();
      await settle();
      button(element, /Confirm decline\?/).click();
      await settle();
      const decline = http.expectOne(`${REQUESTS}/${id}/decline`);
      expect(decline.request.body).toBeNull();
      decline.flush(null, { status: 404, statusText: 'Not Found' });
      await settle();
      TestBed.tick();
      expect(alertText(element)).toEqual(['Could not decline: no such deployment request.']);
      expect(element.textContent).toContain('Held for manual deployment');
    });

    it('keeps Approve and Decline while it waits, and approves all the same', async () => {
      const { id, element } = await render(WAITS);
      expect(element.textContent).toContain('Held, starts by itself');
      expect(button(element, /^\s*Approve\s*$/).disabled).toBe(false);
      expect(button(element, /^\s*Decline\s*$/).disabled).toBe(false);
      button(element, /^\s*Approve\s*$/).click();
      await settle();
      button(element, /Confirm approve\?/).click();
      await settle();
      // Nothing about the automatic start can be pressed while the approval is on its way.
      expect(button(element, /^\s*Change\s*$/).disabled).toBe(true);
      http
        .expectOne(`${REQUESTS}/${id}/approve`)
        .flush(deploymentsGoldenMaster(WAITS, 'approveDeploymentRequest'));
      await settle();
      TestBed.tick();
      expect(element.textContent).toContain('Approved by an-operator');
      expect(element.querySelector('app-deployment-auto-start')).toBeNull();
    });

    it('says that a deployment started by itself, not who approved it', async () => {
      const { element } = await render(STARTED);
      const text = element.textContent?.replace(/\s+/g, ' ');
      expect(text).toContain('Started by itself: release request qprgs-rr-203 is FINALIZED');
      expect(text).not.toContain('Approved by');
      expect(text).not.toContain('auto-resolve');
      expect(button(element, /Approve/)).toBeUndefined();
    });

    it('shows a set condition from the answer, without a second read', async () => {
      const { id, element } = await render(CAN_WAIT);
      const field = element.querySelector<HTMLInputElement>('#auto-start-release-request')!;
      field.value = 'qprgs-rr-203';
      field.dispatchEvent(new Event('input'));
      await settle();
      button(element, /Set automatic start/).click();
      await settle();
      expect(button(element, /^\s*Approve\s*$/).disabled).toBe(true);
      http
        .expectOne(`${REQUESTS}/${id}/auto-resolve`)
        .flush(deploymentsGoldenMaster(CAN_WAIT, 'setAutoResolve'));
      await settle();
      TestBed.tick();
      expect(element.textContent).toContain('Held, starts by itself');
      expect(button(element, /^\s*Approve\s*$/).disabled).toBe(false);
      expect(reads(`${REQUESTS}/${id}`)).toHaveLength(0);
    });

    it('reads the request again after a 409, and keeps the refusal when it is no longer held', async () => {
      const { id, element } = await render(CAN_WAIT);
      const field = element.querySelector<HTMLInputElement>('#auto-start-release-request')!;
      field.value = 'qprgs-rr-203';
      field.dispatchEvent(new Event('input'));
      await settle();
      button(element, /Set automatic start/).click();
      await settle();
      const refusal = deploymentsGoldenMaster(CIRCLE, 'setAutoResolve');
      http
        .expectOne(`${REQUESTS}/${id}/auto-resolve`)
        .flush(refusal, { status: 409, statusText: 'Conflict' });
      await settle();
      expect(alertText(element)).toEqual([refusal.message]);
      // Meanwhile somebody approved it.
      reads(`${REQUESTS}/${id}`)[0].flush(
        deploymentsGoldenMaster(WAITS, 'approveDeploymentRequest'),
      );
      await settle();
      TestBed.tick();
      expect(element.textContent).toContain('Approved by an-operator');
      expect(alertText(element)).toEqual([refusal.message]);
      expect(element.querySelector('form')).toBeNull();
    });

    it('says when no deployment request has the id', async () => {
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/projects/p/deployments/requests/nope');
      await settle();
      http.expectOne(`${REQUESTS}/nope`).flush(null, { status: 404, statusText: 'Not Found' });
      await settle();
      harness.fixture.detectChanges();
      const element = harness.routeNativeElement as HTMLElement;
      const missing = Array.from(element.querySelectorAll('p')).find((p) =>
        p.textContent?.includes('No deployment request nope.'),
      );
      expect(missing?.classList.contains('hidden')).toBe(false);
      expect(element.querySelector('ui-load-failure')?.classList.contains('hidden')).toBe(true);
    });

    it('reads the request and the tier again after its own events only', async () => {
      const { id } = await render(DEPLOYED);
      const request = recorded(DEPLOYED).deploymentRequest;
      await after(
        event('DeploymentActive', { applicationName: 'qits-other', version: '1' }),
        event('DeploymentRequestDeclined', { deploymentRequestId: 'another' }),
        event('SoftwareRelease', { repository: 'elsewhere-service', version: '1' }),
      );
      expect(reads(`${REQUESTS}/${id}`)).toHaveLength(0);
      expect(reads(TIER)).toHaveLength(0);
      // Any deployment may have moved a service to nodes-control.
      reads(SERVICES).forEach((read) => read.flush([]));
      for (const sent of [
        event('DeploymentStarted', { applicationName: request.applicationName, version: '2' }),
        event('DeploymentRequestDeclined', { deploymentRequestId: id }),
        event('SoftwareRelease', { repository: request.repositoryName, version: '2' }),
      ]) {
        await after(sent);
        const [again] = reads(`${REQUESTS}/${id}`);
        expect(again).toBeDefined();
        again.flush(recorded(DEPLOYED));
        const [tier] = reads(TIER);
        expect(tier).toBeDefined();
        tier.flush(deploymentsGoldenMaster(IN_TIER, 'listDeployments'));
        await settle();
      }
    });

    it('reads the request and the tier again when the live stream names its application (qits-5603)', async () => {
      streams.exist = true;
      const LIVE = '/deployments/api/live';
      const { id, applicationName } = recorded(DEPLOYED).deploymentRequest;
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(`/projects/p/deployments/requests/${id}`);
      const answer = async () => {
        await settle();
        const again = reads(`${REQUESTS}/${id}`);
        again.forEach((read) => read.flush(recorded(DEPLOYED)));
        await settle();
        reads(SERVICES).forEach((read) => read.flush([]));
        const tier = reads(TIER);
        tier.forEach((read) => read.flush(deploymentsGoldenMaster(IN_TIER, 'listDeployments')));
        await settle();
        return [again.length, tier.length];
      };
      streams.open(LIVE)[0].tell({ kind: 'ready' });
      expect(await answer()).toEqual([1, 1]);
      streams.open(LIVE)[0].tell({ kind: 'deployments', ids: ['qits-other'] });
      await after(event('DeploymentStarted', { applicationName, version: '2' }));
      expect(await answer()).toEqual([0, 0]);
      streams.open(LIVE)[0].tell({ kind: 'deployments', ids: ['qits-other', applicationName!] });
      expect(await answer()).toEqual([1, 1]);
      streams.reconnect(LIVE);
      expect(await answer()).toEqual([1, 1]);
      expect(streams.open()).toHaveLength(1);
    });

    it('reads all three again on Refresh', async () => {
      const { id, element } = await render(DEPLOYED);
      button(element, /Refresh/).click();
      await settle();
      reads(`${REQUESTS}/${id}`)[0].flush(recorded(DEPLOYED));
      reads(TIER)[0].flush(deploymentsGoldenMaster(IN_TIER, 'listDeployments'));
      expect(releaseReload).toHaveBeenCalledTimes(1);
      await settle();
    });
  },
);
