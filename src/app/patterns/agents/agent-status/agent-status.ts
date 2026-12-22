import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import { SelectedProject } from '$core/projects/selected-project';
import { adhocStanding, restoreCommand } from '$core/workspaces/adhoc';
import { AdhocLeaders } from '$core/workspaces/adhoc-leaders';
import { attentionAction, waitSubject, type WaitSubject } from '$core/workspaces/agent-attention';
import type { AgentWait, ProjectStatusAgent } from '$core/workspaces/agents.consumes';
import { OpenProjectWaits } from '$core/workspaces/open-project-waits';

/**
 * What an agent waits on and what it needs a person for (epic qits-1681), as the Agents page's rows
 * and the agent page's header show it: a line per open wait (`waitSubject`: the subject, linked
 * where it has a page, and its state), then, when the agent needs a person, the attention's reason
 * in the danger tone with its action (`attentionAction`: Prompt agent → the agent page's Chat tab, Open
 * item → the item, or the overdue wait's subject). A STOPPED agent (epic qits-1667) says so first:
 * a person stopped it, and nothing starts it again until somebody restarts or prompts it. Shows
 * nothing for an agent with none of these.
 *
 * An ad-hoc agent (qits-4758) that waits for its terminal or is stopped says so, with the command
 * that opens it; Prompt agent is offered to its leader only, as nobody else may prompt it.
 *
 * Its links are declared exits (epic qits-2000), chosen in the template by the subject's kind: a
 * wait's subject (`open-agent-wait`: its release request, its work item, the item whose comments it
 * waits on) and the attention's action (`act-on-agent-attention`: Prompt agent → the Chat tab, Open
 * item → the item, an overdue release request → the request). A CI run, as a subject or an overdue
 * action, is a qits-release step run and opens the step's page (qits-4063; it was qits-ci's run
 * page). qits-workspaces calls a wait overdue only on a release request or a CI run, so no other
 * subject has an overdue action.
 *
 * The context is what the app already holds (`OpenProjectWaits`, qits-2146): the open project's
 * slug, its release requests (`ProjectReleaseRequests`) and its work; it reads nothing itself.
 *
 * Its agent is one of the project's ACTIVE agents as `PROJECT_AGENTS` cuts it (the Agents page's
 * rows, the agent page's header), and it marks what it shows (qits-2141): the agent
 * (`qitsEntity`, by `agentId`) around every line, each wait's line its wait (by `id`), each
 * subject's words and state derived from the wait's own fields, the attention's reason its field
 * and its action derived from the attention. A subject's state, and a release request's or an
 * item's words, may come from the project's release requests or its work rather than the wait: the
 * marks name the wait's fields only.
 */
