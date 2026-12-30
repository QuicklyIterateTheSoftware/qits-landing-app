import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHeyApiClient as provideIdpClient } from '../../../api/idp/client/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { ME, provideSignedInAs, SOMEBODY, SUBJECTS_URL } from '../../../../testing/adhoc';
import {
  workspacesGoldenMaster,
  workspacesGoldenMasters,
} from '../../../../testing/golden-masters';
import { AgentName } from './agent-name';

const STANDING = 'a running standing agent';
const ON_ITEM = 'an agent with a saved prompt draft';
const NO_AGENT = 'no agent with that id';
const STORED = 'tok-workspace-agent-00000000-0000-4000-sHaoh_5sgQq4iNj6TLG3lg';

const idIn = (state: string) =>
  workspacesGoldenMasters.operation(state, 'getAgent').params['agentId'];
const recorded = (state: string) => workspacesGoldenMaster(state, 'getAgent');

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** Names as a request shows them: each may be in a link of its own. */
@Component({
  imports: [AgentName],
  template: `@for (who of names(); track $index) {
    <a href="/row"
      ><app-agent-name [name]="who.name" [agentId]="who.agentId" [linked]="linked()"
    /></a>
  }`,
})
class Names {
  readonly names = input.required<readonly { name: string; agentId: string | null }[]>();
  readonly linked = input(false);
}

