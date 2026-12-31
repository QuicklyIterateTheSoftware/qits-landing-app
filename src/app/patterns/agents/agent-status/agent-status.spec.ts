import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { EMPTY } from 'rxjs';
import {
  adhocAgent,
  provideSignedInAs,
  SOMEBODY,
  stopped,
  waiting,
} from '../../../../testing/adhoc';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import type { ListedAgent } from '$core/workspaces/agents.consumes';
import { testProjectScope } from '../../../../testing/project-scope';
import { AgentStatus } from './agent-status';

@Component({
  imports: [AgentStatus],
  template: `<app-agent-status [agent]="agent()" />`,
})
class Host {
  readonly agent = signal({} as ListedAgent);
}

/** `AgentStatus`'s run state line (epic qits-1667); its waits and attention are the pages' specs'. */
describe('AgentStatus', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTestPlatformOrigins(),
        provideSignedInAs(),
        testProjectScope(signal(undefined)),
        // The page's release requests follow the app's stream (`ProjectReleaseRequests`);
        // it shows no project's here, so nothing is read.
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } },
      ],
    });
  });

  function render(agent: Partial<ListedAgent>) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.agent.set(agent as ListedAgent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('says a stopped agent was stopped by a person, and how it starts again', () => {
    const element = render({ agentId: 'a-1', runState: 'STOPPED' });
    expect(element.querySelector('[data-stopped]')?.textContent?.replace(/\s+/g, ' ')).toContain(
      'stopped by a person: it starts again when somebody restarts or prompts it.',
    );
  });

  it('says nothing about an agent that is not stopped', () => {
    for (const runState of ['RUNNING', 'QUEUED', undefined] as const) {
      const element = render({ agentId: 'a-1', runState });
      expect(element.querySelector('[data-stopped]')).toBeNull();
      expect(element.textContent?.trim()).toBe('');
    }
  });

  it('says what opens an ad-hoc agent, to its leader and to others (qits-4758)', () => {
    const line = (extra: object) => {
      const element = render(adhocAgent(extra) as unknown as ListedAgent);
      expect(element.querySelector('[data-stopped]')).toBeNull();
      return element.querySelector('[data-adhoc-asleep]')?.textContent?.replace(/\s+/g, ' ').trim();
    };
    expect(line(waiting)).toBe('It starts when you run qits agents adhoc restore fox.');
    expect(line(stopped)).toBe(
      'It starts again, and hears its prompts, when you run qits agents adhoc restore fox.',
    );
    expect(line({ ...stopped, leader: SOMEBODY })).toContain('when its leader runs');
    expect(line({})).toBeUndefined();
  });

  it('opens the item of another project in that project (qits-5428)', () => {
    const element = render({
      agentId: 'a-1',
      entityId: 'nodes-32',
      attention: { code: 'BLOCKED_NO_DESK', reason: 'No desk', since: null, waitId: null },
    });
    const link = element.querySelector('a[data-action]');
    expect(link?.textContent?.trim()).toBe('Open item');
    expect(link?.getAttribute('href')).toBe('/work/detail/nodes-32');
  });

  it('opens the request and the step of another project in that project (qits-5404)', () => {
    // The desk is an agent of `qits`, the open project, and waits on a request of `nodes`.
    const hrefs = (wait: object) => {
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.agent.set({
        agentId: 'desk',
        waits: [{ id: 'w-1', ...wait }],
        attention: { code: 'WAIT_OVERDUE', reason: 'Overdue', since: null, waitId: 'w-1' },
      } as unknown as ListedAgent);
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const trigger = element.querySelector<HTMLButtonElement>(
        '[data-wait] qits-rr-ref button.qits-rr-ref',
      );
      if (trigger) {
        trigger.click();
        fixture.detectChanges();
      }
      return ['[data-wait] a', 'a[data-action]'].map((link) =>
        element.querySelector(link)?.getAttribute('href'),
      );
    };
    const request = { subjectKind: 'RELEASE_REQUEST', subjectQualifiedId: 'nctrl-rr-7' };
    const nodes = '/releases/requests/nctrl-rr-7';
    expect(hrefs({ ...request, subjectProjectSlug: 'nodes' })).toEqual([nodes, nodes]);
    // Its id does not name its project, so nothing links while the wait does not say it.
    expect(hrefs({ ...request, subjectProjectSlug: null })).toEqual([undefined, undefined]);
    const step = '/releases/builds/42';
    expect(hrefs({ subjectKind: 'CI_RUN', subjectRef: '42', subjectProjectSlug: 'nodes' })).toEqual(
      [step, step],
    );
  });

  it('offers Prompt agent to an ad-hoc agent’s leader only', () => {
    const attention = { code: 'IDLE_NO_WAIT', reason: 'Idle with no wait declared' };
    const prompts = (extra: object) => {
      const element = render(adhocAgent({ attention, ...extra }) as unknown as ListedAgent);
      expect(element.textContent).toContain('Idle with no wait declared');
      return [...element.querySelectorAll('a')].map((a) => a.textContent?.trim());
    };
    expect(prompts({})).toEqual(['Prompt agent']);
    expect(prompts({ leader: SOMEBODY })).toEqual([]);
  });
});
