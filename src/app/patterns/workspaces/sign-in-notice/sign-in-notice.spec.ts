import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HARNESS_REPORT } from '$core/workspaces/agent-sign-in.operations';
import { workspaceDaemonGoldenMaster } from '../../../../testing/golden-masters';
import { SignInNotice, type HarnessReportRead } from './sign-in-notice';

const SIGNED_IN = 'a workspace daemon with a signed-in harness';
const SIGNED_OUT = 'a workspace daemon with a harness nobody signed in';

/** The harness setup's `HARNESS_REPORT` read, answered with `state`'s recorded report. */
const reportOf = (state: string) =>
  ({
    operation: HARNESS_REPORT,
    hasValue: () => true,
    value: signal(workspaceDaemonGoldenMaster(state, 'availableAgents')),
  }) as unknown as HarnessReportRead;

@Component({
  imports: [SignInNotice],
  template: `<app-sign-in-notice
    [report]="report()"
    [harness]="harness()"
    [adhoc]="adhoc()"
    [commandId]="commandId()"
    [opening]="opening()"
    [problem]="problem()"
    (open)="opened.push($event)"
  />`,
})
class Host {
  readonly report = signal(reportOf(SIGNED_IN));
  readonly harness = signal<string | null>('CLAUDE');
  readonly adhoc = signal(false);
  readonly commandId = signal<string | null>(null);
  readonly opening = signal(false);
  readonly problem = signal<string | null>(null);
  readonly opened: unknown[] = [];
}

/** `SignInNotice` on qits-workspace-daemon's recorded harness reports. */
describe('SignInNotice', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  function render(report: string, harness: string | null = 'CLAUDE', adhoc = false) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.report.set(reportOf(report));
    fixture.componentInstance.harness.set(harness);
    fixture.componentInstance.adhoc.set(adhoc);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, text: () => element.textContent?.replace(/\s+/g, ' ') ?? '' };
  }

  it('says nothing while the harness is signed in', () => {
    const { text } = render(SIGNED_IN);
    expect(text().trim()).toBe('');
  });

  it('says nothing about a harness other than the agent’s', () => {
    const { text } = render(SIGNED_OUT, 'AGY');
    expect(text().trim()).toBe('');
  });

  it('links platform workspaces to Agent configuration instead of opening a terminal', () => {
    const { element, text } = render(SIGNED_OUT, 'CLAUDE', false);
    expect(text()).toContain('Nobody has signed Claude Code in');
    expect(text()).toContain('Agent configuration');
    expect(element.querySelector('button')).toBeNull();
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/agent-configuration');
  });

  it('offers the sign-in terminal for ad-hoc workspaces and steps aside once it is open', () => {
    const { fixture, element, text } = render(SIGNED_OUT, 'CLAUDE', true);
    expect(text()).toContain('Nobody has signed Claude Code in');
    element.querySelector('button')!.click();
    expect(fixture.componentInstance.opened).toEqual(['CLAUDE']);
    fixture.componentInstance.opening.set(true);
    fixture.detectChanges();
    expect(text()).toContain('Opening…');
    fixture.componentInstance.opening.set(false);
    fixture.componentInstance.commandId.set('c-1');
    fixture.detectChanges();
    expect(text().trim()).toBe('');
  });

  it('says why the terminal did not open for ad-hoc workspaces', () => {
    const { fixture, text } = render(SIGNED_OUT, 'CLAUDE', true);
    fixture.componentInstance.problem.set('The sign-in terminal did not open — 503.');
    fixture.detectChanges();
    expect(text()).toContain('The sign-in terminal did not open — 503.');
  });
});
