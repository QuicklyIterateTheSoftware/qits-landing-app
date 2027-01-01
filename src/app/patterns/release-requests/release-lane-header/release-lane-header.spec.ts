import type { ReleaseRequestState } from '../../../api/release';
import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHeyApiClient as provideIdpClient } from '../../../api/idp/client/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient as provideWorkspacesClient } from '../../../api/workspaces/client/client.gen';
import { ME, provideSignedInAs, SOMEBODY, SUBJECTS_URL } from '../../../../testing/adhoc';
import {
  workspacesGoldenMaster,
  workspacesGoldenMasters,
} from '../../../../testing/golden-masters';
import {
  answerWithGaps,
  branchSource,
  frozenRequest,
  mainSource,
  queuedRequest,
} from '../../../../testing/release-request';
import type { BranchLane } from '$core/release-requests/branch-boxes';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import { ReleaseLaneHeader } from './release-lane-header';

/**
 * A request frozen by the soft feature freeze (epic qits-1580): `main`, which never counts, and
 * three branches naming work items, which do.
 */
const frozen = frozenRequest();

/** The request queued behind it, with `main` and one branch of its own. */
const queued = queuedRequest();

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ReleaseLaneHeader', () => {
  let http: HttpTestingController;
  /** The page the header sits on, which shows what a change answered. */
  let open: { put: ReturnType<typeof vi.fn>; reload: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    open = { put: vi.fn(), reload: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: OPEN_RELEASE_REQUEST, useValue: open },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        provideWorkspacesClient(workspacesClient),
        provideIdpClient(idpClient),
        ...provideSignedInAs(ME),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function chips(request: ReleaseRequest, lane: BranchLane): (string | undefined)[] {
    const fixture = TestBed.createComponent(ReleaseLaneHeader);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('lane', lane);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return [...element.querySelectorAll('ui-chip')].map((chip) => chip.textContent?.trim());
  }

  it('marks a source that counts toward the feature freeze, and not one that never counts', () => {
    expect(chips(frozen, { label: 'ticket/qits-12', kind: 'source' })).toEqual(['counted']);
    expect(chips(frozen, { label: 'main', kind: 'source' })).toEqual([]);
  });

  it('marks a source that joined the frozen request by its id', () => {
    // A fourth counted branch named onto the request while it was frozen: an explicit join.
    const joined = frozenRequest({
      sources: [...frozen.sources, branchSource('ticket/qits-16', { explicitJoin: true })],
    });
    expect(chips(joined, { label: 'ticket/qits-16', kind: 'source' })).toEqual([
      'counted',
      'joined',
    ]);
  });

  it('marks nothing on a lane that is not a source', () => {
    expect(chips(frozen, { label: frozen.backingBranch ?? '', kind: 'backing' })).toEqual([]);
  });

  describe('Branch owner (qits-6176)', () => {
    const STANDING = 'a running standing agent';
    const STANDING_ID = workspacesGoldenMasters.operation(STANDING, 'getAgent').params['agentId'];
    const STANDING_TOKEN = 'tok-project-agent-contract-developer';

    function renderLane(request: ReleaseRequest, lane: BranchLane) {
      const fixture = TestBed.createComponent(ReleaseLaneHeader);
      fixture.componentRef.setInput('request', request);
      fixture.componentRef.setInput('lane', lane);
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const owner = () => element.querySelector<HTMLElement>('[data-source-owner]');
      return { fixture, element, owner };
    }

    it('renders plain and service-principal owners top-right with truncation and full-name tooltip', () => {
      const request = frozenRequest({
        sources: [
          { ...mainSource(), addedBy: 'a-person', addedByAgentId: null },
          branchSource('maintenance/deps-bump-very-long-branch-name', {
            addedBy: 'dev-qits-maintenance-goservice',
            addedByAgentId: null,
          }),
        ],
      });

      const mainView = renderLane(request, { label: 'main', kind: 'source' });
      expect(mainView.owner()?.textContent?.trim()).toBe('a-person');
      expect(mainView.owner()?.getAttribute('title')).toBe('a-person');

      const serviceView = renderLane(request, {
        label: 'maintenance/deps-bump-very-long-branch-name',
        kind: 'source',
      });
      const ownerEl = serviceView.owner();
      expect(ownerEl?.textContent?.trim()).toBe('dev-qits-maintenance-goservice');
      expect(ownerEl?.getAttribute('title')).toBe('dev-qits-maintenance-goservice');
      expect(ownerEl?.className).toContain('max-w-[55%]');
      expect(ownerEl?.className).toContain('shrink-0');
      expect(ownerEl?.className).toContain('truncate');

      const branchEl = serviceView.element.querySelector('p');
      expect(branchEl?.className).toContain('min-w-0');
      expect(branchEl?.className).toContain('flex-1');
      expect(branchEl?.className).toContain('truncate');
      expect(branchEl?.parentElement?.className).toContain('flex');
      expect(branchEl?.parentElement?.className).toContain('justify-between');
    });

    it('renders an agent-owned source via <app-agent-name> without a conflicting outer title', async () => {
      const request = frozenRequest({
        sources: [
          mainSource(),
          branchSource('ticket/qits-12', {
            addedBy: STANDING_TOKEN,
            addedByAgentId: STANDING_ID,
          }),
        ],
      });

      const { fixture, owner } = renderLane(request, { label: 'ticket/qits-12', kind: 'source' });
      expect(owner()?.getAttribute('title')).toBeNull();
      expect(owner()?.querySelector('app-agent-name')).not.toBeNull();

      await settle();
      const agent = workspacesGoldenMaster(STANDING, 'getAgent');
      http.expectOne(`/workspaces/api/agents/${encodeURIComponent(STANDING_ID)}`).flush(agent);
      await settle();
      fixture.detectChanges();

      const trigger = owner()?.querySelector<HTMLButtonElement>('button.app-agent-trigger');
      expect(trigger?.textContent?.trim()).toBe('developer');
      expect(trigger?.getAttribute('aria-expanded')).toBe('false');
      expect(owner()?.getAttribute('title')).toBeNull();

      trigger!.click();
      fixture.detectChanges();
      await settle();
      http.expectOne(`/workspaces/api/agents/${encodeURIComponent(STANDING_ID)}`).flush(agent);
      await settle();
      fixture.detectChanges();

      expect(trigger?.getAttribute('aria-expanded')).toBe('true');
      expect(owner()?.querySelector('.app-agent-panel')?.textContent).toContain('developer');
    });

    it('resolves a human user UUID owner via People to a linked username without a conflicting outer title', async () => {
      const request = frozenRequest({
        sources: [
          mainSource(),
          branchSource('ticket/qits-12', {
            addedBy: SOMEBODY,
            addedByAgentId: null,
          }),
        ],
      });

      const { fixture, owner } = renderLane(request, { label: 'ticket/qits-12', kind: 'source' });
      expect(owner()?.getAttribute('title')).toBeNull();

      await settle();
      http.expectOne(SUBJECTS_URL).flush([{ subject: SOMEBODY, username: 'dana.weber' }]);
      await settle();
      fixture.detectChanges();

      const link = owner()?.querySelector<HTMLAnchorElement>('app-agent-name qits-text-ref a');
      expect(link?.textContent?.trim()).toBe('dana.weber');
      expect(link?.getAttribute('href')).toBe(`/people/${SOMEBODY}`);
      expect(owner()?.getAttribute('title')).toBeNull();
    });

    it('omits the owner slot for backing lanes, implicit tag sources, and null or blank addedBy', () => {
      const request = frozenRequest({
        sources: [
          mainSource(),
          branchSource('2026.1208.170000', {
            kind: 'RELEASED_TAG',
            implicit: true,
            addedBy: null,
            addedByAgentId: null,
          }),
          branchSource('ticket/qits-null', {
            addedBy: null,
            addedByAgentId: null,
          }),
          branchSource('ticket/qits-blank', {
            addedBy: '   ',
            addedByAgentId: null,
          }),
          answerWithGaps(branchSource('ticket/qits-missing'), {
            addedBy: undefined,
            addedByAgentId: undefined,
          }),
        ],
      });

      expect(
        renderLane(request, { label: request.backingBranch ?? '', kind: 'backing' }).owner(),
      ).toBeNull();
      expect(renderLane(request, { label: '2026.1208.170000', kind: 'source' }).owner()).toBeNull();
      expect(renderLane(request, { label: 'ticket/qits-null', kind: 'source' }).owner()).toBeNull();
      expect(
        renderLane(request, { label: 'ticket/qits-blank', kind: 'source' }).owner(),
      ).toBeNull();
      expect(
        renderLane(request, { label: 'ticket/qits-missing', kind: 'source' }).owner(),
      ).toBeNull();
    });
  });

  describe('Move to next request (qits-1665)', () => {
    const MOVE = releaseUrl(frozen, '/sources/move');

    function header(request: ReleaseRequest, label: string, mainBranch?: string) {
      const fixture = TestBed.createComponent(ReleaseLaneHeader);
      fixture.componentRef.setInput('request', request);
      fixture.componentRef.setInput('lane', { label, kind: 'source' });
      if (mainBranch) fixture.componentRef.setInput('mainBranch', mainBranch);
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const button = (name: string) =>
        [...element.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === name);
      return { fixture, element, button };
    }

    /** Presses the action, types `reason` and presses Move. */
    async function moveWith(view: ReturnType<typeof header>, reason: string) {
      if (view.button('Move to next request')) {
        view.button('Move to next request')!.click();
        view.fixture.detectChanges();
      }
      const input = view.element.querySelector('input')!;
      input.value = reason;
      input.dispatchEvent(new Event('input'));
      view.fixture.detectChanges();
      view.button('Move')!.click();
      await settle();
    }

    async function settled(view: ReturnType<typeof header>) {
      await settle();
      await view.fixture.whenStable();
      view.fixture.detectChanges();
    }

    it('is offered on a branch of a shared open request, never on main', () => {
      expect(header(frozen, 'ticket/qits-12').button('Move to next request')).toBeDefined();
      expect(header(frozen, 'main').button('Move to next request')).toBeUndefined();
    });

    it('is not offered on a request queued behind another, nor on its only branch', () => {
      expect(header(queued, 'ticket/qits-13').button('Move to next request')).toBeUndefined();
    });

    it('is offered while a source is missing, never on a queued request (qits-5171)', () => {
      const offered = (state: ReleaseRequestState) =>
        header({ ...frozen, state }, 'ticket/qits-12').button('Move to next request');
      expect(offered('SOURCE_MISSING')).toBeDefined();
      expect(offered('QUEUED')).toBeUndefined();
    });

    it('keeps off the repository’s own default branch', () => {
      const view = header(frozen, 'ticket/qits-12', 'ticket/qits-12');
      expect(view.button('Move to next request')).toBeUndefined();
    });

    it('asks for a reason before it moves, and sends it with the branch', async () => {
      const view = header(frozen, 'ticket/qits-12');
      view.button('Move to next request')!.click();
      view.fixture.detectChanges();
      expect(view.button('Move')!.disabled).toBe(true);
      await moveWith(view, ' It conflicts. ');
      const call = http.expectOne(MOVE);
      expect(call.request.body).toEqual({ branch: 'ticket/qits-12', reason: 'It conflicts.' });
      // The answer: the frozen request without the branch, and the queued one with it.
      const kept = frozen.sources.filter((source) => source.name !== 'ticket/qits-12');
      call.flush({
        from: { ...frozen, sources: kept },
        to: { ...queued, sources: [...queued.sources, branchSource('ticket/qits-12')] },
      });
      await settled(view);
      expect(view.element.querySelector('[role="alert"]')).toBeNull();
      expect(view.button('Move')).toBeUndefined();
      // Both requests the answer names go to the page, which shows the one on show.
      expect(open.put.mock.calls.map(([request]) => request.qualifiedId)).toEqual([
        frozen.qualifiedId,
        queued.qualifiedId,
      ]);
      expect(open.put.mock.calls[0][0].sources).toEqual(kept);
    });

    it('says why a move was refused, in the service’s words', async () => {
      const view = header(frozen, 'ticket/qits-12');
      await moveWith(view, 'It conflicts.');
      http
        .expectOne(MOVE)
        .flush({ message: 'Not open to change' }, { status: 409, statusText: 'Conflict' });
      await settled(view);
      expect(view.element.querySelector('[role="alert"]')?.textContent).toContain(
        'Not moved — 409 Not open to change.',
      );
      expect(view.button('Move to next request')).toBeDefined();
    });

    it('hides the action once the service says this viewer may not move', async () => {
      const view = header(frozen, 'ticket/qits-12');
      await moveWith(view, 'It conflicts.');
      http
        .expectOne(MOVE)
        .flush({ message: 'Not allowed' }, { status: 403, statusText: 'Forbidden' });
      await settled(view);
      expect(view.element.querySelector('[role="alert"]')?.textContent).toContain('403');
      expect(view.button('Move to next request')).toBeUndefined();
    });
  });
});
