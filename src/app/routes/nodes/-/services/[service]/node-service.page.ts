import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  QitsTriggers,
  stay,
} from '@qits/angular';
import type { DeployedApplication } from '$core/deployments/deployments.consumes';
import { MOVE_ROLES } from '$core/deployments/service-moves';
import { viewerHasRole } from '$core/auth/viewer-roles';
import {
  DEPLOYMENTS,
  isPending,
  isWithoutDefinition,
  memoryLimitLabel,
  NOTHING,
  runningLabel,
  serviceName,
  serviceNetworks,
  serviceStateLabel,
  serviceTone,
  swarmTitle,
  taskNodeLabel,
  taskTone,
} from '$core/nodes/node-services';
import { followChanged, readSettled } from '$core/events/live-changes';
import { SERVICE_EVENTS } from '$core/nodes/nodes-events';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import {
  nodesRefusal,
  READ_FORBIDDEN,
  readForbidden,
  TERMINAL_FORBIDDEN,
} from '$core/nodes/nodes-refusals';
import type {
  ServiceDetails,
  ServiceLogLineEntry,
  ServiceLogsAnswer,
  ServiceTaskEntry,
  SwarmState,
} from '$core/nodes/nodes.consumes';
import {
  OPEN_NODE_TERMINAL,
  SERVICE_LOGS,
  SERVICE_READ,
  SWARM_STATES,
} from '$core/nodes/nodes.operations';
import { pollServices } from '$core/nodes/poll-services';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { isMissing } from '$core/resources/resource-family';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { ServiceLinks } from '$patterns/nodes/service-links/service-links';
import { ServiceMove } from '$patterns/nodes/service-move/service-move';
import { ServiceResult } from '$patterns/nodes/service-result/service-result';
import { ServiceResults } from '$patterns/nodes/service-results/service-results';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { JsonBlock } from '$ui/components/json-block/json-block';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

/** Which task's logs are open, or all running tasks. */
type LogScope =
  { readonly kind: 'all' } | { readonly kind: 'task'; readonly task: ServiceTaskEntry };

/** Control characters a terminal acts on and a page cannot show. */
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/** The derived marks of the page's values. */
const marks = {
  name: { derived: ['name', 'application', 'id'] },
  state: { derived: ['state', 'lastState'] },
  since: { derived: ['stateSince'] },
  running: { derived: ['running', 'replicas'] },
  networks: { derived: ['live.networks'] },
  value: { derived: ['image', 'application', 'memoryMb'] },
  requested: { derived: ['requestedBy', 'requestedAt'] },
  environment: { derived: ['environment', 'image'] },
  secrets: { derived: ['secretNames'] },
  inspect: { derived: ['inspect'] },
  hidden: { derived: ['image', 'name'] },
  noResult: { derived: ['result'] },
  noTasks: { derived: ['tasks'] },
  swarm: { derived: ['actingManager.target', 'id'] },
  away: { derived: ['away', 'actingManager.target'] },
  node: { derived: ['node.target', 'node.hostname'] },
  taskState: { derived: ['state'] },
  health: { derived: ['health'] },
  end: { derived: ['exitCode', 'outOfMemory'] },
  taskSince: { derived: ['since'] },
  taskTerminal: { derived: ['state', 'node.target', 'container'] },
  logTaskProblem: { derived: ['slot', 'node.target', 'node.hostname', 'problem'] },
  logAt: { derived: ['at'] },
  logTask: { derived: ['slot', 'node'] },
  logText: { derived: ['text'] },
} as const;

/**
 * One service of a Docker swarm that nodes-control runs, at `/nodes/-/services/<its id>` (qits-5769;
 * contract §16): how it is, what became of its last change with the tasks that failed, its tasks, and,
 * folded, the earlier changes (read when opened), its environment with the names of its secrets, and
 * Docker's inspect document. No secret's value is ever in an answer. While a service is being taken
 * over most of it is not known, and right after it nodes-control hides every value of the environment:
 * the page says so. It changes no service itself: that is for whoever requested it.
 *
 * A service of qits-deployments leads to its component and its project's deployment requests
 * (`app-service-links`), and has *Move to another node* for the roles that may (`app-service-move`,
 * qits-5941), which shows the move to everybody and leads to the new copy, also when this one is gone.
 *
 * Staleness (qits-1270): nodes-control announces no change of a service, so the page polls while it is
 * visible, every 15 s and every 5 s while its last change is under way (`pollServices`).
 * `SERVICE_EVENTS` and a change of the nodes (`followNodes`) read at once. One that is gone
 * meanwhile (404) is said to be.
 */
