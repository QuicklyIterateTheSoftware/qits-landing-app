import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import {
  exit,
  itemMark,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
  sourceMark,
} from '@qits/angular';
import {
  affectsAnyReleaseRequests,
  RELEASE_REQUEST_EVENTS,
} from '$core/projects/release-request-events';
import { requestStateLabel, requestTone } from '$core/projects/release-request-states';
import { loadState } from '$core/resources/load-state';
import { relativeSince } from '$core/workspaces/agent-labels';
import {
  AGENT_WORK_EVENTS,
  orderedWork,
  OVERVIEW_CHUNK,
  participantOf,
  requestNote,
} from '$core/workspaces/agent-overview';
import type { AgentReleaseRequest } from '$core/workspaces/agent-overview.consumes';
import { AGENT_RELEASE_REQUESTS, AGENT_WORK } from '$core/workspaces/agent-overview.operations';
import { ACTIVE_AGENTS, AGENT_DETAIL } from '$core/workspaces/agents.operations';
import { OPEN_AGENT } from '$core/workspaces/open-agent';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { AgentWaitLine } from '$patterns/agents/agent-wait/agent-wait';
import { ContainerUse } from '$patterns/observability/container-use/container-use';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';
import { Tag } from '$ui/components/tag/tag';

/**
 * An agent's Overview tab, at its bare address (qits-5254): what the `qits` CLI shows above an
 * agent's terminal. The work assigned to the agent in every project (open items first, each linked
 * in its own project, qits-5428), the release requests it takes
 * part in, in every project too (qits-5418; as qits-release orders them: open first, then the newest; read a chunk at a time, one more
 * than shows, which says whether there are more) and its open waits, each with
 * since when and until when. A long list shows in chunks (`OVERVIEW_CHUNK`).
 *
 * What the container of its workspace uses (`app-container-use`, nodes-146) shows here too; with how
 * many ACTIVE agents it shares that container.
 *
 * The agent is the layout's (`OPEN_AGENT`), the waits the ACTIVE agents'
 * (`ActiveAgents`, the shell's one read; an agent that is not ACTIVE holds none). In the
 * browser only.
 *
 * Staleness (qits-1270): `AGENT_WORK_EVENTS` of any project → the work;
 * `RELEASE_REQUEST_EVENTS` of any project (`affectsAnyReleaseRequests`) → the requests; both the resources'
 * own `refreshOn`, debounced. The waits follow `ActiveAgents`. Not announced: an item renamed.
 */
