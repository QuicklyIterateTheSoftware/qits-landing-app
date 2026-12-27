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

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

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
    const press = async (label: string) => {
      element.querySelectorAll('button')[labels().indexOf(label)].click();
      await turn();
    };
    /** Answers the one request there is to `url`. */
    const answer = async (method: string, url: string, body: object, options = {}) => {
      http.expectOne((r) => r.method === method && r.urlWithParams === url).flush(body, options);
      await turn();
    };
    const text = () => element.textContent?.replace(/\s+/g, ' ') ?? '';
    return { labels, press, answer, text, changed: () => changed };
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
    expect(labels()).toEqual(['Discard']);
    await press('Discard');
    await press('Cancel');
    expect(labels()).toEqual(['Discard']);
  });

  it('says that the files stay on the machine, and discards without force', async () => {
    const { press, answer, text, changed } = render([fox]);
    await press('Discard');
    expect(text()).toContain('stay on contract-laptop');
    await press('Confirm discard?');
    await answer('DELETE', at('a1', '?force=false'), REMOVED());
    expect(changed()).toBe(1);
  });

  it('says what would be lost, and discards with force on a second word', async () => {
    const { press, answer, text, labels } = render([fox]);
    await press('Discard');
    await press('Confirm discard?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    expect(text()).toContain('work that never reached the git host');
    await press('Discard anyway');
    await answer('DELETE', at('a1', '?force=true'), REMOVED());
    expect(labels()).not.toContain('Discard anyway');
  });

  it('offers no force for a failure that force does not mend', async () => {
    const { press, answer, text, labels } = render([fox]);
    await press('Discard');
    await press('Confirm discard?');
    await answer(
      'DELETE',
      at('a1', '?force=false'),
      { message: 'Another person leads this agent.' },
      { status: 403, statusText: 'Forbidden' },
    );
    expect(text()).toContain('fox was not discarded — 403 Another person leads this agent.');
    expect(labels()).not.toContain('Discard anyway');
  });

  it('stops only the running agents of a workspace', async () => {
    const { press, answer, text } = render([fox, owl], true);
    await press('Stop');
    expect(text()).toContain('Stops fox, and the container');
    await press('Confirm stop?');
    await answer('POST', at('a1', '/stop'), STOPPED());
  });

  it('discards every agent of a workspace, and asks again only for the refused one', async () => {
    const { press, answer, text, changed } = render([fox, owl], true);
    await press('Discard');
    expect(text()).toContain('Removes fox, owl for good, and the workspace');
    await press('Confirm discard?');
    await answer('DELETE', at('a1', '?force=false'), LEFTOVER(), conflict);
    await answer('DELETE', at('a2', '?force=false'), REMOVED());
    expect(text()).toContain('fox: The agent');
    expect(changed()).toBe(1);
    await press('Discard anyway');
    await answer('DELETE', at('a1', '?force=true'), REMOVED());
    expect(changed()).toBe(2);
  });
});
