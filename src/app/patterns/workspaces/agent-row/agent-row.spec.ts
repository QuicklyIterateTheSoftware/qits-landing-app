import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AgentRow, type AgentRowAgent } from './agent-row';

@Component({
  imports: [AgentRow],
  template: `<app-agent-row [agent]="agent()" [slug]="slug()" />`,
})
class Host {
  readonly agent = signal({} as AgentRowAgent);
  readonly slug = signal<string | undefined>('qits');
}

describe('AgentRow', () => {
  function render(agent: Partial<AgentRowAgent>, slug: string | undefined = 'qits') {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.agent.set(agent as AgentRowAgent);
    fixture.componentInstance.slug.set(slug);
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
    expect(element.querySelector('a')?.getAttribute('href')).toBe(
      '/projects/qits/releases/agents/a-617',
    );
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

  it('has no link without a project', () => {
    expect(render({ agentId: 'a-617', entityId: 'qits-617' }, '').querySelector('a')).toBeNull();
  });

  it('has no link without the agent’s id', () => {
    expect(render({ entityId: 'qits-617' }).querySelector('a')).toBeNull();
  });

  it('names an agent without an item by its id, and links it', () => {
    const element = render({ agentId: 'a1' });
    expect(element.querySelector('a')?.getAttribute('href')).toBe(
      '/projects/qits/releases/agents/a1',
    );
    expect(element.textContent).toContain('a1');
  });
});
