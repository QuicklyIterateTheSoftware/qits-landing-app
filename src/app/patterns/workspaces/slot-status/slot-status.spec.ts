import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ME, provideSignedInAs } from '../../../../testing/adhoc';
import type { SlotDetail } from '$core/workspaces/agents.consumes';
import { SlotStatus } from './slot-status';

@Component({
  imports: [SlotStatus],
  template: `<app-slot-status [slot]="slot()" [hosted]="hosted()" />`,
})
class Host {
  readonly slot = signal({} as SlotDetail);
  readonly hosted = signal<number | undefined>(undefined);
}

describe('SlotStatus', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideSignedInAs()],
    }),
  );

  function render(slot: Partial<SlotDetail>, hosted?: number) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.slot.set(slot as SlotDetail);
    fixture.componentInstance.hosted.set(hosted);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
  }

  it('shows the container, a connected daemon and the hosted agents', () => {
    const text = render(
      {
        runtimeStatus: 'RUNNING',
        placement: 'TARGET',
        daemonConnectedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        daemonVersion: '1.2.3',
        daemonOutdated: true,
      },
      1,
    );
    expect(text).toContain('running');
    expect(text).toContain('placed on a runner');
    expect(text).toContain('connected 5m ago');
    expect(text).toContain('version 1.2.3');
    expect(text).toContain('outdated');
    expect(text).toContain('1 agent');
  });

  it('names the node of a workspace placed through nodes-control, and when that node is away', () => {
    expect(
      render({ runtimeStatus: 'RUNNING', placement: 'TARGET', home: 'nodes', node: 'ws-proof' }),
    ).toContain('runningon node ws-proof');
    const away = render({
      runtimeStatus: 'RUNNING',
      placement: 'TARGET',
      home: 'nodes',
      node: 'ws-proof',
      runtimeError:
        'node away: nodes-control has heard nothing of node ws-proof since 2026-12-26T10:00:00Z; the container most probably runs on',
    });
    expect(away).toContain('on node ws-proof, which is awaynode awaynode away: nodes-control');
    expect(away).not.toContain('placed on a runner');
  });

  it('says that no node had space, as the refused start left it', () => {
    const text = render({
      runtimeStatus: 'STOPPED',
      placement: 'TARGET',
      home: 'nodes',
      runtimeError:
        'no space available: 6144 MiB were asked for, and the most that a fitting node has free is 512 MiB',
    });
    expect(text).toContain('no node yet: its next start chooses one');
    expect(text).toContain('no space available: 6144 MiB were asked for');
  });

  it('says so when the daemon should be up and is not, and shows the container’s error', () => {
    const text = render({ runtimeStatus: 'RUNNING', runtimeError: 'image pull failed' });
    expect(text).toContain('Not connected');
    expect(text).toContain('image pull failed');
    expect(text).not.toContain('Agents');
  });

  it('warns that its agents run without their configuration, why and what to do (qits-5154)', () => {
    const text = render({
      runtimeStatus: 'RUNNING',
      agentConfigurationError: 'qits-projects did not answer',
    });
    expect(text).toContain('run without their configured prompts and MCP servers');
    expect(text).toContain('Reason: qits-projects did not answer');
    expect(text).toContain('stop the workspace and start it again');
  });

  it('gives a workspace with its agent configuration no such warning', () => {
    expect(render({ runtimeStatus: 'RUNNING' })).not.toContain('MCP servers');
  });

  it('has no daemon to reach while no container runs', () => {
    const text = render({ runtimeStatus: 'PROVISIONING', placement: 'TARGET' }, 0);
    expect(text).toContain('No container running');
    expect(text).toContain('0 agents');
  });

  it('marks a workspace made for admin agents, and no other (qits-5065)', () => {
    const text = render({ runtimeStatus: 'RUNNING', admin: true });
    expect(text).toContain('admin agent');
    expect(text).toContain('may do admin work, such as creating a project');
    expect(render({ runtimeStatus: 'RUNNING', admin: false })).not.toContain('admin');
  });

  it('names an ad-hoc workspace’s leader and machine, and no slot (qits-4758)', () => {
    const led = { adhoc: true, leader: ME, host: 'contract-laptop' };
    const text = render({ runtimeStatus: 'RUNNING', placement: 'TARGET', ...led });
    expect(text).toContain('led by you on contract-laptop');
    expect(text).toContain('uses no slot');
    expect(text).not.toContain('placed on a runner');
  });
});
