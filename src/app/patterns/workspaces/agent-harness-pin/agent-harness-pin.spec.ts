import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import {
  workspacesGoldenMaster,
  workspacesGoldenMasters,
} from '../../../../testing/golden-masters';
import { AgentHarnessPin } from './agent-harness-pin';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const WORKING = 'an agent working on a ticket';
const { agentId } = workspacesGoldenMasters.operation(WORKING, 'setAgentHarnessPin').params;
const HARNESS_PIN = `/workspaces/api/agents/${agentId}/harness-pin`;

@Component({
  imports: [AgentHarnessPin],
  template: `<app-agent-harness-pin
    [agentId]="agentId"
    [pinned]="pinned()"
    (changed)="changed = changed + 1"
  />`,
})
class Host {
  readonly agentId = agentId;
  readonly pinned = signal(false);
  changed = 0;
}

describe('AgentHarnessPin', () => {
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

  function render(pinned = false) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.pinned.set(pinned);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = () => element.querySelector<HTMLButtonElement>('button')!;
    const alert = () => element.querySelector<HTMLElement>('[role=alert]');
    return { fixture, button, alert };
  }

  it('pins the harness on click, disables while pending, and emits changed', async () => {
    const { fixture, button, alert } = render(false);
    expect(button().textContent?.trim()).toBe('Pin harness');
    button().click();
    fixture.detectChanges();
    expect(button().textContent?.trim()).toBe('Pinning…');
    expect(button().disabled).toBe(true);
    await settle();
    const request = http.expectOne(HARNESS_PIN);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ pinned: true });
    request.flush(workspacesGoldenMaster(WORKING, 'setAgentHarnessPin'));
    await settle();
    fixture.detectChanges();
    expect(fixture.componentInstance.changed).toBe(1);
    expect(button().disabled).toBe(false);
    expect(alert()).toBeNull();
  });

  it('unpins the harness when already pinned', async () => {
    const { fixture, button } = render(true);
    expect(button().textContent?.trim()).toBe('Unpin harness');
    button().click();
    fixture.detectChanges();
    expect(button().textContent?.trim()).toBe('Unpinning…');
    expect(button().disabled).toBe(true);
    await settle();
    const request = http.expectOne(HARNESS_PIN);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ pinned: false });
    request.flush({
      ...(workspacesGoldenMaster(WORKING, 'setAgentHarnessPin') as object),
      harnessPinned: false,
    });
    await settle();
    fixture.detectChanges();
    expect(fixture.componentInstance.changed).toBe(1);
    expect(button().disabled).toBe(false);
  });

  it('shows the service’s refusal in an alert without emitting changed', async () => {
    const { fixture, button, alert } = render(false);
    button().click();
    fixture.detectChanges();
    await settle();
    const message = 'Only an active agent can have its harness pinned.';
    http
      .expectOne(HARNESS_PIN)
      .flush({ message, code: 'AGENT_NOT_ACTIVE' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect(fixture.componentInstance.changed).toBe(0);
    expect(alert()?.textContent?.trim()).toBe(
      `The agent’s harness was not pinned — 409 ${message}`,
    );
    expect(button().disabled).toBe(false);
  });

  it('shows the HTTP status when a refusal has no message, and clears on retry', async () => {
    const { fixture, button, alert } = render(true);
    button().click();
    fixture.detectChanges();
    await settle();
    http.expectOne(HARNESS_PIN).flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    fixture.detectChanges();
    expect(alert()?.textContent?.trim()).toBe('The agent’s harness was not unpinned — 500.');
    expect(fixture.componentInstance.changed).toBe(0);

    button().click();
    fixture.detectChanges();
    expect(alert()).toBeNull();
    await settle();
    http.expectOne(HARNESS_PIN).flush({
      ...(workspacesGoldenMaster(WORKING, 'setAgentHarnessPin') as object),
      harnessPinned: false,
    });
    await settle();
    fixture.detectChanges();
    expect(fixture.componentInstance.changed).toBe(1);
    expect(alert()).toBeNull();
  });
});
