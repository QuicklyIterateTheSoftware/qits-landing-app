import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { AdhocActions, type AdhocTarget } from './adhoc-actions';

const RESOLVING = 'an adhoc agent that resolves its work before its removal';
const STAYED = 'an adhoc agent that stayed with its leftover work';
const RUNNING = 'a running adhoc agent';

/** As long as qits-workspaces makes a reason: four things that are left, then how many more. */
const LONG =
  'it ended its turn, and still has work that is not pushed: uncommitted changes in qits-ci-service; ' +
  'uncommitted changes in qits-platform-access-monorepo; 3 unpushed commit(s) in qits-landing-app on ' +
  'external/fox-pictures (folder /workspace/agents/fox/qits-qits/components/qits-landing/qits-landing-app); ' +
  '1 unpushed commit(s) in wrapper on external/fox; and 7 more';

const REPLACEMENT_ID = '00000000-0000-4000-8000-0000000000b2';
const COMPLETED_TRANSITION = {
  status: 'COMPLETED',
  targetHarness: 'AGY',
  replacementAgentId: REPLACEMENT_ID,
  handover: '## Handover\n- Branch external/fox pushed\n- Next: finish remaining checks',
  handoverAt: '2026-01-01T00:02:00Z',
} as const;

/**
 * Screenshots of the verbs on an ad-hoc agent (qits-5852), as wide as on a desktop's agent page and
 * on a phone: its removal refused for work that is not pushed, with the agent offered to resolve it;
 * that removal under way; an agent that stayed; and a completed harness transition with replacement
 * link and preserved handover (qits-5993). Agents and refusal are qits-workspaces' recordings; the
 * long reason is the recorded agent's with more left, which no recording holds.
 */
describe('AdhocActions (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'agents/:agentId', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    vi.useRealTimers();
    http.verify();
    await page.viewport(800, 600);
  });

  async function shown(
    width: number,
    state: string,
    change: Partial<AdhocTarget> = {},
    removed = false,
  ) {
    await page.viewport(width, 700);
    const agent: AdhocTarget = await goldenMaster(state, 'getAgent', 'qits-workspaces');
    const fixture = TestBed.createComponent(AdhocActions);
    fixture.componentRef.setInput('agents', [{ ...agent, ...change }]);
    fixture.componentRef.setInput('host', 'contract-laptop');
    fixture.componentRef.setInput('removed', removed);
    const element = fixture.nativeElement as HTMLElement;
    element.style.padding = '1rem';
    const settled = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    await settled();
    return { frame: page.elementLocator(element), settled, agent };
  }

  for (const [size, width] of [
    ['desktop', 1000],
    ['phone', 390],
  ] as const) {
    it(`offers that the agent resolves what refused its removal (${size})`, async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T00:04:00Z') });
      const { frame, settled, agent } = await shown(width, STAYED, { removal: null });
      await userEvent.click(frame.getByRole('button', { name: 'Remove' }));
      vi.setSystemTime(new Date('2026-01-01T00:04:05Z')); // no double click
      await userEvent.click(frame.getByRole('button', { name: 'Confirm remove?' }));
      await settled();
      http
        .expectOne((r) => r.method === 'DELETE' && r.url.includes(`/${agent.agentId}?`))
        .flush(await goldenMaster(RUNNING, 'removeAdhocAgent', 'qits-workspaces'), {
          status: 409,
          statusText: 'Conflict',
        });
      await settled();
      await expect
        .element(frame.getByRole('button', { name: 'The agent resolves it' }))
        .toBeVisible();
      await commands.parkPointer();
      await expect.element(frame).toMatchScreenshot(`refused-${size}`, { kind: 'DATA' });
    });

    it(`says that the agent is removed later, and keeps it on request (${size})`, async () => {
      const { frame } = await shown(width, RESOLVING);
      await expect.element(frame.getByRole('button', { name: 'Keep it' })).toBeVisible();
      await expect.element(frame).toMatchScreenshot(`resolving-${size}`, { kind: 'DATA' });
    });

    it(`says why the agent stayed, also at length (${size})`, async () => {
      const { frame } = await shown(width, STAYED, {
        removal: { askedAt: '2026-01-01T00:00:00Z', keptBecause: LONG },
      });
      await expect.element(frame.getByText('and 7 more')).toBeVisible();
      await expect.element(frame).toMatchScreenshot(`stayed-${size}`, { kind: 'DATA' });
    });

    it(`shows a completed harness transition with replacement link and handover (${size})`, async () => {
      const { frame, settled } = await shown(
        width,
        STAYED,
        { removal: null, runState: 'STOPPED', transition: COMPLETED_TRANSITION },
        true,
      );
      const replacement = await goldenMaster(RESOLVING, 'getAgent', 'qits-workspaces');
      http.expectOne(`/workspaces/api/agents/${REPLACEMENT_ID}`).flush(replacement);
      await settled();
      const label = replacement.displayName || replacement.name || REPLACEMENT_ID;
      await expect.element(frame.getByRole('button', { name: label, exact: true })).toBeVisible();
      await expect.element(frame.getByText('Branch external/fox pushed')).toBeVisible();
      await commands.parkPointer();
      await expect.element(frame).toMatchScreenshot(`transitioned-${size}`, { kind: 'DATA' });
    });
  }

  it('open-replacement-agent open: the replacement agent popover card link opens the replacement agent (qits-6103)', async () => {
    const { frame, settled } = await shown(
      1000,
      STAYED,
      { removal: null, runState: 'STOPPED', transition: COMPLETED_TRANSITION },
      true,
    );
    const replacement = await goldenMaster(RESOLVING, 'getAgent', 'qits-workspaces');
    http.expectOne(`/workspaces/api/agents/${REPLACEMENT_ID}`).flush(replacement);
    await settled();
    const label = replacement.displayName || replacement.name || REPLACEMENT_ID;
    await userEvent.click(frame.getByRole('button', { name: label, exact: true }));
    await settled();
    http.expectOne(`/workspaces/api/agents/${REPLACEMENT_ID}`).flush(replacement);
    await settled();
    const card = frame.getByRole('group', { name: label, exact: true });
    await expect.element(card).toBeVisible();
    await expect.element(frame).toMatchScreenshot('replacement-agent-popover', { kind: 'DATA' });
    await userEvent.click(card.getByRole('link', { name: label, exact: true }));
    await settled();
    expect(TestBed.inject(Router).url).toBe(`/agents/${REPLACEMENT_ID}`);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-replacement-agent:open',
    ]);
  });
});
