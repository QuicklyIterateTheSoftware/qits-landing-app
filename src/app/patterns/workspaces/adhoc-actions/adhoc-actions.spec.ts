import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { workspacesGoldenMaster } from '../../../../testing/golden-masters';
import { AdhocActions, type AdhocTarget } from './adhoc-actions';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const fox = { agentId: 'a1', name: 'fox', runState: 'RUNNING' };
const owl = { agentId: 'a2', name: 'owl', runState: 'STOPPED' };
const at = (id: string, verb = '') => `/workspaces/api/adhoc/agents/${id}${verb}`;

const WAITING = 'an adhoc agent whose lease waits for its claim';
const STOPPED = () => workspacesGoldenMaster(WAITING, 'stopAdhocAgent');
const REMOVED = () => workspacesGoldenMaster(WAITING, 'removeAdhocAgent');
/** 409, work that was not pushed. */
const LEFTOVER = () => workspacesGoldenMaster('a running adhoc agent', 'removeAdhocAgent');
const RESOLVING = () => workspacesGoldenMaster('a running adhoc agent', 'resolveAdhocRemoval');
const KEPT = () =>
  workspacesGoldenMaster(
    'an adhoc agent that resolves its work before its removal',
    'keepAdhocAgent',
  );
const conflict = { status: 409, statusText: 'Conflict' };

