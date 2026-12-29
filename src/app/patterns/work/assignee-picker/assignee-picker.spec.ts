import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as idpClient } from '../../../api/idp/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import {
  AGENTS,
  answerAgents,
  answerCapacity,
  answerLoads,
  assigneeField,
  assigneeOptions,
  CAPACITY_URL,
  chooseAssignee,
  LOADS_URL,
  openAssignees,
  SILENT_EVENTS,
  USERS,
  USERS_URL,
} from '../../../../testing/assignee-picker';
import { NEW_AGENT, type Assignee } from '$core/work/assignees';
import { AssigneePicker } from './assignee-picker';

const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [AssigneePicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-assignee-picker
    project="qits"
    [(value)]="value"
    [present]="present()"
    [refusal]="refusal()"
  />`,
})
class Host {
  readonly value = signal<Assignee | null>(null);
  readonly present = signal<Assignee | null>(null);
  readonly refusal = signal<string | null>(null);
}

describe('AssigneePicker (qits-5034)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(workspacesClient),
        SILENT_EVENTS,
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function shown(present: Assignee | null = null) {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.value.set(present);
    host.present.set(present);
    const element = fixture.nativeElement as HTMLElement;
    const ticked = async () => {
      fixture.detectChanges();
      await settle();
      TestBed.tick();
      await settle();
      fixture.detectChanges();
    };
    await ticked();
    answerAgents(http);
    await ticked();
    const field = assigneeField(element);
    const texts = () => assigneeOptions(element).map((o) => o.text);
    const list = () => element.querySelector('#assignee-list')!;
    const type = async (text: string) => {
      field.value = text;
      field.dispatchEvent(new Event('input'));
      await ticked();
      answerAgents(http);
      answerLoads(http);
      answerCapacity(http);
      await ticked();
    };
    const key = async (name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, cancelable: true });
      field.dispatchEvent(event);
      await ticked();
      answerAgents(http);
      answerLoads(http);
      answerCapacity(http);
      await ticked();
      return event;
    };
    const blur = async () => {
      field.dispatchEvent(new Event('blur'));
      await ticked();
    };
    /** Opens the list and answers its reads. */
    const open = async (
      users: () => void = () => http.expectOne(USERS_URL).flush(USERS),
      agents: () => void = () => answerAgents(http),
      loads: () => void = () => answerLoads(http),
      capacity: () => void = () => answerCapacity(http),
    ) => {
      openAssignees(element);
      await ticked();
      users();
      agents();
      loads();
      capacity();
      await ticked();
    };
    return { fixture, host, element, field, texts, list, type, key, blur, open, ticked };
  }

  it('reads the users, loads and capacity only once the field is used', async () => {
    const { list, open, field } = await shown();
    http.expectNone(USERS_URL);
    http.expectNone(LOADS_URL);
    http.expectNone(CAPACITY_URL);
    expect(list().classList.contains('hidden')).toBe(true);
    expect(field.getAttribute('aria-expanded')).toBe('false');
    await open();
    expect(list().classList.contains('hidden')).toBe(false);
    expect(field.getAttribute('aria-expanded')).toBe('true');
  });

  it('offers nobody, the users, the live agents with their loads and New agent, in two groups, and no id', async () => {
    const { element, texts, open } = await shown();
    await open();
    expect(texts()).toEqual([
      'Nobody',
      'dana.weber',
      'nora.lind',
      'qits-12 2',
      'scout 0',
      'New agent',
    ]);
    const groups = [...element.querySelectorAll('[role=group]')];
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Users', 'Agents']);
    expect(groups[0].querySelectorAll('[role=option]')).toHaveLength(2);
    expect(element.textContent).not.toMatch(/u-1|a-1|a-2/);
  });

  it('chooses a user and an agent by id, and nobody', async () => {
    const { host, element, field, open, ticked, list } = await shown();
    await open();
    chooseAssignee(element, 'dana.weber');
    await ticked();
    expect(host.value()).toEqual({ type: 'USER', id: 'u-1', name: 'dana.weber' });
    expect(field.value).toBe('dana.weber');
    expect(list().classList.contains('hidden')).toBe(true);
    await open(() => http.expectNone(USERS_URL));
    chooseAssignee(element, 'qits-12 2');
    await ticked();
    expect(host.value()).toEqual({ type: 'AGENT', id: 'a-1', name: 'qits-12' });
    await open(() => http.expectNone(USERS_URL));
    expect(
      assigneeOptions(element)
        .filter((o) => o.option.getAttribute('aria-selected') === 'true')
        .map((o) => o.text),
    ).toEqual(['qits-12 2']);
    chooseAssignee(element, 'Nobody');
    await ticked();
    expect(host.value()).toBeNull();
    expect(field.value).toBe('');
  });

  it('narrows by what is typed; Enter chooses the first match, Escape goes back', async () => {
    const { host, field, texts, open, type, key } = await shown();
    await open();
    await type('NO');
    expect(texts()).toEqual(['nora.lind']);
    expect((await key('Enter')).defaultPrevented).toBe(true);
    expect(host.value()?.name).toBe('nora.lind');
    await type('sc');
    expect(texts()).toEqual(['scout 0']);
    await key('Escape');
    expect(host.value()?.name).toBe('nora.lind');
    expect(field.value).toBe('nora.lind');
    // Closed, Enter is the form's.
    expect((await key('Enter')).defaultPrevented).toBe(false);
  });

  it('moves through every entry with the arrow keys', async () => {
    const { host, element, field, open, key } = await shown();
    await open();
    await key('ArrowDown');
    expect(field.getAttribute('aria-activedescendant')).toBe('assignee-0');
    await key('ArrowUp');
    expect(field.getAttribute('aria-activedescendant')).toBe('assignee-5');
    expect(element.querySelector('#assignee-5')?.textContent?.trim()).toBe('New agent');
    await key('ArrowUp');
    await key('ArrowUp');
    expect(element.querySelector('#assignee-3')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'qits-12 2',
    );
    await key('Enter');
    expect(host.value()?.id).toBe('a-1');
  });

  it('takes a whole name typed, or an emptied field, on leaving; other text goes back', async () => {
    const { host, field, open, type, blur } = await shown();
    await open();
    await type('Dana.Weber');
    await blur();
    expect(host.value()?.id).toBe('u-1');
    await type('nobody i know');
    await blur();
    expect(host.value()?.id).toBe('u-1');
    expect(field.value).toBe('dana.weber');
    await type('');
    await blur();
    expect(host.value()).toBeNull();
  });

  it('keeps a holder with a name alone, or whose agent is gone, as the present one', async () => {
    const named = await shown({ name: 'dana.weber' });
    expect(named.field.value).toBe('dana.weber');
    await named.open();
    // The account of the same name is another choice: it gives the item its id.
    expect(named.texts().slice(0, 3)).toEqual(['Nobody', 'dana.weber (now)', 'dana.weber']);
    chooseAssignee(named.element, 'dana.weber');
    expect(named.host.value()?.id).toBe('u-1');
    await named.ticked();
    await named.open(() => http.expectNone(USERS_URL));
    chooseAssignee(named.element, 'dana.weber (now)');
    expect(named.host.value()).toEqual({ name: 'dana.weber' });
    named.fixture.destroy();
  });

  it('keeps a gone agent, and lists a live holder once', async () => {
    const gone = await shown({ type: 'AGENT', id: 'a-9', name: 'qits-9' });
    await gone.open();
    expect(gone.texts()).toContain('qits-9 (now)');
    gone.host.present.set({ type: 'AGENT', id: 'a-1', name: 'qits-12' });
    await gone.ticked();
    expect(gone.texts()).toEqual([
      'Nobody',
      'dana.weber',
      'nora.lind',
      'qits-12 2',
      'scout 0',
      'New agent',
    ]);
  });

  it('says that the users may not be listed, and still offers the agents', async () => {
    const { element, field, texts, open, key } = await shown();
    await open(() =>
      http
        .expectOne(USERS_URL)
        .flush({ error: 'access_denied' }, { status: 403, statusText: 'Forbidden' }),
    );
    expect(texts()).toEqual(['Nobody', 'qits-12 2', 'scout 0', 'New agent']);
    const note = element.querySelector('#assignee-users-note');
    expect(note?.textContent?.trim()).toBe('Your sign-in may not list the users.');
    expect(field.getAttribute('aria-describedby')).toBe('assignee-users-note');
    // The next opening tries again.
    await key('Escape');
    await open();
    expect(texts()).toContain('dana.weber');
    expect(element.querySelector('#assignee-users-note')).toBeNull();
  });

  it('says that the agents could not be read, and still offers the users', async () => {
    const fixture = TestBed.createComponent(Host);
    const element = fixture.nativeElement as HTMLElement;
    const ticked = async () => {
      fixture.detectChanges();
      await settle();
      TestBed.tick();
      await settle();
      fixture.detectChanges();
    };
    const fail = () =>
      http
        .match((r) => r.url.startsWith('/workspaces/api/agents?'))
        .forEach((read) => read.flush(null, { status: 502, statusText: 'Bad Gateway' }));
    await ticked();
    fail();
    await ticked();
    openAssignees(element);
    await ticked();
    http.expectOne(USERS_URL).flush(USERS);
    answerLoads(http);
    answerCapacity(http);
    fail();
    await ticked();
    expect(assigneeOptions(element).map((o) => o.text)).toEqual([
      'Nobody',
      'dana.weber',
      'nora.lind',
      'New agent',
    ]);
    expect(element.querySelector('#assignee-agents-note')?.textContent?.trim()).toBe(
      'The agents could not be read.',
    );
  });

  it('says so when nothing matches or no agent lives', async () => {
    const { element, open, type } = await shown();
    await open(undefined, () => answerAgents(http, { agents: [] }));
    const note = (group: string) =>
      element.querySelector(`#assignee-${group}-note`)?.textContent?.trim();
    expect(note('agents')).toBe('This project has no live agents.');
    expect(note('users')).toBeUndefined();
    await type('zzz');
    expect(note('users')).toBe('No user matches.');
    expect(note('agents')).toBe('No agent matches.');
  });

  describe('the agents of other projects (qits-5428)', () => {
    /** Agents of others than {@link AGENTS}' project: two more named `scout`, an item's agent. */
    const OTHERS = [
      { agentId: 'b-1', name: 'scout', projectSlug: 'nodes' },
      { agentId: 'c-1', name: 'scout', repositoryProjectSlug: 'public' },
      { agentId: 'b-2', name: 'miner', projectSlug: 'nodes' },
      { agentId: 'b-3', name: null, entityId: 'nodes-32' },
    ];
    const OWN = ['Nobody', 'dana.weber', 'nora.lind', 'qits-12 2', 'scout 0', 'New agent'];
    /** Answers the live agents with `own` and {@link OTHERS}. */
    const both = (own: readonly object[] = AGENTS.agents) =>
      answerAgents(http, { agents: [...own, ...OTHERS] });
    const users = () => http.expectOne(USERS_URL).flush(USERS);

    it('lists them below the open project’s, each with its project and load, and chooses by id', async () => {
      const { host, element, texts, open, ticked } = await shown();
      await open(users, () => both());
      expect(texts()).toEqual([
        ...OWN,
        'scout nodes 0',
        'scout public 0',
        'miner nodes 0',
        'nodes-32 nodes 0',
      ]);
      const group = element.querySelector('[role=group][aria-label="Agents of other projects"]')!;
      expect(group.querySelectorAll('[role=option]')).toHaveLength(4);
      chooseAssignee(element, 'scout public 0');
      await ticked();
      expect(host.value()).toEqual({ type: 'AGENT', id: 'c-1', name: 'scout' });
    });

    it('narrows them by name and by project', async () => {
      const { texts, open, type } = await shown();
      await open(users, () => both());
      await type('scout');
      expect(texts()).toEqual(['scout 0', 'scout nodes 0', 'scout public 0']);
      await type('public');
      expect(texts()).toEqual(['scout public 0']);
    });

    it('takes the open project’s agent for a name typed whole that others have too', async () => {
      for (const enter of [true, false]) {
        const { fixture, host, open, type, key, blur } = await shown();
        await open(users, () => both());
        await type('scout');
        await (enter ? key('Enter') : blur());
        expect(host.value()?.id).toBe('a-2');
        fixture.destroy();
      }
    });

    it('chooses none for a name typed whole that only several others have', async () => {
      const { host, field, open, type, key, blur } = await shown();
      await open(users, () => both([]));
      await type('scout');
      await key('Enter');
      expect(host.value()).toBeNull();
      expect(field.getAttribute('aria-expanded')).toBe('true');
      await blur();
      expect(host.value()).toBeNull();
      expect(field.value).toBe('');
    });

    it('takes the only agent with a name typed whole, whatever its project', async () => {
      const { host, open, type, blur } = await shown();
      await open(users, () => both());
      await type('miner');
      await blur();
      expect(host.value()?.id).toBe('b-2');
    });

    it('lists the present holder once when it is of another project', async () => {
      const { texts, open } = await shown({ type: 'AGENT', id: 'b-2', name: 'miner' });
      await open(users, () => both());
      expect(texts()).toContain('miner nodes 0');
      expect(texts()).not.toContain('miner (now)');
    });
  });

  describe('agent loads and New agent (qits-5414)', () => {
    it('shows open item counts on every agent across projects, and the limit only on workers', async () => {
      const { texts, open } = await shown();
      await open(
        undefined,
        () =>
          answerAgents(http, {
            agents: [
              { agentId: 'w-1', name: 'worker-1', kind: 'WORKER', state: 'ACTIVE' },
              {
                agentId: 'a-2',
                name: 'scout',
                projectSlug: 'qits',
                kind: 'STANDING',
                state: 'ACTIVE',
              },
              {
                agentId: 'b-1',
                name: 'miner',
                projectSlug: 'nodes',
                kind: 'STANDING',
                state: 'ACTIVE',
              },
            ],
          }),
        () =>
          answerLoads(http, {
            holders: [
              { assigneeType: 'AGENT', assigneeId: 'w-1', openItems: 3 },
              { assigneeType: 'AGENT', assigneeId: 'a-2', openItems: 4 },
              { assigneeType: 'AGENT', assigneeId: 'b-1', openItems: 2 },
            ],
            perWorker: 10,
          }),
      );
      expect(texts()).toEqual([
        'Nobody',
        'dana.weber',
        'nora.lind',
        'worker-1 3/10',
        'scout 4',
        'New agent',
        'miner nodes 2',
      ]);
    });

    it('chooses New agent by click and by keyboard when there is room', async () => {
      const { host, element, field, open, ticked, type, key } = await shown();
      await open();
      chooseAssignee(element, 'New agent');
      await ticked();
      expect(host.value()).toEqual(NEW_AGENT);
      expect(field.value).toBe('New agent');
      host.value.set(null);
      await ticked();
      await open(() => http.expectNone(USERS_URL));
      await type('new agent');
      await key('Enter');
      expect(host.value()).toEqual(NEW_AGENT);
    });

    it('disables New agent and says so when grantable is 0', async () => {
      const { host, element, open, ticked, type, key, blur } = await shown();
      await open(undefined, undefined, undefined, () => answerCapacity(http, { grantable: 0 }));
      const entry = assigneeOptions(element).find((o) => o.text.startsWith('New agent'))!;
      expect(entry.text).toBe('New agent No room for a new agent');
      expect(entry.option.getAttribute('aria-disabled')).toBe('true');
      entry.option.click();
      await ticked();
      expect(host.value()).toBeNull();
      await type('New agent');
      await key('Enter');
      expect(host.value()).toBeNull();
      await blur();
      expect(host.value()).toBeNull();
    });

    it('disables New agent and says so when capacity cannot be read (503)', async () => {
      const { host, element, open, ticked } = await shown();
      await open(undefined, undefined, undefined, () =>
        http
          .expectOne(CAPACITY_URL)
          .flush({ error: 'CAPACITY_UNKNOWN' }, { status: 503, statusText: 'Service Unavailable' }),
      );
      const entry = assigneeOptions(element).find((o) => o.text.startsWith('New agent'))!;
      expect(entry.text).toBe('New agent Room could not be checked');
      expect(entry.option.getAttribute('aria-disabled')).toBe('true');
      entry.option.click();
      await ticked();
      expect(host.value()).toBeNull();
    });
  });

  it('shows the service’s refusal next to the field', async () => {
    const { host, element, field, ticked } = await shown();
    host.refusal.set('assignee nora is no user. Users: dana.weber');
    await ticked();
    expect(element.querySelector('[role=alert]')?.textContent).toBe(
      'assignee nora is no user. Users: dana.weber',
    );
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toBe('assignee-refusal');
  });

  it('finds an ad-hoc agent by its display name too, and chooses its name (qits-5788)', async () => {
    const { host, texts, open, type, key } = await shown();
    await open(undefined, () =>
      answerAgents(http, {
        agents: [
          { agentId: 'a-3', name: 'adhoc-red-fox', displayName: 'Ad hoc 1', projectSlug: 'qits' },
        ],
      }),
    );
    await type('ad hoc 1');
    expect(texts().map((text) => text.replace(/\s+/g, ' '))).toEqual(['adhoc-red-fox Ad hoc 1 0']);
    await key('Enter');
    expect(host.value()).toEqual({ type: 'AGENT', id: 'a-3', name: 'adhoc-red-fox' });
  });

  it('leaves an agent without a name out', async () => {
    const { texts, open } = await shown();
    await open(undefined, () =>
      answerAgents(http, { agents: [...AGENTS.agents, { agentId: 'a-3', projectSlug: 'qits' }] }),
    );
    expect(texts()).toHaveLength(6);
  });
});
