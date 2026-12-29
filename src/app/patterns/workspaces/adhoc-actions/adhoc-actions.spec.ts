import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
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
const conflict = { status: 409, statusText: 'Conflict' };

describe('AdhocActions', () => {
  let http: HttpTestingController;
  let now: number;

  beforeEach(() => {
    now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    TestBed.configureTestingModule({
      providers: [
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

  function render(agents: readonly AdhocTarget[], whole = false) {
    const fixture = TestBed.createComponent(AdhocActions);
    fixture.componentRef.setInput('agents', agents);
    fixture.componentRef.setInput('whole', whole);
    fixture.componentRef.setInput('host', 'contract-laptop');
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
    return { labels, press, clickTwice, list, answer, text, changed: () => changed };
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
});
