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
import type { ProjectStatusAgent } from '$core/workspaces/agents.consumes';
import { SelectedProject } from '$core/projects/selected-project';
import { AgentStatus } from './agent-status';

@Component({
  imports: [AgentStatus],
  template: `<app-agent-status [agent]="agent()" />`,
})
class Host {
  readonly agent = signal<ProjectStatusAgent>({});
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
        {
          provide: SelectedProject,
          useValue: { slug: signal('qits'), project: signal(undefined) },
        },
        // The open project's release requests follow the app's stream (`ProjectReleaseRequests`);
        // no project is open here, so nothing is read.
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } },
      ],
    });
  });

  function render(agent: ProjectStatusAgent) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.agent.set(agent);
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
      const element = render(adhocAgent(extra) as unknown as ProjectStatusAgent);
      expect(element.querySelector('[data-stopped]')).toBeNull();
      return element.querySelector('[data-adhoc-asleep]')?.textContent?.replace(/\s+/g, ' ').trim();
    };
    expect(line(waiting)).toBe(
      'waits for its terminal: it starts when you run qits agents adhoc restore fox.',
    );
    expect(line(stopped)).toBe(
      'stopped: it starts again, and hears its prompts, when you run qits agents adhoc restore fox.',
    );
    expect(line({ ...stopped, leader: SOMEBODY })).toContain('when its leader runs');
    expect(line({})).toBeUndefined();
  });

  it('offers Prompt agent to an ad-hoc agent’s leader only', () => {
    const attention = { code: 'IDLE_NO_WAIT', reason: 'Idle with no wait declared' };
    const prompts = (extra: object) => {
      const element = render(adhocAgent({ attention, ...extra }) as unknown as ProjectStatusAgent);
      expect(element.textContent).toContain('Idle with no wait declared');
      return [...element.querySelectorAll('a')].map((a) => a.textContent?.trim());
    };
    expect(prompts({})).toEqual(['Prompt agent']);
    expect(prompts({ leader: SOMEBODY })).toEqual([]);
  });
});