@Component({
  selector: 'app-agent-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    <div [qitsEntity]="agent()" entityKey="agentId">
      @if (standing() === 'waiting' || standing() === 'stopped') {
        <p
          class="m-0 text-sm text-fg-soft"
          data-adhoc-asleep
          [fieldOf]="agent()"
          [qitsField]="{ derived: ['runState', 'phase', 'adhoc', 'leader', 'name'] }"
        >
          @if (standing() === 'waiting') {
            <strong class="font-semibold text-fg">waits for its terminal</strong>: it starts when
          } @else {
            <strong class="font-semibold text-fg">stopped</strong>: it starts again, and hears its
            prompts, when
          }
          {{ leads() ? 'you run' : 'its leader runs' }}
          <code class="font-mono text-xs wrap-anywhere">{{ restore() }}</code
          >.
        </p>
      } @else if (agent().runState === 'STOPPED') {
        <p
          class="m-0 text-sm text-fg-soft"
          data-stopped
          [fieldOf]="agent()"
          [qitsField]="{ derived: ['runState'] }"
        >
          <strong class="font-semibold text-fg">stopped</strong> by a person: it starts again when
          somebody restarts or prompts it.
        </p>
      }
      @for (wait of agent().waits ?? []; track wait.id ?? $index) {
        @let subject = subjectOf(wait);
        <p
          class="m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-fg-soft"
          data-wait
          [qitsEntity]="wait"
          entityKey="id"
        >
          <span>waits on</span>
          @switch (slug() && subject.id ? subject.kind : null) {
            @case ('RELEASE_REQUEST') {
              <a
                class="text-accent"
                [qitsExit]="opening.releaseRequest"
                [exitParams]="{ slug: slug(), requestId: subject.id! }"
                [fieldOf]="wait"
                [qitsField]="{
                  derived: [
                    'subjectKind',
                    'subjectQualifiedId',
                    'subjectId',
                    'subjectRef',
                    'label',
                  ],
                }"
                >{{ subject.text }}</a
              >
            }
            @case ('WORK_ITEM') {
              <a
                class="text-accent"
                [qitsExit]="opening.workItem"
                [exitParams]="{ slug: slug(), id: subject.id! }"
                [fieldOf]="wait"
                [qitsField]="{
                  derived: [
                    'subjectKind',
                    'subjectQualifiedId',
                    'subjectId',
                    'subjectRef',
                    'label',
                  ],
                }"
                >{{ subject.text }}</a
              >
            }
            @case ('CI_RUN') {
              <a
                class="text-accent"
                [qitsExit]="opening.step"
                [exitParams]="{ slug: slug(), stepRunId: subject.id! }"
                [fieldOf]="wait"
                [qitsField]="{ derived: ['subjectKind', 'subjectId', 'subjectRef', 'label'] }"
                >{{ subject.text }}</a
              >
            }
            @case ('COMMENTS') {
              <a
                class="text-accent"
                [qitsExit]="opening.comments"
                [exitParams]="{ slug: slug(), id: subject.id! }"
                [fieldOf]="wait"
                [qitsField]="{
                  derived: [
                    'subjectKind',
                    'subjectQualifiedId',
                    'subjectId',
                    'subjectRef',
                    'label',
                  ],
                }"
                >{{ subject.text }}</a
              >
            }
            @default {
              <span
                class="text-fg"
                [fieldOf]="wait"
                [qitsField]="{ derived: ['subjectKind', 'subjectId', 'subjectRef', 'label'] }"
                >{{ subject.text }}</span
              >
            }
          }
          @if (subject.state; as state) {
            <span
              class="text-xs font-semibold"
              [fieldOf]="wait"
              [qitsField]="{ derived: ['subjectKind', 'subjectState'] }"
              >{{ state }}</span
            >
          }
        </p>
      }
      @if (action(); as action) {
        <p class="m-0 flex flex-wrap items-baseline gap-x-2 text-sm" data-attention>
          <span class="text-danger" [fieldOf]="agent()" qitsField="attention.reason">{{
            agent().attention?.reason
          }}</span>
          @switch (action.kind) {
            @case ('prompt') {
              @if (opens() && slug() && agent().agentId; as agentId) {
                <a
                  class="font-semibold text-fg"
                  [qitsExit]="acting.prompt"
                  [exitParams]="{ slug: slug(), agentId }"
                  [fieldOf]="agent()"
                  [qitsField]="{ derived: ['attention.code', 'attention.waitId', 'waits'] }"
                  data-action
                  >{{ action.label }}</a
                >
              }
            }
            @case ('open-item') {
              @if (slug() && action.itemId; as id) {
                <a
                  class="font-semibold text-fg"
                  [qitsExit]="acting.openItem"
                  [exitParams]="{ slug: slug(), id }"
                  [fieldOf]="agent()"
                  [qitsField]="{ derived: ['attention.code', 'entityId'] }"
                  data-action
                  >{{ action.label }}</a
                >
              }
            }
            @case ('subject') {
              @if (
                slug() && action.subject.kind === 'RELEASE_REQUEST' && action.subject.id;
                as requestId
              ) {
                <a
                  class="font-semibold text-fg"
                  [qitsExit]="acting.overdueRequest"
                  [exitParams]="{ slug: slug(), requestId }"
                  [fieldOf]="agent()"
                  [qitsField]="{ derived: ['attention.code', 'attention.waitId', 'waits'] }"
                  data-action
                  >{{ action.label }}</a
                >
              } @else if (slug() && action.subject.kind === 'CI_RUN' && action.subject.id) {
                <a
                  class="font-semibold text-fg"
                  [qitsExit]="acting.overdueStep"
                  [exitParams]="{ slug: slug(), stepRunId: action.subject.id }"
                  [fieldOf]="agent()"
                  [qitsField]="{ derived: ['attention.code', 'attention.waitId', 'waits'] }"
                  data-action
                  >{{ action.label }}</a
                >
              }
            }
          }
        </p>
      }
    </div>
  `,
})
export class AgentStatus {
  readonly agent = input.required<ProjectStatusAgent>();

  private readonly selected = inject(SelectedProject);
  private readonly waits = inject(OpenProjectWaits);
  private readonly leaders = inject(AdhocLeaders);

  /** An ad-hoc agent's standing; null for any other. */
  protected readonly standing = computed(() => adhocStanding(this.agent()));
  protected readonly leads = computed(() => this.leaders.leads(this.agent()));
  protected readonly opens = computed(() => this.leaders.opens(this.agent()));
  protected readonly restore = computed(() => restoreCommand(this.agent()));

  /** A wait's subject, one exit per kind that has a page here (epic qits-2000). */
  protected readonly opening = outcomes('open-agent-wait', {
    releaseRequest: exit('projects/:slug/releases/requests/:requestId'),
    workItem: exit('projects/:slug/work/detail/:id'),
    comments: exit('projects/:slug/work/detail/:id'),
    step: exit('projects/:slug/releases/builds/:stepRunId'),
  });

  /** What to do about the agent's attention, one exit per action (epic qits-2000). */
  protected readonly acting = outcomes('act-on-agent-attention', {
    prompt: exit('projects/:slug/releases/agents/:agentId/chat'),
    openItem: exit('projects/:slug/work/detail/:id'),
    overdueRequest: exit('projects/:slug/releases/requests/:requestId'),
    overdueStep: exit('projects/:slug/releases/builds/:stepRunId'),
  });

  /** The open project's slug, the exits' param. */
  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /** What the wait `wait` waits on, as its line says it (`waitSubject`, in the open project). */
  protected subjectOf(wait: AgentWait): WaitSubject {
    return waitSubject(wait, this.waits.context());
  }

  protected readonly action = computed(() => attentionAction(this.agent(), this.waits.context()));
}