@Component({
  selector: 'app-node-service-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    JsonBlock,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsExit,
    QitsField,
    QitsTriggers,
    ServiceLinks,
    ServiceMove,
    ServiceResult,
    ServiceResults,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout title="Service" [actions]="actions()">
        <p class="mt-0 mb-3 text-sm">
          <a class="text-accent" [qitsExit]="leaving.list" [exitCurrent]="null" data-back
            >← All services</a
          >
        </p>
        @if (movable(); as its) {
          <app-service-move
            [service]="id()"
            [name]="its.name"
            [application]="its.application"
            [requestedAt]="service()?.requestedAt"
            [(choosing)]="choosing"
            (stepped)="reload()"
          />
        }
        @if (missing() && mover()?.movedAway()) {
          <!-- app-service-move says where it went. -->
        } @else if (missing()) {
          <p class="m-0 text-sm text-fg-soft" role="alert" data-missing>
            This service is gone: it was removed, handed back or moved to another node.
            <a class="text-accent" [qitsExit]="leaving.list" [exitCurrent]="null"
              >See all services</a
            >
          </p>
        } @else if (forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The service could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="reload()"
          />
          <ui-spinner [state]="state()" class="min-h-16" [class.hidden]="state() === 'error'">
            @if (service(); as shown) {
              <article
                class="grid grid-cols-[minmax(0,1fr)] gap-8"
                [qitsEntity]="shown"
                entityKey="id"
                [entitySource]="read"
              >
                <header>
                  <h2
                    class="m-0 text-lg font-semibold wrap-anywhere"
                    [fieldOf]="shown"
                    [qitsField]="marks.name"
                    data-name
                  >
                    {{ name(shown) }}
                  </h2>
                  <p class="mt-1 mb-0 flex flex-wrap items-center gap-2 text-sm text-fg-soft">
                    <ui-chip
                      [label]="stateLabel(shown)"
                      [tone]="tone(shown)"
                      [fieldOf]="shown"
                      [qitsField]="marks.state"
                      data-state
                    />
                    <span [fieldOf]="shown" [qitsField]="marks.since"
                      >since {{ minute(shown.stateSince) }}</span
                    >
                  </p>
                  @if (awaySwarm(); as away) {
                    <p
                      class="mt-2 mb-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                      role="status"
                      [qitsEntity]="away"
                      entityKey="id"
                      [entitySource]="swarms"
                      [fieldOf]="away"
                      [qitsField]="marks.away"
                      data-away
                    >
                      @if (away.actingManager; as manager) {
                        The manager of its swarm, {{ manager.target }}, does not answer.
                      } @else {
                        No manager of its swarm answers.
                      }
                      The service most probably runs on. Below is what was known last.
                    </p>
                  }
                  @if (shown.problem) {
                    <p
                      class="mt-2 mb-0 text-sm wrap-anywhere text-danger"
                      [fieldOf]="shown"
                      qitsField="problem"
                      data-problem
                    >
                      {{ shown.problem }}
                    </p>
                  }
                  @if (shown.name === null) {
                    <p
                      class="mt-2 mb-0 text-sm text-fg-soft"
                      role="status"
                      [fieldOf]="shown"
                      [qitsField]="marks.name"
                      data-taking-over
                    >
                      The control service has not taken it over yet. What is missing here is known
                      after that.
                    </p>
                  }
                  <dl
                    class="mt-3 mb-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm"
                    aria-label="Facts"
                  >
                    <dt class="text-fg-muted">Running</dt>
                    <dd class="m-0" [fieldOf]="shown" [qitsField]="marks.running" data-running>
                      {{ running(shown) }}
                    </dd>
                    <dt class="text-fg-muted">Consumer</dt>
                    <dd class="m-0 wrap-anywhere" [fieldOf]="shown" qitsField="consumer">
                      {{ shown.consumer }}
                    </dd>
                    @if (shown.application && shown.application !== name(shown)) {
                      <dt class="text-fg-muted">Application</dt>
                      <dd class="m-0 wrap-anywhere" [fieldOf]="shown" qitsField="application">
                        {{ shown.application }}
                      </dd>
                    }
                    <dt class="text-fg-muted">Swarm</dt>
                    <dd class="m-0 wrap-anywhere" data-swarm>
                      @if (swarm(); as its) {
                        <span
                          [qitsEntity]="its"
                          entityKey="id"
                          [entitySource]="swarms"
                          [fieldOf]="its"
                          [qitsField]="marks.swarm"
                          >{{ swarmName(its) }}</span
                        >
                      } @else {
                        <span class="font-mono text-xs" [fieldOf]="shown" qitsField="swarm">{{
                          shown.swarm
                        }}</span>
                      }
                    </dd>
                    <dt class="text-fg-muted">Networks</dt>
                    <dd class="m-0" [fieldOf]="shown" [qitsField]="marks.networks" data-networks>
                      @if (networks(shown).length) {
                        <ul class="m-0 list-none p-0">
                          @for (net of networks(shown); track $index) {
                            <li class="wrap-anywhere" data-network>
                              @if (net.name) {
                                <span>{{ net.name }}</span>
                              } @else {
                                <span class="text-fg-muted">unknown network</span>
                              }
                              <span class="text-fg-muted"> · </span>
                              @if (net.address) {
                                <span class="font-mono text-xs leading-5">{{ net.address }}</span>
                              } @else {
                                <span class="text-fg-muted">{{ nothing }}</span>
                              }
                            </li>
                          }
                        </ul>
                      } @else {
                        {{ nothing }}
                      }
                    </dd>
                    <dt class="text-fg-muted">Image</dt>
                    <dd
                      class="m-0 font-mono text-xs leading-5 break-all"
                      [fieldOf]="shown"
                      [qitsField]="marks.value"
                      data-image
                    >
                      {{ shown.image ?? nothing }}
                    </dd>
                    <dt class="text-fg-muted">Memory limit</dt>
                    <dd class="m-0" [fieldOf]="shown" [qitsField]="marks.value" data-memory>
                      {{ memory(shown) }}
                    </dd>
                    <dt class="text-fg-muted">Requested</dt>
                    <dd
                      class="m-0 wrap-anywhere"
                      [fieldOf]="shown"
                      [qitsField]="marks.requested"
                      data-requested
                    >
                      {{ minute(shown.requestedAt) }} by {{ shown.requestedBy }}
                    </dd>
                  </dl>
                  @if (deployed(); as container) {
                    <app-service-links [name]="container" />
                  }
                </header>

                <section aria-labelledby="result-heading">
                  <h2 id="result-heading" class="m-0 mb-1 text-base font-semibold">Last change</h2>
                  @if (shown.result; as result) {
                    <app-service-result [result]="result" [read]="read" data-last-result />
                  } @else {
                    <p
                      class="m-0 text-sm text-fg-muted"
                      [fieldOf]="shown"
                      [qitsField]="marks.noResult"
                    >
                      Nothing is known of a change yet.
                    </p>
                  }
                  <app-service-results
                    class="mt-3"
                    [service]="shown.id"
                    [present]="shown.result?.generation"
                  />
                </section>

                <section aria-labelledby="tasks-heading">
                  <div class="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <h2 id="tasks-heading" class="m-0 text-base font-semibold">Tasks</h2>
                    @if (shown.tasks?.length) {
                      <button
                        type="button"
                        [class]="actionButton"
                        [attr.aria-expanded]="logScope()?.kind === 'all'"
                        aria-label="Logs of all running tasks"
                        data-all-logs
                        (click)="toggleAllLogs()"
                      >
                        Logs
                      </button>
                    }
                  </div>
                  <p class="mt-0 mb-2 text-sm text-fg-soft">
                    Each task is one running copy of the program. Those that ended last are listed
                    too.
                  </p>
                  @if (terminalRefusal(); as text) {
                    <p
                      class="mt-0 mb-2 text-sm text-danger"
                      role="alert"
                      data-task-terminal-refusal
                    >
                      {{ text }}
                    </p>
                  }
                  @if (shown.tasks?.length) {
                    <div class="relative overflow-x-auto">
                      <table class="w-full border-collapse text-left text-sm" aria-label="Tasks">
                        <thead>
                          <tr class="border-b border-line text-xs text-fg-muted">
                            <th scope="col" class="py-1.5 pr-3 font-semibold">Task</th>
                            <th scope="col" class="py-1.5 pr-3 font-semibold">State</th>
                            <th scope="col" class="py-1.5 pr-3 font-semibold">Node</th>
                            <th scope="col" class="py-1.5 pr-3 font-semibold">Health</th>
                            <th scope="col" class="py-1.5 pr-3 font-semibold">Since</th>
                            <th scope="col" class="py-1.5 pr-3 font-semibold">Ended</th>
                            <th scope="col" class="py-1.5 font-semibold">
                              <span class="sr-only">Actions</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (task of shown.tasks; track task.id) {
                            <tr
                              class="border-b border-line-subtle align-top"
                              [qitsEntity]="task"
                              entityKey="id"
                              [attr.data-task]="task.id"
                            >
                              <td
                                class="py-1.5 pr-3 tabular-nums"
                                [fieldOf]="task"
                                qitsField="slot"
                              >
                                {{ task.slot }}
                              </td>
                              <td class="py-1.5 pr-3">
                                <ui-chip
                                  [label]="task.state"
                                  [tone]="taskTone(task)"
                                  [fieldOf]="task"
                                  [qitsField]="marks.taskState"
                                />
                                @if (task.error) {
                                  <span
                                    class="mt-1 block max-w-[24rem] min-w-[10rem] text-xs wrap-anywhere text-danger"
                                    [fieldOf]="task"
                                    qitsField="error"
                                    >{{ task.error }}</span
                                  >
                                }
                              </td>
                              <td class="py-1.5 pr-3">
                                @if (task.node?.target; as target) {
                                  <a
                                    class="text-accent"
                                    [qitsExit]="leaving.node"
                                    [exitParams]="{ node: target }"
                                    [fieldOf]="task"
                                    [qitsField]="marks.node"
                                    >{{ target }}</a
                                  >
                                } @else {
                                  <span [fieldOf]="task" [qitsField]="marks.node">{{
                                    place(task.node)
                                  }}</span>
                                }
                              </td>
                              <td
                                class="py-1.5 pr-3"
                                [fieldOf]="task"
                                [qitsField]="marks.health"
                                data-health
                              >
                                {{ task.health === 'none' ? 'no check' : task.health }}
                              </td>
                              <td
                                class="py-1.5 pr-3 whitespace-nowrap"
                                [fieldOf]="task"
                                [qitsField]="marks.taskSince"
                              >
                                {{ minute(task.since ?? undefined) || nothing }}
                              </td>
                              <td
                                class="py-1.5 pr-3 whitespace-nowrap"
                                [fieldOf]="task"
                                [qitsField]="marks.end"
                                data-ended
                              >
                                {{
                                  task.exitCode === null ? nothing : 'exit code ' + task.exitCode
                                }}
                                @if (task.outOfMemory) {
                                  <span class="block text-xs text-danger">out of memory</span>
                                }
                              </td>
                              <td
                                class="py-1.5 whitespace-nowrap"
                                [fieldOf]="task"
                                [qitsField]="marks.taskTerminal"
                              >
                                <button
                                  type="button"
                                  [class]="actionButton"
                                  [attr.aria-expanded]="isTaskLogsOpen(task)"
                                  [attr.aria-label]="'Logs of task ' + task.slot"
                                  data-task-logs
                                  (click)="toggleTaskLogs(task)"
                                >
                                  Logs
                                </button>
                                @if (canShell(task)) {
                                  <button
                                    type="button"
                                    [class]="actionButton"
                                    [disabled]="terminalBusy() !== null"
                                    [qitsTriggers]="[
                                      openingTerminal.terminal,
                                      openingTerminal.refused,
                                    ]"
                                    [attr.aria-label]="'bash in task ' + task.slot"
                                    (click)="openShell(task, 'bash')"
                                  >
                                    bash
                                  </button>
                                  <button
                                    type="button"
                                    [class]="actionButton"
                                    [disabled]="terminalBusy() !== null"
                                    [qitsTriggers]="[
                                      openingTerminal.terminal,
                                      openingTerminal.refused,
                                    ]"
                                    [attr.aria-label]="'sh in task ' + task.slot"
                                    (click)="openShell(task, 'sh')"
                                  >
                                    sh
                                  </button>
                                }
                              </td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  } @else {
                    <p
                      class="m-0 text-sm text-fg-muted"
                      [fieldOf]="shown"
                      [qitsField]="marks.noTasks"
                      data-no-tasks
                    >
                      It has no task now.
                    </p>
                  }
                  @if (logScope(); as scope) {
                    <section
                      class="mt-4 rounded-md border border-line p-3"
                      aria-labelledby="service-logs-heading"
                      data-service-logs
                    >
                      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <h3
                          id="service-logs-heading"
                          class="m-0 text-sm font-semibold wrap-anywhere"
                          data-logs-heading
                        >
                          {{ logHeading(scope) }}
                        </h3>
                        <div class="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            [class]="actionButton"
                            [disabled]="logsState() === 'loading'"
                            data-logs-refresh
                            (click)="logs.reload()"
                          >
                            Refresh
                          </button>
                          <button
                            type="button"
                            [class]="actionButton"
                            data-logs-close
                            (click)="closeLogs()"
                          >
                            Close
                          </button>
                        </div>
                      </div>
                      @if (logsState() === 'loading') {
                        <p class="mt-0 mb-2 text-xs text-fg-soft" role="status" data-logs-loading>
                          Asking the swarm manager for the end of the log — this may take up to 20
                          s.
                        </p>
                      }
                      <ui-load-failure
                        [message]="logsError()"
                        [class.hidden]="logsState() !== 'error'"
                        data-logs-error
                        (retry)="logs.reload()"
                      />
                      <ui-spinner
                        [state]="logsState()"
                        class="min-h-12"
                        [class.hidden]="logsState() === 'error'"
                      >
                        @if (logsAnswer(); as answer) {
                          <div [qitsEntity]="answer" entityKey="problem" [entitySource]="logs">
                            @if (answer.problem) {
                              <p
                                class="mt-0 mb-2 text-sm wrap-anywhere text-danger"
                                role="status"
                                [fieldOf]="answer"
                                qitsField="problem"
                                data-logs-problem
                              >
                                {{ answer.problem }}
                              </p>
                            }
                            @if (taskLogProblems().length) {
                              <ul
                                class="mt-0 mb-2 list-none space-y-1 p-0 text-sm"
                                aria-label="Task log problems"
                                data-logs-task-problems
                              >
                                @for (task of taskLogProblems(); track task.id) {
                                  <li
                                    class="wrap-anywhere text-danger"
                                    [qitsEntity]="task"
                                    entityKey="id"
                                    [entitySource]="logs"
                                    [fieldOf]="task"
                                    [qitsField]="marks.logTaskProblem"
                                    [attr.data-logs-task-problem]="task.id"
                                  >
                                    {{ taskLogProblemText(task) }}
                                  </li>
                                }
                              </ul>
                            }
                            @if (answer.lines.length) {
                              <div
                                class="max-h-[32rem] overflow-auto rounded bg-surface-muted p-2 font-mono text-xs text-fg"
                                tabindex="0"
                                role="region"
                                aria-label="Service logs"
                                data-logs-lines
                              >
                                @for (line of answer.lines; track $index) {
                                  <div
                                    class="leading-5 wrap-anywhere whitespace-pre-wrap"
                                    [qitsEntity]="line"
                                    entityKey="task"
                                    [entitySource]="logs"
                                    [class.text-danger]="line.stream === 'stderr'"
                                    [attr.data-log-stream]="line.stream"
                                  >
                                    <span
                                      class="mr-2 text-fg-muted select-none"
                                      [fieldOf]="line"
                                      [qitsField]="marks.logAt"
                                      >{{ logTime(line.at) }}</span
                                    >
                                    @if (scope.kind === 'all') {
                                      <span
                                        class="mr-2 text-fg-soft select-none"
                                        [fieldOf]="line"
                                        [qitsField]="marks.logTask"
                                        >{{ logTaskLabel(line) }}</span
                                      >
                                    }
                                    @if (line.stream === 'stderr') {
                                      <span
                                        class="mr-2 font-semibold text-danger select-none"
                                        [fieldOf]="line"
                                        qitsField="stream"
                                        >stderr</span
                                      >
                                    }
                                    <span [fieldOf]="line" [qitsField]="marks.logText">{{
                                      cleanLogText(line.text)
                                    }}</span>
                                  </div>
                                }
                              </div>
                            } @else if (!answer.problem && !taskLogProblems().length) {
                              <p class="m-0 text-sm text-fg-muted" data-logs-empty>
                                No log lines were written yet.
                              </p>
                            }
                          </div>
                        }
                      </ui-spinner>
                    </section>
                  }
                </section>

                <section aria-labelledby="settings-heading">
                  <h2 id="settings-heading" class="m-0 mb-1 text-base font-semibold">Settings</h2>
                  @if (undefinedYet(shown)) {
                    <p
                      class="mt-0 mb-2 text-sm text-fg-soft"
                      role="status"
                      [fieldOf]="shown"
                      [qitsField]="marks.hidden"
                      data-all-hidden
                    >
                      It was taken over and has had no deployment since. So its settings are not
                      known yet, and Docker’s document has *** for every value of its environment,
                      as nobody can tell yet which ones are secret.
                    </p>
                  }
                  <details data-environment>
                    <summary class="cursor-pointer text-sm text-accent">
                      Environment and secrets
                    </summary>
                    <div class="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3 text-sm">
                      @if (environment().length) {
                        <dl
                          class="m-0 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]"
                          aria-label="Environment"
                        >
                          @for (entry of environment(); track entry.name) {
                            <dt
                              class="font-mono text-xs leading-5 break-all text-fg-muted"
                              [fieldOf]="shown"
                              [qitsField]="marks.environment"
                            >
                              {{ entry.name }}
                            </dt>
                            <dd class="m-0" [fieldOf]="shown" [qitsField]="marks.environment">
                              <pre
                                class="m-0 max-h-32 overflow-auto font-mono text-xs leading-5 wrap-anywhere whitespace-pre-wrap"
                                >{{ entry.value }}</pre>
                            </dd>
                          }
                        </dl>
                      } @else {
                        <p
                          class="m-0 text-fg-muted"
                          [fieldOf]="shown"
                          [qitsField]="marks.environment"
                          data-no-environment
                        >
                          {{
                            shown.image === null
                              ? 'Its environment is not known yet.'
                              : 'It has no environment of its own.'
                          }}
                        </p>
                      }
                      @if (shown.secretNames.length) {
                        <p
                          class="m-0 wrap-anywhere"
                          [fieldOf]="shown"
                          [qitsField]="marks.secrets"
                          data-secrets
                        >
                          Secrets, whose values nobody can read here:
                          <span class="font-mono text-xs">{{ shown.secretNames.join(', ') }}</span>
                        </p>
                      }
                    </div>
                  </details>
                  @if (inspect(); as json) {
                    <details class="mt-2" data-inspect>
                      <summary class="cursor-pointer text-sm text-accent">
                        Docker’s document (docker service inspect)
                      </summary>
                      <p class="mt-2 mb-1 text-sm text-fg-soft">
                        As the manager reported it. A secret value is shown as ***.
                      </p>
                      <ui-json-block
                        heading="docker service inspect"
                        [json]="json"
                        [fieldOf]="shown"
                        [qitsField]="marks.inspect"
                      />
                    </details>
                  } @else {
                    <p
                      class="mt-2 mb-0 text-sm text-fg-muted"
                      [fieldOf]="shown"
                      [qitsField]="marks.inspect"
                      data-no-inspect
                    >
                      Docker has no document of it now.
                    </p>
                  }
                </section>
              </article>
            }
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class NodeServicePage {
  private readonly route = inject(ActivatedRoute);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followNodes();
  private readonly refresh = { refreshOn: nodesRefresh(this.live, SERVICE_EVENTS, 1_000) };

  protected readonly leaving = outcomes('leave-node-service', {
    list: exit('nodes/-/services'),
    node: exit('nodes/:node'),
  });
  protected readonly openingTerminal = outcomes('open-node-terminal', {
    terminal: exit('nodes/-/terminals/:terminal'),
    refused: stay(),
  });
  private readonly opening = qitsMutation(OPEN_NODE_TERMINAL);
  protected readonly terminalBusy = signal<string | null>(null);
  protected readonly terminalRefusal = signal<string | null>(null);
  protected readonly actionButton =
    'mr-1 cursor-pointer rounded-md border border-line bg-surface px-2 py-0.5 text-xs font-semibold text-fg-soft hover:bg-surface-muted disabled:cursor-default disabled:opacity-60 aria-expanded:bg-accent-soft aria-expanded:text-fg';

  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly id = computed(() => this.params().get('service') ?? '');

  /** Closed when the page shows another service: the link to a moved one's other copy stays on this page. */
  protected readonly logScope = linkedSignal<string, LogScope | null>({
    source: this.id,
    computation: () => null,
  });

  protected readonly read = qitsResource(
    readSettled(SERVICE_READ, this.live),
    () => {
      const service = this.id();
      return this.browser && service ? { path: { service } } : undefined;
    },
    this.refresh,
  );
  /** Who manages its swarm, and whether that is away. Without it the page names the swarm by its id. */
  protected readonly swarms = qitsResource(
    readSettled(SWARM_STATES, this.live),
    () => (this.browser ? {} : undefined),
    this.refresh,
  );
  /** Running service logs, read only on demand when the log panel is open (nodes-76). */
  protected readonly logs = qitsResource(SERVICE_LOGS, () => {
    const service = this.id();
    const scope = this.logScope();
    if (!this.browser || !service || !scope) return undefined;
    return scope.kind === 'task'
      ? { path: { service }, query: { task: scope.task.id } }
      : { path: { service } };
  });

  protected readonly logsAnswer = computed((): ServiceLogsAnswer | undefined =>
    this.logs.hasValue() ? this.logs.value() : undefined,
  );
  protected readonly logsState = computed(() => loadState(this.logs));
  protected readonly logsError = computed(() =>
    this.logs.status() === 'error'
      ? nodesRefusal(this.logs.error(), READ_FORBIDDEN)
      : 'The service logs could not be read.',
  );
  protected readonly taskLogProblems = computed(() =>
    (this.logsAnswer()?.tasks ?? []).filter((task) => !!task.problem),
  );

  protected readonly service = computed((): ServiceDetails | undefined =>
    this.read.hasValue() ? this.read.value() : undefined,
  );
  protected readonly state = computed(() => loadState(this.read));
  protected readonly missing = computed(() => isMissing(this.read));
  protected readonly forbidden = computed(() => readForbidden(this.read));

  protected readonly swarm = computed((): SwarmState | undefined => {
    const id = this.service()?.swarm;
    return this.swarms.hasValue() ? this.swarms.value()?.find((each) => each.id === id) : undefined;
  });
  protected readonly awaySwarm = computed(() => (this.swarm()?.away ? this.swarm() : undefined));

  /** Its name in Docker, when qits-deployments requested it: what leads to its application. */
  protected readonly deployed = computed(() => {
    const service = this.service();
    return service?.consumer === DEPLOYMENTS ? service.name : null;
  });
  protected readonly environment = computed(() =>
    Object.entries(this.service()?.environment ?? {})
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  protected readonly inspect = computed(() => {
    const inspect: unknown = this.service()?.inspect;
    return inspect === null || inspect === undefined ? '' : JSON.stringify(inspect, null, 2);
  });

  private readonly earlier = viewChild(ServiceResults);
  private readonly links = viewChild(ServiceLinks);
  protected readonly mover = viewChild(ServiceMove);

  /**
   * What can move: the service's name and its application, once `app-service-links` found it. It is kept
   * when the service is gone, as the old copy is after a move.
   */
  protected readonly movable = linkedSignal<
    { id: string; name: string | null; application: DeployedApplication | undefined },
    { id: string; name: string; application: DeployedApplication } | undefined
  >({
    source: () => ({
      id: this.id(),
      name: this.deployed(),
      application: this.links()?.application(),
    }),
    computation: ({ id, name, application }, before) =>
      name && application
        ? { id, name, application }
        : before?.value?.id === id
          ? before.value
          : undefined,
  });
  private readonly mayMove = viewerHasRole(MOVE_ROLES);
  protected readonly choosing = linkedSignal<string, boolean>({
    source: this.id,
    computation: () => false,
  });

  protected readonly marks = marks;
  protected readonly nothing = NOTHING;
  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly name = serviceName;
  protected readonly stateLabel = serviceStateLabel;
  protected readonly tone = serviceTone;
  protected readonly memory = memoryLimitLabel;
  protected readonly networks = serviceNetworks;
  protected readonly running = runningLabel;
  protected readonly swarmName = swarmTitle;
  protected readonly taskTone = taskTone;
  protected readonly place = taskNodeLabel;
  protected readonly undefinedYet = isWithoutDefinition;
  protected readonly minute = utcMinute;

  protected readonly actions = computed((): readonly Action[] => {
    const refresh: Action = {
      label: 'Refresh',
      variant: 'muted',
      callback: () => this.reload(),
    };
    const mover = this.mover();
    if (!this.mayMove() || !this.service() || !mover || mover.moving() || mover.movedAway()) {
      return [refresh];
    }
    const move: Action = {
      label: 'Move to another node',
      variant: 'muted',
      disabled: this.choosing(),
      callback: () => this.choosing.set(true),
    };
    return [move, refresh];
  });

  constructor() {
    followChanged(this.live, this.read);
    followChanged(this.live, this.swarms);
    pollServices([this.read, this.swarms], () => {
      const service = this.service();
      return !!service && isPending(service);
    });
  }

  protected canShell(task: ServiceTaskEntry): boolean {
    return task.state === 'running' && !!task.node?.target && !!task.container;
  }

  protected isTaskLogsOpen(task: ServiceTaskEntry): boolean {
    const scope = this.logScope();
    return scope?.kind === 'task' && scope.task.id === task.id;
  }

  protected toggleAllLogs(): void {
    this.logScope.set(this.logScope()?.kind === 'all' ? null : { kind: 'all' });
  }

  protected toggleTaskLogs(task: ServiceTaskEntry): void {
    this.logScope.set(this.isTaskLogsOpen(task) ? null : { kind: 'task', task });
  }

  protected closeLogs(): void {
    this.logScope.set(null);
  }

  protected logHeading(scope: LogScope): string {
    if (scope.kind === 'all') return 'Logs — all running tasks';
    const node = this.place(scope.task.node);
    return node && node !== NOTHING
      ? `Logs — Task slot ${scope.task.slot} on ${node}`
      : `Logs — Task slot ${scope.task.slot}`;
  }

  protected logTime(at: string): string {
    const parsed = new Date(at);
    return Number.isNaN(parsed.getTime())
      ? at
      : parsed.toISOString().slice(0, 19).replace('T', ' ');
  }

  protected logTaskLabel(line: ServiceLogLineEntry): string {
    return line.node ? `#${line.slot} ${line.node}` : `#${line.slot}`;
  }

  protected taskLogProblemText(task: ServiceLogsAnswer['tasks'][number]): string {
    const node = this.place(task.node);
    const where = node && node !== NOTHING ? ` (${node})` : '';
    return `Task ${task.slot}${where}: ${task.problem}`;
  }

  protected cleanLogText(text: string): string {
    return text.replace(/\r\n?/g, '\n').replace(CONTROL, '');
  }

  protected async openShell(task: ServiceTaskEntry, shell: 'bash' | 'sh'): Promise<void> {
    const node = task.node?.target;
    const container = task.container;
    if (!node || !container || this.terminalBusy() !== null) return;
    this.terminalRefusal.set(null);
    this.terminalBusy.set(task.id);
    try {
      const opened = await this.opening.run({
        path: { node },
        body: { kind: 'EXEC', container, shell },
      });
      if (opened?.id) {
        void this.openingTerminal.terminal.go(
          { terminal: opened.id },
          { queryParams: { service: this.id() } },
        );
      }
    } catch (error) {
      this.openingTerminal.refused.reach();
      this.terminalRefusal.set(nodesRefusal(error, TERMINAL_FORBIDDEN));
    } finally {
      this.terminalBusy.set(null);
    }
  }

  protected reload(): void {
    this.read.reload();
    this.swarms.reload();
    this.earlier()?.reload();
  }
}