describe('AgentName', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        provideIdpClient(idpClient),
        ...provideSignedInAs(ME),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(agentId: string | null, name = STORED) {
    const fixture = TestBed.createComponent(AgentName);
    fixture.componentRef.setInput('name', name);
    fixture.componentRef.setInput('agentId', agentId);
    fixture.detectChanges();
    await settle();
    const element = fixture.nativeElement as HTMLElement;
    const link = () => element.querySelector('a');
    const answer = async (respond: (read: TestRequest) => void) => {
      respond(http.expectOne(`/workspaces/api/agents/${encodeURIComponent(agentId!)}`));
      await settle();
      fixture.detectChanges();
    };
    return { element, link, answer };
  }

  it('shows the stored name while the agent is read, then its own, linked to its page', async () => {
    const { element, link, answer } = await render(idIn(STANDING));
    expect(element.textContent).toBe(STORED);
    expect(link()).toBeNull();
    const agent = recorded(STANDING);
    await answer((read) => read.flush(agent));
    expect(element.textContent?.trim()).toBe('developer');
    expect(link()?.getAttribute('href')).toBe(`/agents/${agent.agentId}`);
    expect(link()?.closest('[title]')?.getAttribute('title')).toBe(STORED);
  });

  it('shows an ad-hoc agent by its display name, its identifier on hover (qits-5788)', async () => {
    const { element, link, answer } = await render('a-1');
    await answer((read) => read.flush({ name: 'adhoc-red-fox', displayName: 'Ad hoc 1' }));
    expect(element.textContent?.trim()).toBe('Ad hoc 1');
    expect(link()?.closest('[title]')?.getAttribute('title')).toBe('adhoc-red-fox');
  });

  it('names the agent of a work item by the item', async () => {
    const { element, link, answer } = await render(idIn(ON_ITEM));
    const agent = recorded(ON_ITEM);
    await answer((read) => read.flush(agent));
    expect(element.textContent?.trim()).toBe(`${agent.entityId}'s agent`);
    expect(link()?.getAttribute('href')).toBe(`/agents/${agent.agentId}`);
  });

  it('links a removed agent too', async () => {
    const { link, answer } = await render(idIn(STANDING));
    // Derived from the recording: qits-workspaces records no removed agent.
    await answer((read) =>
      read.flush({ ...recorded(STANDING), state: 'REMOVED', removedAt: '2026-01-02T00:00:00Z' }),
    );
    expect(link()?.textContent).toBe('developer');
  });

  it('keeps the stored name for an unknown agent and after a failed read', async () => {
    const unknown = await render(idIn(NO_AGENT));
    await unknown.answer((read) =>
      read.flush(recorded(NO_AGENT), { status: 404, statusText: 'Not Found' }),
    );
    const failed = await render(idIn(STANDING));
    await failed.answer((read) => read.error(new ProgressEvent('error')));
    for (const { element, link } of [unknown, failed]) {
      expect(element.textContent).toBe(STORED);
      expect(link()).toBeNull();
    }
  });

  it('shows anybody else as stored, and reads nothing', async () => {
    const { element, link } = await render(null, 'wohlben');
    expect(element.textContent).toBe('wohlben');
    expect(link()).toBeNull();
  });

  it('resolves a person UUID to their username, never "you", linked to their page with UUID tooltip', async () => {
    const mine = await render(null, ME);
    const theirs = await render(null, SOMEBODY.toUpperCase());
    expect(mine.element.textContent?.trim()).toBe(ME);
    expect(mine.link()?.getAttribute('href')).toBe(`/people/${ME}`);
    http.expectOne(SUBJECTS_URL).flush([
      { subject: ME, username: 'wohlben' },
      { subject: SOMEBODY, username: 'alex' },
    ]);
    await settle();
    TestBed.tick();
    expect(mine.element.textContent?.trim()).toBe('wohlben');
    expect(mine.link()?.getAttribute('href')).toBe(`/people/${ME}`);
    expect(mine.link()?.closest('[title]')?.getAttribute('title')).toBe(ME);
    expect(theirs.element.textContent?.trim()).toBe('alex');
    expect(theirs.link()?.getAttribute('href')).toBe(`/people/${SOMEBODY.toUpperCase()}`);
    expect(theirs.link()?.closest('[title]')?.getAttribute('title')).toBe(SOMEBODY.toUpperCase());
  });

  it('keeps the UUID as stored, still linked, when user subjects are refused', async () => {
    const { element, link } = await render(null, ME);
    http
      .expectOne(SUBJECTS_URL)
      .flush({ error: 'access_denied' }, { status: 403, statusText: 'Forbidden' });
    await settle();
    TestBed.tick();
    expect(element.textContent?.trim()).toBe(ME);
    expect(link()?.getAttribute('href')).toBe(`/people/${ME}`);
  });

  it('renders a person UUID as text without a nested link when linked is false', async () => {
    const fixture = TestBed.createComponent(Names);
    fixture.componentRef.setInput('names', [{ name: ME, agentId: null }]);
    fixture.detectChanges();
    await settle();
    http.expectOne(SUBJECTS_URL).flush([{ subject: ME, username: 'wohlben' }]);
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('app-agent-name')?.textContent?.trim()).toBe('wohlben');
    expect(element.querySelector<HTMLElement>('app-agent-name span')?.title).toBe(ME);
    expect(element.querySelector('app-agent-name a')).toBeNull();
  });

  it('shows a name as text and keeps an id inside its part of the address', async () => {
    const id = '../../desk?x=<b>';
    const { element, link, answer } = await render(id, '<b>who</b>');
    expect(element.textContent).toBe('<b>who</b>');
    await answer((read) => read.flush({ ...recorded(STANDING), name: '<img src=x>' }));
    expect(link()?.textContent).toBe('<img src=x>');
    expect(element.querySelector('img, b')).toBeNull();
    const [, last, ...more] = link()!.getAttribute('href')!.split('/').slice(1);
    expect(more).toEqual([]);
    expect(decodeURIComponent(last)).toBe(id);
  });

  it('is text inside a link, and one read for an agent under two names', async () => {
    const agentId = idIn(STANDING);
    const fixture = TestBed.createComponent(Names);
    fixture.componentRef.setInput('names', [
      { name: STORED, agentId },
      { name: 'tok-another', agentId },
    ]);
    fixture.detectChanges();
    await settle();
    http.expectOne(`/workspaces/api/agents/${agentId}`).flush(recorded(STANDING));
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const names = [...element.querySelectorAll('app-agent-name')];
    expect(names.map((name) => name.textContent)).toEqual(['developer', 'developer']);
    expect(names.map((name) => name.querySelector('span')?.title)).toEqual([STORED, 'tok-another']);
    expect(element.querySelector('app-agent-name a')).toBeNull();
  });
});
