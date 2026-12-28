import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { AgentRow, type AgentRowAgent } from './agent-row';

@Component({
  imports: [AgentRow],
  template: `<app-agent-row [agent]="agent()" />`,
})
class Host {
  readonly agent = signal({} as AgentRowAgent);
}

describe('AgentRow', () => {
  let fixture: ComponentFixture<Host>;
  function render(agent: Partial<AgentRowAgent>) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.agent.set(agent as AgentRowAgent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('links the agent’s page and says how the agent runs', () => {
    const element = render({
      agentId: 'a-617',
      entityId: 'qits-617',
      entityTitle: 'Fix it',
      state: 'ACTIVE',
      runState: 'RUNNING',
      harness: 'CLAUDE',
      activity: 'BUSY',
    });
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/agents/a-617');
    expect(element.textContent).toContain('Fix it');
    expect(element.textContent).toContain('active');
    expect(element.textContent).toContain('running');
    expect(element.textContent).toContain('working');
    expect(element.textContent).toContain('claude');
  });

  it('names a declared wait, and never calls it waiting on you (qits-1229)', () => {
    const element = render({
      entityId: 'qits-617',
      activity: 'WAITING',
      waitingOn: 'release-request rr-1',
    });
    expect(element.querySelector('[role=status]')?.textContent).toContain(
      'waiting on release-request rr-1',
    );
    expect(element.textContent).not.toContain('waiting on you');
  });

  it('says a person is awaited when the agent waits without a declared wait', () => {
    const element = render({ entityId: 'qits-617', activity: 'WAITING' });
    expect(element.textContent).toContain('waiting on you');
    expect(element.querySelector('[role=status]')).toBeNull();
  });

  it('says an idle or waiting agent on a VERIFIED item is done, awaiting acceptance (qits-1776)', () => {
    const element = render({ entityId: 'qits-617', activity: 'WAITING', entityStatus: 'VERIFIED' });
    expect(element.textContent).toContain('done, awaiting acceptance');
    expect(element.textContent).not.toContain('waiting on you');
  });

  it('says an idle agent on a DONE item is done (qits-1776)', () => {
    const idle = render({ entityId: 'qits-617', activity: 'IDLE', entityStatus: 'DONE' });
    expect(idle.textContent).toContain('done');
    expect(idle.textContent).not.toContain('idle');
  });

  it('keeps a working agent on a VERIFIED item working (qits-1776)', () => {
    const element = render({ entityId: 'qits-617', activity: 'BUSY', entityStatus: 'VERIFIED' });
    expect(element.textContent).toContain('working');
    expect(element.textContent).not.toContain('done');
  });

  it('marks an admin agent (qits-5065)', () => {
    expect(render({ agentId: 'a1', admin: true }).textContent).toContain('admin agent');
  });

  it('gives any other agent no admin mark', () => {
    expect(render({ agentId: 'a1', admin: false }).textContent).not.toContain('admin');
  });

  it('awaits no person while the agent’s item, of any project, has an unmet need (qits-5418)', async () => {
    const element = render({ agentId: 'a1', entityId: 'nodes-5', activity: 'WAITING' });
    expect(element.textContent).toContain('waiting on you');
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    await settle();
    TestBed.inject(HttpTestingController)
      .expectOne('/projects/api/work/nodes-5')
      .flush({ qualifiedId: 'nodes-5', needs: [{ qualifiedId: 'qits-7', met: false }] });
    await settle();
    fixture.detectChanges();
    expect(element.textContent).not.toContain('waiting on you');
  });

  it('names the project of an agent without an item, its own or its repository’s', () => {
    expect(render({ agentId: 'a1', name: 'x', projectSlug: 'nodes' }).textContent).toContain(
      'nodes',
    );
    TestBed.resetTestingModule();
    const dispatched = { agentId: 'a2', name: 'y', repositoryProjectSlug: 'billing' };
    expect(render(dispatched).textContent).toContain('billing');
  });

  it('titles an agent by its session, with its own name beside it once (qits-5785)', () => {
    const link = (element: HTMLElement) => element.querySelector('a')?.textContent?.trim();
    const agent = { agentId: 'a1', name: 'worker-5', projectSlug: 'qits' };
    const one = render({ ...agent, sessionName: '1/2 qits-12 Fix the login' });
    expect(link(one)).toBe('1/2 qits-12 Fix the login');
    expect(one.textContent?.match(/worker-5/g)).toHaveLength(1);
    TestBed.resetTestingModule();
    const several = render({ ...agent, sessionName: '1/3 worker-5' });
    expect(link(several)).toBe('1/3 worker-5');
    expect(several.textContent?.match(/worker-5/g)).toHaveLength(1);
  });

  it('has no link without the agent’s id', () => {
    expect(render({ entityId: 'qits-617' }).querySelector('a')).toBeNull();
  });

  it('names an agent without an item by its id, and links it', () => {
    const element = render({ agentId: 'a1' });
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/agents/a1');
    expect(element.textContent).toContain('a1');
  });
});
