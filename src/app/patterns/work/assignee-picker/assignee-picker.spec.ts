import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as idpClient } from '../../../api/idp/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import {
  AGENTS,
  answerAgents,
  assigneeField,
  assigneeOptions,
  chooseAssignee,
  openAssignees,
  SILENT_EVENTS,
  USERS,
  USERS_URL,
} from '../../../../testing/assignee-picker';
import type { Assignee } from '$core/work/assignees';
import { SelectedProject } from '$core/projects/selected-project';
import { AssigneePicker } from './assignee-picker';

const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [AssigneePicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-assignee-picker [(value)]="value" [present]="present()" [refusal]="refusal()" />`,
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
        provideHeyApiClient(workspacesClient),
        SILENT_EVENTS,
        {
          provide: SelectedProject,
          useValue: { project: signal({ slug: 'qits' }), slug: signal('qits') },
        },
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
      await ticked();
    };
    const key = async (name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, cancelable: true });
      field.dispatchEvent(event);
      await ticked();
      answerAgents(http);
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
    ) => {
      openAssignees(element);
      await ticked();
      users();
      agents();
      await ticked();
    };
    return { fixture, host, element, field, texts, list, type, key, blur, open, ticked };
  }

  it('reads the users only once the field is used', async () => {
    const { list, open, field } = await shown();
    http.expectNone(USERS_URL);
    expect(list().classList.contains('hidden')).toBe(true);
    expect(field.getAttribute('aria-expanded')).toBe('false');
    await open();
    expect(list().classList.contains('hidden')).toBe(false);
    expect(field.getAttribute('aria-expanded')).toBe('true');
  });

  it('offers nobody, the users and the live agents, in two groups, and no id', async () => {
    const { element, texts, open } = await shown();
    await open();
    expect(texts()).toEqual(['Nobody', 'dana.weber', 'nora.lind', 'qits-12', 'scout']);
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
    chooseAssignee(element, 'qits-12');
    await ticked();
    expect(host.value()).toEqual({ type: 'AGENT', id: 'a-1', name: 'qits-12' });
    await open(() => http.expectNone(USERS_URL));
    expect(
      assigneeOptions(element)
        .filter((o) => o.option.getAttribute('aria-selected') === 'true')
        .map((o) => o.text),
    ).toEqual(['qits-12']);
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
    expect(texts()).toEqual(['scout']);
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
    expect(field.getAttribute('aria-activedescendant')).toBe('assignee-4');
    await key('ArrowUp');
    expect(element.querySelector('#assignee-3')?.textContent?.trim()).toBe('qits-12');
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
    expect(gone.texts()).toEqual(['Nobody', 'dana.weber', 'nora.lind', 'qits-12', 'scout']);
  });

  it('says that the users may not be listed, and still offers the agents', async () => {
    const { element, field, texts, open, key } = await shown();
    await open(() =>
      http
        .expectOne(USERS_URL)
        .flush({ error: 'access_denied' }, { status: 403, statusText: 'Forbidden' }),
    );
    expect(texts()).toEqual(['Nobody', 'qits-12', 'scout']);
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
    fail();
    await ticked();
    expect(assigneeOptions(element).map((o) => o.text)).toEqual([
      'Nobody',
      'dana.weber',
      'nora.lind',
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
    /** `scout` of the open project and two more of that name, one agent of an item, one of the open project. */
    const EVERY = {
      agents: [
        { agentId: 'a-2', name: 'scout', projectSlug: 'qits' },
        { agentId: 'b-1', name: 'scout', projectSlug: 'nodes' },
        { agentId: 'c-1', name: 'scout', projectSlug: 'public' },
        { agentId: 'b-2', name: 'miner', projectSlug: 'nodes' },
        { agentId: 'b-3', name: null, entityId: 'nodes-32' },
        { agentId: 'a-3', name: 'late', projectSlug: 'qits' },
      ],
    };
    const EVERY_URL = '/workspaces/api/agents?state=ACTIVE';
    const OWN = ['Nobody', 'dana.weber', 'nora.lind', 'qits-12', 'scout'];
    /** Answers the open project's agents with `own`, everybody's with {@link EVERY}. */
    const both = (own: object = AGENTS) => {
      http
        .match((r) => r.urlWithParams === EVERY_URL)
        .filter((read) => !read.cancelled)
        .forEach((read) => read.flush(EVERY));
      answerAgents(http, own);
    };
    const users = () => http.expectOne(USERS_URL).flush(USERS);

    it('reads them only once the field is used', async () => {
      const { open } = await shown();
      http.expectNone(EVERY_URL);
      await open(users, () => {
        expect(http.match((r) => r.urlWithParams === EVERY_URL)).toHaveLength(1);
        answerAgents(http);
      });
    });

    it('lists them below the open project’s, each with its project, and chooses by id', async () => {
      const { host, element, texts, open, ticked } = await shown();
      await open(users, both);
      expect(texts()).toEqual([
        ...OWN,
        'scout nodes',
        'scout public',
        'miner nodes',
        'nodes-32 nodes',
      ]);
      const group = element.querySelector('[role=group][aria-label="Agents of other projects"]')!;
      expect(group.querySelectorAll('[role=option]')).toHaveLength(4);
      chooseAssignee(element, 'scout public');
      await ticked();
      expect(host.value()).toEqual({ type: 'AGENT', id: 'c-1', name: 'scout' });
    });

    it('narrows them by name and by project', async () => {
      const { texts, open, type } = await shown();
      await open(users, both);
      await type('scout');
      expect(texts()).toEqual(['scout', 'scout nodes', 'scout public']);
      await type('public');
      expect(texts()).toEqual(['scout public']);
    });

    it('takes the open project’s agent for a name typed whole that others have too', async () => {
      for (const enter of [true, false]) {
        const { fixture, host, open, type, key, blur } = await shown();
        await open(users, both);
        await type('scout');
        await (enter ? key('Enter') : blur());
        expect(host.value()?.id).toBe('a-2');
        fixture.destroy();
      }
    });

    it('chooses none for a name typed whole that only several others have', async () => {
      const { host, field, open, type, key, blur } = await shown();
      await open(users, () => both({ agents: [] }));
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
      await open(users, both);
      await type('miner');
      await blur();
      expect(host.value()?.id).toBe('b-2');
    });

    it('lists the present holder once when it is of another project', async () => {
      const { texts, open } = await shown({ type: 'AGENT', id: 'b-2', name: 'miner' });
      await open(users, both);
      expect(texts()).toContain('miner nodes');
      expect(texts()).not.toContain('miner (now)');
    });

    it('says that they could not be read, still offers the rest, and tries again', async () => {
      const { element, field, texts, open, key } = await shown();
      await open(users, () => {
        http.expectOne(EVERY_URL).flush(null, { status: 502, statusText: 'Bad Gateway' });
        answerAgents(http);
      });
      expect(texts()).toEqual(OWN);
      const note = () => element.querySelector('#assignee-others-note');
      expect(note()?.textContent?.trim()).toBe('The agents of other projects could not be read.');
      expect(field.getAttribute('aria-describedby')).toBe('assignee-others-note');
      await key('Escape');
      await open(() => http.expectNone(USERS_URL), both);
      expect(texts()).toContain('miner nodes');
      expect(note()).toBeNull();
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

  it('leaves an agent without a name out', async () => {
    const { texts, open } = await shown();
    await open(undefined, () =>
      answerAgents(http, { agents: [...AGENTS.agents, { agentId: 'a-3', state: 'ACTIVE' }] }),
    );
    expect(texts()).toHaveLength(5);
  });
});