@Component({
  selector: 'app-agent-overview-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AgentWaitLine,
    Chip,
    ContainerUse,
    EmptyText,
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
    Tag,
  ],
  host: { class: 'flex flex-col gap-8' },
  template: `
    <section aria-labelledby="agent-work">
      <h2 id="agent-work" class="m-0 mb-2 text-base font-semibold text-fg">Work</h2>
      <ui-load-failure
        message="The work of this agent could not be read."
        [class.hidden]="workState() !== 'error'"
        (retry)="work.reload()"
      />
      <ui-spinner
        [state]="workState()"
        class="min-h-8"
        [class.hidden]="workState() === 'error'"
        [qitsEntityList]="work"
      >
        <ul class="m-0 list-none p-0" aria-label="Work of this agent">
          @for (item of shownWork(); track item.qualifiedId) {
            <li
              class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 text-sm"
              [qitsEntity]="item"
              entityKey="qualifiedId"
            >
              <a
                class="min-w-56 flex-1 text-fg no-underline wrap-anywhere hover:underline"
                [qitsExit]="openingItem.open"
                [exitParams]="{ id: item.qualifiedId ?? '' }"
              >
                <span
                  class="mr-1 font-mono text-xs text-fg-muted"
                  [fieldOf]="item"
                  qitsField="qualifiedId"
                  >{{ item.qualifiedId }}</span
                >&ngsp;<span [fieldOf]="item" qitsField="title">{{ item.title }}</span>
              </a>
              @if (item.blocked) {
                <ui-chip
                  label="blocked"
                  tone="waiting"
                  [fieldOf]="item"
                  [qitsField]="{ derived: ['blocked'] }"
                />
              }
              <ui-tag
                [label]="words(item.status)"
                [fieldOf]="item"
                [qitsField]="{ derived: ['status'] }"
              />
            </li>
          }
        </ul>
        <button
          type="button"
          class="mt-3 rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg hover:bg-surface-muted"
          [class.hidden]="items().length <= shownWork().length"
          (click)="moreWork()"
        >
          Show more work
        </button>
        <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="items().length">
          No work is assigned to this agent.
        </p>
      </ui-spinner>
    </section>

    <app-container-use kind="workspace" [owned]="container()" [agents]="sharing()" />

    <section aria-labelledby="agent-requests">
      <h2 id="agent-requests" class="m-0 mb-2 text-base font-semibold text-fg">Release requests</h2>
      <ui-load-failure
        message="The release requests of this agent could not be read."
        [class.hidden]="requestsState() !== 'error'"
        (retry)="requests.reload()"
      />
      <ui-spinner
        [state]="requestsState()"
        class="min-h-8"
        [class.hidden]="requestsState() === 'error'"
        [qitsEntityList]="requests"
      >
        <ul class="m-0 list-none p-0" aria-label="Release requests of this agent">
          @for (request of shownRequests(); track request.qualifiedId) {
            <li
              class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 text-sm text-fg-soft"
              [qitsEntity]="request"
              entityKey="qualifiedId"
            >
              @if (request.projectSlug; as slug) {
                <a
                  class="font-mono text-xs text-fg no-underline hover:underline"
                  [qitsExit]="openingRequest.open"
                  [exitParams]="{ requestId: request.qualifiedId ?? '' }"
                  [fieldOf]="request"
                  qitsField="qualifiedId"
                  >{{ request.qualifiedId }}</a
                >
              } @else {
                <span
                  class="font-mono text-xs text-fg"
                  [fieldOf]="request"
                  qitsField="qualifiedId"
                  >{{ request.qualifiedId }}</span
                >
              }
              <span class="text-fg" [fieldOf]="request" qitsField="repoName">{{
                request.repoName
              }}</span>
              <span
                class="min-w-40 flex-1 wrap-anywhere"
                [fieldOf]="request"
                [qitsField]="{ derived: ['state', 'detail', 'version'] }"
                >{{ note(request) }}</span
              >
              @if (request.updatedAt; as at) {
                <span
                  class="text-xs"
                  [fieldOf]="request"
                  [qitsField]="{ derived: ['updatedAt'] }"
                  >{{ since(at) }}</span
                >
              }
              <ui-chip
                [label]="stateLabel(request.state)"
                [tone]="stateTone(request.state)"
                [fieldOf]="request"
                [qitsField]="{ derived: ['state'] }"
              />
            </li>
          }
        </ul>
        <button
          type="button"
          class="mt-3 rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg hover:bg-surface-muted"
          [class.hidden]="taken().length <= shownRequests().length"
          (click)="moreRequests()"
        >
          Show more release requests
        </button>
        <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="taken().length">
          This agent takes part in no release request.
        </p>
      </ui-spinner>
    </section>

    <section
      aria-labelledby="agent-branches"
      [attr.data-qits-source]="agentSource"
      [attr.data-qits-item]="agentItem()"
    >
      <h2 id="agent-branches" class="m-0 mb-2 text-base font-semibold text-fg">Branches</h2>
      @if (branches().length) {
        <ul class="m-0 list-none p-0" aria-label="Pushed branches of this agent">
          @for (
            branch of branches();
            track branch.branch + ':' + (branch.repositoryName ?? $index)
          ) {
            <li
              class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 text-sm text-fg-soft"
              data-qits-derived="branches"
            >
              <span class="text-fg">{{
                branch.repositoryName ||
                  (branch.repositoryGone ? 'repository deleted' : 'unknown repository')
              }}</span>
              <code class="font-mono text-xs text-fg">{{ branch.branch }}</code>
              @if (branch.sha; as sha) {
                <code class="font-mono text-xs text-fg-muted">{{ sha.slice(0, 7) }}</code>
              }
              @if (branch.pushedAt; as pushedAt) {
                <span class="text-xs">{{ since(pushedAt) }}</span>
              }
            </li>
          }
        </ul>
      } @else {
        <p [uiEmptyText]="branchesState()" class="m-0 text-sm text-fg-muted">
          No pushed branches recorded for this agent.
        </p>
      }
    </section>

    @if (isActive()) {
      <section aria-labelledby="agent-waits">
        <h2 id="agent-waits" class="m-0 mb-2 text-base font-semibold text-fg">Waits</h2>
        <ui-load-failure
          message="The waits of this agent could not be read."
          [class.hidden]="waitsState() !== 'error'"
          (retry)="active.resource.reload()"
        />
        <ui-spinner
          [state]="waitsState()"
          class="min-h-8"
          [class.hidden]="waitsState() === 'error'"
          [attr.data-qits-source]="waitsSource"
        >
          <ul class="m-0 flex list-none flex-col gap-1 p-0" aria-label="Waits of this agent">
            @for (wait of waits(); track wait.id ?? $index) {
              <li><app-agent-wait [wait]="wait" [times]="true" /></li>
            }
          </ul>
          <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="waits().length">
            This agent has no open wait.
          </p>
        </ui-spinner>
      </section>
    }
  `,
})
export class AgentOverviewPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly open = inject(OPEN_AGENT);
  protected readonly active = inject(ActiveAgents);

  protected readonly openingItem = outcomes('open-agent-assigned-item', {
    open: exit('work/detail/:id'),
  });

  protected readonly openingRequest = outcomes('open-agent-release-request', {
    open: exit('releases/requests/:requestId'),
  });

  private readonly assigneeId = computed(() => this.open.agent()?.agentId ?? undefined);

  private readonly participant = computed(() => {
    const agent = this.open.agent();
    return agent && participantOf(agent);
  });

  /** How many requests show. */
  private readonly requestsLimit = signal(OVERVIEW_CHUNK);

  protected readonly work = qitsResource(
    AGENT_WORK,
    () => {
      const assigneeId = this.assigneeId();
      return this.browser && assigneeId ? { query: { assigneeId } } : undefined;
    },
    { refreshOn: { names: AGENT_WORK_EVENTS } },
  );

  protected readonly requests = qitsResource(
    AGENT_RELEASE_REQUESTS,
    () => {
      const agent = this.participant();
      return this.browser && agent
        ? { query: { state: 'all' as const, agent, limit: this.requestsLimit() + 1 } }
        : undefined;
    },
    {
      refreshOn: {
        names: RELEASE_REQUEST_EVENTS,
        when: (event) => affectsAnyReleaseRequests(event, this.taken()),
      },
    },
  );

  protected readonly items = computed(() =>
    orderedWork(this.work.hasValue() ? (this.work.value()?.entities ?? []) : []),
  );
  /** What was answered last: a longer list keeps the shown rows until it is read. */
  protected readonly taken: Signal<readonly AgentReleaseRequest[]> = linkedSignal<
    { readonly agent: string | undefined; readonly read: readonly AgentReleaseRequest[] | null },
    readonly AgentReleaseRequest[]
  >({
    source: () => ({
      agent: this.participant(),
      read: this.requests.hasValue() ? (this.requests.value()?.requests ?? []) : null,
    }),
    computation: ({ agent, read }, previous) =>
      read ?? (previous && previous.source.agent === agent ? previous.value : []),
  });
  protected readonly waits = computed(
    () => this.active.agents().find((a) => a.agentId === this.assigneeId())?.waits ?? [],
  );

  /**
   * The container the agent works in: that of its workspace (nodes-146). An agent that has ended has
   * none: others may work in that workspace now.
   */
  protected readonly container = computed(() => {
    const agent = this.open.agent();
    const workspace = agent?.state === 'ACTIVE' ? agent.workspaceRowId : undefined;
    return workspace ? `ws-${workspace}` : undefined;
  });
  /** How many agents work in it. */
  protected readonly sharing = computed(() => {
    const workspace = this.open.agent()?.workspaceRowId;
    return this.active.agents().filter((agent) => agent.workspaceRowId === workspace).length;
  });

  protected readonly workState = computed(() => loadState(this.work));
  protected readonly requestsState = computed(() => loadState(this.requests));
  protected readonly waitsState = computed(() => loadState(this.active.resource));
  protected readonly waitsSource = sourceMark(ACTIVE_AGENTS);
  protected readonly agentSource = sourceMark(AGENT_DETAIL);
  protected readonly agentItem = computed(() => itemMark('agentId', this.open.agent()?.agentId));
  protected readonly branches = computed(() => this.open.agent()?.branches ?? []);
  protected readonly branchesState = computed(() => (this.open.agent() ? 'loaded' : 'loading'));
  protected readonly isActive = computed(() => this.open.agent()?.state === 'ACTIVE');

  private readonly workLimit = signal(OVERVIEW_CHUNK);
  protected readonly shownWork = computed(() => this.items().slice(0, this.workLimit()));
  protected readonly shownRequests = computed(() => this.taken().slice(0, this.requestsLimit()));

  protected moreWork(): void {
    this.workLimit.update((limit) => limit + OVERVIEW_CHUNK);
  }

  protected moreRequests(): void {
    this.requestsLimit.update((limit) => limit + OVERVIEW_CHUNK);
  }

  protected readonly note = requestNote;
  protected readonly stateLabel = requestStateLabel;
  protected readonly stateTone = requestTone;
  protected readonly since = (at: string) => relativeSince(at);
  protected readonly words = requestStateLabel;
}
