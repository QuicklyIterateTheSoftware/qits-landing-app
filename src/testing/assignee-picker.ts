import type { HttpTestingController } from '@angular/common/http/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';

/** An event stream that says nothing, which the read of the live agents follows. */
export const SILENT_EVENTS = { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } };

/** qits-idp's list of users, read once the Assignee field is used. */
export const USERS_URL = '/idp/api/user-subjects';

/** qits-projects' open item counts per holder and worker limit (qits-5414). */
export const LOADS_URL = '/projects/api/work/loads';

/** qits-workspaces' workspace capacity (qits-5414). */
export const CAPACITY_URL = '/workspaces/api/capacity';

/** Two users and two agents of the project `qits`, for the picker's plain specs. */
export const USERS = [
  { subject: 'u-1', username: 'dana.weber' },
  { subject: 'u-2', username: 'nora.lind' },
];
export const AGENTS = {
  agents: [
    { agentId: 'a-1', name: null, entityId: 'qits-12', state: 'ACTIVE' },
    { agentId: 'a-2', name: 'scout', entityId: null, projectSlug: 'qits', state: 'ACTIVE' },
  ],
};
export const LOADS = {
  holders: [{ assigneeType: 'AGENT', assigneeId: 'a-1', openItems: 2 }],
  perWorker: 10,
};
export const CAPACITY = { grantable: 2 };

/** Answers every open read of the live agents. */
export function answerAgents(http: HttpTestingController, agents: object = AGENTS): void {
  for (const read of http.match((r) => r.url.startsWith('/workspaces/api/agents?'))) {
    if (!read.cancelled) read.flush(agents);
  }
}

/** Answers every open read of the work loads. */
export function answerLoads(http: HttpTestingController, loads: object = LOADS): void {
  for (const read of http.match(LOADS_URL)) {
    if (!read.cancelled) read.flush(loads);
  }
}

/** Answers every open read of the workspace capacity. */
export function answerCapacity(http: HttpTestingController, capacity: object = CAPACITY): void {
  for (const read of http.match(CAPACITY_URL)) {
    if (!read.cancelled) read.flush(capacity);
  }
}

/** The Assignee field in `element`. */
export const assigneeField = (element: Element) =>
  element.querySelector<HTMLInputElement>('input[aria-label="Assignee"]')!;

/** Uses the field as a person does: focus, then a press. */
export function openAssignees(element: Element): void {
  const field = assigneeField(element);
  field.dispatchEvent(new Event('focus'));
  field.click();
}

/** The entries of the open list, by their words. */
export const assigneeOptions = (element: Element) =>
  [...element.querySelectorAll<HTMLElement>('app-assignee-picker [role=option]')].map((option) => ({
    option,
    text: option.textContent!.replace(/\s+/g, ' ').trim(),
  }));

/** Presses the entry called `text`. */
export function chooseAssignee(element: Element, text: string): void {
  const found = assigneeOptions(element).find((o) => o.text === text);
  if (!found) throw new Error(`no entry ${text}`);
  found.option.click();
}