describe('AdhocActions', () => {
  let http: HttpTestingController;
  let now: number;

  beforeEach(() => {
    now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
  });

  function render(agents: readonly AdhocTarget[], whole = false, removed = false) {
    const fixture = TestBed.createComponent(AdhocActions);
    fixture.componentRef.setInput('agents', agents);
    fixture.componentRef.setInput('whole', whole);
    fixture.componentRef.setInput('host', 'contract-laptop');
    fixture.componentRef.setInput('removed', removed);
    let changed = 0;
    fixture.componentInstance.changed.subscribe(() => changed++);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const labels = () =>
      Array.from(element.querySelectorAll('button')).map((b) => b.textContent?.trim());
    const turn = async () => {
      await settle();
      fixture.detectChanges();
    };
    /** A press, a second after the one before, or as soon after it as `after` says. */
    const press = async (label: string, after = 1000) => {
      now += after;
      element.querySelectorAll('button')[labels().indexOf(label)].click();
      await turn();
    };
    /** Answers the one request there is to `url`. */
    const answer = async (method: string, url: string, body: object, options = {}) => {
      http.expectOne((r) => r.method === method && r.urlWithParams === url).flush(body, options);
      await turn();
    };
    const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
    const list = (next: readonly AdhocTarget[]) => {
      fixture.componentRef.setInput('agents', next);
      fixture.detectChanges();
    };
    const clickTwice = async (label: string) => {
      now += 1000;
      const button = element.querySelectorAll('button')[labels().indexOf(label)];
      button.click();
      button.click();
      await turn();
    };
    return { element, labels, press, clickTwice, list, answer, text, changed: () => changed, turn };
  }

  it('asks first, then stops the agent', async () => {
    const { press, answer, text, changed } = render([fox]);
    await press('Stop');
    expect(text()).toContain('its files and its conversation stay');
    await press('Confirm stop?');
    await answer('POST', at('a1', '/stop'), STOPPED());
    expect(changed()).toBe(1);
  });

  it('offers no Stop for a stopped agent, and can be called off', async () => {
    const { labels, press } = render([owl]);
    expect(labels()).toEqual(['Remove']);
    await press('Remove');
    await press('Cancel');
    expect(labels()).toEqual(['Remove']);
  });

  it('says when the files on the machine go, and removes without force', async () => {
    const { press, answer, text, changed } = render([fox]);
    await press('Remove');
    expect(text()).toContain('its container and files on contract-laptop are deleted');
    expect(text()).toContain('else when a qits agents adhoc command next runs there');
    expect(text()).toContain(
      'They stay there with an older qits, or when another installation of qits had the workspace too.',
    );
    await press('Confirm remove?');
    await answer('DELETE', at('a1', '?force=false'), REMOVED());
    expect(changed()).toBe(1);
  });

  it('says what would be lost, and removes with force on a second word', async () => {
    const { press, answer, text, labels } = render([fox]);
    await press('Remove');
    await press('Confirm remove?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    expect(text()).toContain('work that never reached the git host');
    await press('Remove anyway');
    await answer('DELETE', at('a1', '?force=true'), REMOVED());
    expect(labels()).not.toContain('Remove anyway');
  });

  it('says which agent goes by its display name and its identifier (qits-5788)', async () => {
    const named = { ...fox, name: 'adhoc-red-fox', displayName: 'Ad hoc 1' };
    const { press, answer, text } = render([named]);
    await press('Remove');
    expect(text()).toContain('Removes Ad hoc 1 (adhoc-red-fox) for good: it cannot be restored.');
    await press('Confirm remove?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    expect(text()).toContain('Ad hoc 1 (adhoc-red-fox): The agent');
  });

  it('says every agent of a workspace the same way (qits-5788)', async () => {
    const named = { ...fox, name: 'adhoc-red-fox', displayName: 'Ad hoc 1' };
    const { press, text } = render([named, owl], true);
    await press('Remove');
    expect(text()).toContain('Removes Ad hoc 1 (adhoc-red-fox), owl for good, and the workspace');
    await press('Cancel');
    await press('Stop');
    expect(text()).toContain('Stops Ad hoc 1, and the container');
  });

  it('offers no force for a failure that force does not mend', async () => {
    const { press, answer, text, labels } = render([fox]);
    await press('Remove');
    await press('Confirm remove?');
    await answer(
      'DELETE',
      at('a1', '?force=false'),
      { message: 'Another person leads this agent.' },
      { status: 403, statusText: 'Forbidden' },
    );
    expect(text()).toContain('fox was not removed — 403 Another person leads this agent.');
    expect(labels()).not.toContain('Remove anyway');
  });

  it('takes a double click for a question, not for its answer', async () => {
    const { press, labels } = render([fox]);
    await press('Stop');
    await press('Confirm stop?', 200);
    expect(labels()).toContain('Confirm stop?');
  });

  it('sends a confirmed verb once, however fast the clicks', async () => {
    const { press, clickTwice, answer, changed } = render([fox]);
    await press('Stop');
    await clickTwice('Confirm stop?');
    await answer('POST', at('a1', '/stop'), STOPPED());
    expect(changed()).toBe(1);
  });

  it('drops the question when the agent stops, and a refusal when it is gone', async () => {
    const { press, list, answer, labels, text } = render([fox, owl], true);
    await press('Stop');
    list([{ ...fox, runState: 'STOPPED' }, owl]);
    expect(labels()).toEqual(['Remove']);
    expect(text()).not.toContain('Stops');
    list([fox, owl]);
    expect(labels()).toEqual(['Stop', 'Remove']);
    await press('Remove');
    await press('Confirm remove?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    await answer('DELETE', at('a2', '?force=false'), REMOVED());
    list([owl]);
    expect(labels()).toEqual(['Remove']);
  });

  it('stops only the running agents of a workspace', async () => {
    const { press, answer, text } = render([fox, owl], true);
    await press('Stop');
    expect(text()).toContain('Stops fox, and the container');
    await press('Confirm stop?');
    await answer('POST', at('a1', '/stop'), STOPPED());
  });

  it('removes every agent of a workspace, and asks again only for the refused one', async () => {
    const { press, answer, text, changed } = render([fox, owl], true);
    await press('Remove');
    expect(text()).toContain('Removes fox, owl for good, and the workspace');
    await press('Confirm remove?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    await answer('DELETE', at('a2', '?force=false'), REMOVED());
    expect(text()).toContain('fox: The agent');
    expect(changed()).toBe(1);
    await press('Remove anyway');
    await answer('DELETE', at('a1', '?force=true'), REMOVED());
    expect(changed()).toBe(2);
  });

  it('has the agent resolve its work instead of losing it (qits-5852)', async () => {
    const { press, answer, text, labels, list, changed } = render([fox]);
    await press('Remove');
    await press('Confirm remove?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    expect(labels()).toEqual(['The agent resolves it', 'Remove anyway', 'Cancel']);
    await press('The agent resolves it');
    await answer('POST', at('a1', '/removal'), RESOLVING());
    expect(labels()).not.toContain('Remove anyway');
    expect(changed()).toBe(2);
    list([{ ...fox, removal: { askedAt: '2026-12-29T10:00:00Z' } }]);
    expect(text()).toContain(
      'fox resolves what is not pushed, and is removed once nothing is left',
    );
  });

  it('calls that removal off (qits-5852)', async () => {
    const { press, answer, changed } = render([
      { ...fox, removal: { askedAt: '2026-12-29T10:00:00Z' } },
      owl,
    ]);
    await press('Keep it');
    await answer('DELETE', at('a1', '/removal'), KEPT());
    expect(changed()).toBe(1);
  });

  it('names only what calls the removal off, and says when it is too late (qits-5852)', async () => {
    const { press, answer, text } = render([
      { ...fox, removal: { askedAt: '2026-12-29T10:00:00Z' } },
    ]);
    expect(text()).toContain('a message from its Chat tab calls that off');
    expect(text()).toContain('typing in its Terminal tab does not');
    await press('Keep it');
    await answer('DELETE', at('a1', '/removal'), {}, { status: 404, statusText: 'Not Found' });
    expect(text()).toContain('fox is already removed.');
  });

  it('says only that the agent is being removed when Keep it comes too late (qits-5852)', async () => {
    const { press, answer, text } = render([
      { ...fox, removal: { askedAt: '2026-12-29T10:00:00Z' } },
    ]);
    await press('Keep it');
    const message =
      'The agent is being removed: nothing of it was left, and its checkout goes now.';
    await answer('DELETE', at('a1', '/removal'), { code: 'AGENT_REMOVED', message }, conflict);
    expect(text()).toContain(message);
    expect(text()).not.toContain('409');
    expect(text()).not.toContain('still to be removed');
  });

  it('says why an agent stayed after all (qits-5852)', () => {
    const { text, labels } = render([
      { ...fox, removal: { askedAt: '2026-12-29T10:00:00Z', keptBecause: 'it was stopped' } },
    ]);
    expect(text()).toContain('fox was not removed: it was stopped.');
    expect(labels()).not.toContain('Keep it');
  });

  it('offers only what is possible to an agent that can resolve nothing (qits-5852)', async () => {
    const { press, answer, labels, text } = render([owl, fox]);
    await press('Remove');
    await press('Confirm remove?');
    await answer('DELETE', at('a2', '?force=false'), LEFTOVER(), conflict); // it is stopped
    const away = { code: 'AGENT_DAEMON_UNREACHABLE', message: 'Its daemon does not answer.' };
    await answer('DELETE', at('a1', '?force=false'), away, conflict);
    expect(labels()).toEqual(['Remove anyway', 'Cancel']);
    expect(text()).toContain('Its daemon does not answer.');
  });

  it('says why the agent could not be told, and still offers the rest (qits-5852)', async () => {
    const { press, answer, labels, text } = render([fox]);
    await press('Remove');
    await press('Confirm remove?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    await press('The agent resolves it');
    const limit = { code: 'ADHOC_CANNOT_RESOLVE', message: 'It waits for the weekly limit.' };
    await answer('POST', at('a1', '/removal'), limit, conflict);
    expect(text()).toContain('It waits for the weekly limit.');
    expect(labels()).toEqual(['Remove anyway', 'Cancel']);
  });

  it('still offers to remove anyway with a service that does not know the call (qits-5852)', async () => {
    const { press, answer, labels, text } = render([fox]);
    await press('Remove');
    await press('Confirm remove?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    await press('The agent resolves it');
    const unknown = { status: 404, statusText: 'Not Found' };
    await answer('POST', at('a1', '/removal'), { message: 'No such path.' }, unknown);
    expect(text()).toContain('fox was not told to resolve its work — 404 No such path.');
    expect(labels()).toContain('Remove anyway');
  });

  it('switches an ad-hoc agent’s harness with target selector and confirmation (qits-5993)', async () => {
    const claudeFox: AdhocTarget = { ...fox, harness: 'CLAUDE' };
    const { element, press, text, changed, turn } = render([claudeFox]);
    await press('Switch harness…');

    const dialog = element.querySelector('[data-transition-confirm]')!;
    expect(dialog).toBeTruthy();
    const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(radios.map((r) => r.value)).not.toContain('CLAUDE');
    const agyRadio = radios.find((r) => r.value === 'AGY')!;
    agyRadio.click();
    await turn();

    const reasonInput = dialog.querySelector<HTMLInputElement>('input[type=text]')!;
    reasonInput.value = 'Switching for quota';
    reasonInput.dispatchEvent(new Event('input'));
    await turn();

    await press('Confirm switch');
    const req = http.expectOne(
      (r) => r.method === 'POST' && r.urlWithParams === at('a1', '/transition'),
    );
    expect(req.request.body).toEqual({ harness: 'AGY', reason: 'Switching for quota' });
    req.flush({
      agentId: 'a1',
      transition: { status: 'HANDOVER', targetHarness: 'AGY' },
    });
    await turn();
    expect(changed()).toBe(1);
    expect(text()).not.toContain('Confirm switch');
  });

  it('shows live handover transition status and cancels it on request (qits-5993)', async () => {
    const { press, answer, labels, text, changed } = render([
      {
        ...fox,
        harness: 'CLAUDE',
        transition: { status: 'HANDOVER', targetHarness: 'AGY', automatic: true },
      },
    ]);
    expect(text()).toContain(
      'fox is handing over to switch to Antigravity (automatic weekly-quota handover).',
    );
    expect(labels()).toContain('Cancel transition');
    expect(labels()).not.toContain('Switch harness…');

    await press('Cancel transition');
    await answer('DELETE', at('a1', '/transition'), { agentId: 'a1' });
    expect(changed()).toBe(1);
  });

  it('shows replacement agent link via <app-agent-name> popover and preserved handover on a completed or removed agent (qits-5993, qits-6103)', async () => {
    const replacementId = '00000000-0000-4000-8000-0000000000b2';
    const { element, labels, text, turn } = render(
      [
        {
          ...fox,
          harness: 'CLAUDE',
          runState: 'STOPPED',
          transition: {
            status: 'COMPLETED',
            targetHarness: 'AGY',
            replacementAgentId: replacementId,
            handover: '## Handover\n- Branch epic/qits-5980 pushed\n- Next: verify UI',
            handoverAt: '2026-12-30T11:30:00Z',
          },
        },
      ],
      false,
      true,
    );
    await turn();
    http.expectOne(`/workspaces/api/agents/${replacementId}`).flush({
      agentId: replacementId,
      name: 'adhoc-blue-owl',
      displayName: 'Ad hoc 2',
      adhoc: true,
      harness: 'AGY',
      state: 'ACTIVE',
      runState: 'RUNNING',
    });
    await turn();

    expect(labels()).toEqual(['Ad hoc 2']);
    expect(text()).toContain('fox switched to Antigravity.');
    const trigger = element.querySelector<HTMLButtonElement>(
      '[data-replacement-link] app-agent-name button.app-agent-trigger',
    );
    expect(trigger?.textContent?.trim()).toBe('Ad hoc 2');
    trigger!.click();
    await turn();
    http.expectOne(`/workspaces/api/agents/${replacementId}`).flush({
      agentId: replacementId,
      name: 'adhoc-blue-owl',
      displayName: 'Ad hoc 2',
      adhoc: true,
      harness: 'AGY',
      state: 'ACTIVE',
      runState: 'RUNNING',
    });
    await turn();

    const link = element.querySelector<HTMLAnchorElement>(
      '[data-replacement-link] a.app-agent-card-link',
    );
    expect(link?.getAttribute('href')).toBe(`/agents/${replacementId}`);
    expect(link?.getAttribute('data-qits-outcome')).toBe('open-replacement-agent:open');
    expect(text()).toContain('Preserved handover (2026-12-30 11:30 UTC)');
    expect(text()).toContain('Branch epic/qits-5980 pushed');
  });
});
