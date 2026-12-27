import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  forwardRef,
  inject,
  PLATFORM_ID,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsResource,
  sourceMark,
  type ExitOutcome,
} from '@qits/angular';
import { filter, map } from 'rxjs';
import { SelectedProject } from '$core/projects/selected-project';
import { isMissing } from '$core/resources/resource-family';
import { valueMarks } from '$core/marks/value-marks';
import { loadState } from '$core/resources/load-state';
import { SelectedWork } from '$core/work/selected-work';
import { unmetNeeds } from '$core/work/work-needs';
import { isAdhoc } from '$core/workspaces/adhoc';
import { AdhocLeaders } from '$core/workspaces/adhoc-leaders';
import {
  activityLabel,
  agentWaitLabel,
  awaitedLabel,
  runStateLabel,
} from '$core/workspaces/agent-labels';
import { AGENT_TABS } from '$core/workspaces/agent-tabs';
import type { AgentDetail } from '$core/workspaces/agents.consumes';
import {
  AGENT_DETAIL,
  AGENT_START,
  LIST_PROJECT_ACTIVE_AGENTS,
} from '$core/workspaces/agents.operations';
import { OPEN_AGENT, type OpenAgentRead } from '$core/workspaces/open-agent';
import { ProjectActiveAgents } from '$core/workspaces/project-active-agents';
import {
  concerns,
  WORKSPACE_EVENTS,
  WORKSPACE_REFRESH_DEBOUNCE_MS,
} from '$core/workspaces/workspace-events';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { AgentStatus } from '$patterns/agents/agent-status/agent-status';
import { AdhocLead } from '$patterns/workspaces/adhoc-lead/adhoc-lead';
import { AgentNeeds } from '$patterns/workspaces/agent-needs/agent-needs';
import { AgentDiscard } from '$patterns/workspaces/agent-discard/agent-discard';
import { AgentRunActions } from '$patterns/workspaces/agent-run-actions/agent-run-actions';
import { StartingLog } from '$patterns/workspaces/starting-log/starting-log';
import { AdminMark } from '$ui/components/admin-mark/admin-mark';
import { AgentConfigurationWarning } from '$ui/components/agent-configuration-warning/agent-configuration-warning';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { projectOfItem } from '$core/work/work-ids';

/**
 * One agent, at `/projects/<slug>/agents/<agent id>` (epic qits-1681, before it epic qits-1230's
 * `work/detail/<qualified id>/agent`, which now leads here): where the Agents page, the agents menu
 * and a slot's page lead. The header: the agent's item, linked to the item's page, and its title;
 * how it runs (its lifecycle and run state, what it is doing); what it waits on (qits-1229; "waiting
 * on you" only when a person is awaited) with a line per open wait and, when it needs a person, why
 * and what to do (`app-agent-status`); its branch; its verbs (`app-agent-run-actions`, epic
 * qits-1667: Interrupt while it runs, Stop unless it is stopped, Restart while it runs
 * or is stopped, the last two confirmed; by the agent, never by its slot); Discard
 * (`app-agent-discard`: confirmed, and with force after the service refused); and a **Workspace** field — `ws-<slot id>`, a link to the slot's
 * page, where its container's status and verbs are (epic qits-1667: the agent page asks nothing of
 * the slot), with a warning when it runs without the agent configuration (qits-5154,
 * `ui-agent-configuration-warning`) — and the log of the start bringing the slot's container up
 * while one runs (`getAgentActiveProcess`, by the agent). After a verb or a discard the agent is read again.
 *
 * An ad-hoc agent (qits-4758) goes by its name and is marked with who leads it and on which machine
 * (`app-adhoc-lead`). Only the `qits` CLI starts, stops and removes one, so its verbs and Discard
 * are not offered; for anyone but its leader neither the tabs nor the start's log are, and a line
 * says why (qits-workspaces refuses them).
 *
 * A layout: its tabs are its child routes, in a row of links below the header, shown once the agent
 * is known: the Overview at the bare address (`AgentOverviewPage`, qits-5254: the agent's work, release
 * requests and waits, which the header then leaves out; anybody may read it) and `AGENT_TABS`
 * (`chat`, `files` and `terminal`). Its links are declared exits (epic qits-2000): the item (`open-agent-item`), the
 * slot (`open-agent-workspace`) and one per tab (`switch-agent-tab`, marked current while its tab
 * is open: `[qitsExit]` sets `aria-current`).
 *
 * The agent comes from the layout's own `qitsResource` over `AGENT_DETAIL` (qits-2146; `getAgent`
 * by the URL's `:agentId`, in any state), and the start from one over `AGENT_START`
 * (`getAgentActiveProcess`), read again each time the agent is (its params follow the agent's
 * read), while the agent has a slot. The layout provides itself as `OPEN_AGENT`, so its tabs follow
 * the same read. Its open waits and attention come from the project's ACTIVE agents, which
 * `getAgent` does not carry: the shell's `ProjectActiveAgents`, the same request as the agents
 * menu's. Its item's needs (qits-2494: an unmet one is what an agent with no declared wait waits
 * on, `app-agent-needs`, and not "waiting on you") come from `SelectedWork`, the project's work.
 * In the browser only.
 *
 * What it shows carries the data marks (qits-2141): the header and the Workspace section are the
 * agent (`qitsEntity`, by `agentId`, from `AGENT_DETAIL`), each value its field or the fields its
 * words are derived from; the status line (`app-agent-status`, which marks the agent and its waits)
 * names `LIST_PROJECT_ACTIVE_AGENTS` as its source.
 *
 * Staleness (qits-1270): `WORKSPACE_EVENTS` naming the agent (`agentId`) or its slot
 * (`workspaceId`) → the agent, and with it its start (the resource's `refreshOn`, quietly, at most
 * once a second). `AGENT_STATUS_EVENTS` about the project → its waits and attention
 * (`ProjectActiveAgents`' `refreshOn`). `EntityTransitioned` about the project → its work, and
 * with it the needs (`SelectedWork.followTransitions`). Not announced: a queued agent's creation, the slot's
 * container stopping.
 */
@Component({
  selector: 'app-agent-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AdhocLead,
    AdminMark,
    AgentConfigurationWarning,
    AgentDiscard,
    AgentNeeds,
    AgentRunActions,
    AgentStatus,
    Chip,
    PageLayoutComponent,
    QitsEntity,
    QitsExit,
    QitsField,
    RouterOutlet,
    Spinner,
    StartingLog,
  ],
  providers: [{ provide: OPEN_AGENT, useExisting: forwardRef(() => AgentLayout) }],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout [title]="title()" [titleMarks]="titleMarks()">
        <ui-spinner [state]="spinnerState()" class="min-h-48">
          <p class="m-0 text-sm text-fg-soft" [class.hidden]="state() !== 'missing'">
            No agent {{ agentId() }}.
          </p>
          @if (agent(); as agent) {
            <div
              class="flex flex-col gap-6"
              [qitsEntity]="agent"
              entityKey="agentId"
              [entitySource]="read"
            >
              <section class="flex flex-col gap-2 text-sm" aria-label="Agent">
                @if (agent.entityId || agent.entityTitle) {
                  <p class="m-0 flex flex-wrap items-baseline gap-x-2 text-base">
                    @if (slug() && agent.entityId; as id) {
                      <a
                        class="font-semibold text-accent no-underline hover:underline"
                        [qitsExit]="item.open"
                        [exitParams]="{ slug: itemSlug(id), id }"
                        [fieldOf]="agent"
                        qitsField="entityId"
                        >{{ agent.entityId }}</a
                      >
                    }
                    @if (agent.entityTitle; as title) {
                      <span class="text-fg" [fieldOf]="agent" qitsField="entityTitle">{{
                        title
                      }}</span>
                    }
                  </p>
                }
                <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-fg-soft">
                  <ui-chip
                    [label]="(agent.state ?? 'unknown').toLowerCase()"
                    [tone]="stateTone()"
                    [fieldOf]="agent"
                    [qitsField]="{ derived: ['state'] }"
                  />
                  <span [fieldOf]="agent" [qitsField]="{ derived: ['runState', 'phase'] }">{{
                    runState()
                  }}</span>
                  @if (doing(); as doing) {
                    <span aria-hidden="true">·</span>
                    <span
                      [class.font-semibold]="doing === 'waiting on you'"
                      [class.text-danger]="doing === 'waiting on you'"
                      [fieldOf]="agent"
                      [qitsField]="{ derived: ['activity', 'waitingOn', 'entityStatus'] }"
                      >{{ doing }}</span
                    >
                  }
                  @if (agent.entityStatus; as status) {
                    <span aria-hidden="true">·</span>
                    <span [fieldOf]="agent" [qitsField]="{ derived: ['entityStatus'] }"
                      >item {{ status.toLowerCase() }}</span
                    >
                  }
                  @if (agent.entityBlocked) {
                    <ui-chip
                      label="blocked"
                      tone="waiting"
                      [fieldOf]="agent"
                      [qitsField]="{ derived: ['entityBlocked'] }"
                    />
                  }
                  @if (agent.harness; as harness) {
                    <span aria-hidden="true">·</span>
                    <span [fieldOf]="agent" [qitsField]="{ derived: ['harness'] }">{{
                      harness.toLowerCase()
                    }}</span>
                  }
                  @if (agent.admin) {
                    <ui-admin-mark [fieldOf]="agent" [qitsField]="{ derived: ['admin'] }" />
                  }
                  <app-adhoc-lead
                    [led]="agent"
                    [fieldOf]="agent"
                    [qitsField]="{ derived: ['adhoc', 'leader', 'host'] }"
                  />
                </div>
                @if (tab() && wait(); as wait) {
                  <p
                    class="m-0 text-warning"
                    role="status"
                    [fieldOf]="agent"
                    [qitsField]="{ derived: ['waitingOn', 'waitingOnSince'] }"
                  >
                    {{ wait }}
                  </p>
                }
                <app-agent-needs [agent]="agent" />
                @if (status(); as status) {
                  <app-agent-status
                    [agent]="status"
                    [showWaits]="!!tab()"
                    [attr.data-qits-source]="statusSource"
                  />
                }
                @if (agent.wrapperBranch; as branch) {
                  <p class="m-0 flex items-center gap-2 text-fg-soft">
                    <span class="font-semibold text-fg-soft">Branch</span>
                    <code class="font-mono text-xs" [fieldOf]="agent" qitsField="wrapperBranch">{{
                      branch
                    }}</code>
                  </p>
                }
                @if (adhoc()) {
                  @if (opens() && agent.state !== 'REMOVED') {
                    <p class="m-0 text-fg-soft" data-adhoc-verbs>
                      You start, stop and remove it with
                      <code class="font-mono text-xs">qits agents adhoc</code>.
                    </p>
                  }
                } @else if (agent.agentId && agent.state !== 'REMOVED') {
                  <div class="flex flex-wrap items-start gap-2">
                    <app-agent-run-actions
                      [agentId]="agent.agentId"
                      [runState]="agent.runState"
                      (changed)="reload()"
                    />
                    <app-agent-discard [agentId]="agent.agentId" (discarded)="reload()" />
                  </div>
                }
              </section>

              <section class="flex flex-col gap-3" aria-labelledby="agent-workspace">
                <h2 id="agent-workspace" class="m-0 text-base font-semibold text-fg">Workspace</h2>
                @if (agent.workspaceRowId; as rowId) {
                  <p class="m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-fg-soft">
                    <a
                      class="font-mono text-accent no-underline hover:underline"
                      [qitsExit]="workspace.open"
                      [exitParams]="{ slug: slug(), slotId: rowId }"
                      [fieldOf]="agent"
                      qitsField="workspaceRowId"
                      >ws-{{ rowId }}</a
                    >
                    <span
                      >its container, and the agents it hosts, are on the workspace’s page.</span
                    >
                  </p>
                  @if (agent.agentConfigurationError; as reason) {
                    <ui-agent-configuration-warning
                      ><span [fieldOf]="agent" qitsField="agentConfigurationError">{{
                        reason
                      }}</span></ui-agent-configuration-warning
                    >
                  }
                } @else if (agent.state !== 'REMOVED') {
                  <p class="m-0 text-sm text-fg-soft">
                    No workspace yet: the agent waits for a free slot.
                  </p>
                }
              </section>

              @if (opens() && processId(); as processId) {
                <app-starting-log [processId]="processId" />
              }
            </div>
          }
        </ui-spinner>
        @if (agent() && !opens()) {
          <p class="m-0 mt-8 text-sm text-fg-soft" data-leader-only>
            Only the person who leads this agent can open its chat, files and terminal, and prompt
            it.
          </p>
        } @else if (agent()) {
          <nav class="mt-8" aria-label="Agent">
            <ul class="m-0 flex list-none gap-1 overflow-x-auto border-b border-line p-0">
              @for (tab of tabs; track tab.segment) {
                <li class="shrink-0">
                  <a
                    class="-mb-px flex items-center border-b-2 border-transparent px-3 py-2 text-sm text-fg-soft no-underline hover:text-fg aria-[current=page]:border-fg aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                    [qitsExit]="tab.exit"
                    [exitParams]="{ slug: slug(), agentId: agentId() }"
                    [exitActiveExact]="true"
                    >{{ tab.label }}</a
                  >
                </li>
              }
            </ul>
          </nav>
        }
        @if (agent() && (opens() || !tab())) {
          <div class="pt-4"><router-outlet /></div>
        }
      </app-page-layout>
    </div>
  `,
})
export class AgentLayout implements OpenAgentRead {
  private readonly selected = inject(SelectedProject);
  private readonly activeAgents = inject(ProjectActiveAgents);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  /** The project's work: the item's needs, which the header shows as what the agent waits on. */
  private readonly work = inject(SelectedWork);
  private readonly leaders = inject(AdhocLeaders);

  constructor() {
    this.work.followTransitions(inject(DestroyRef));
  }

  /** The header's item, linked to its page (epic qits-2000). */
  protected readonly item = outcomes('open-agent-item', {
    open: exit('projects/:slug/work/detail/:id'),
  });

  /** The agent's slot, linked to its page (epic qits-2000). */
  protected readonly workspace = outcomes('open-agent-workspace', {
    open: exit('projects/:slug/workspaces/:slotId'),
  });

  private readonly switching = outcomes('switch-agent-tab', {
    overview: exit('projects/:slug/releases/agents/:agentId'),
    chat: exit('projects/:slug/releases/agents/:agentId/chat'),
    files: exit('projects/:slug/releases/agents/:agentId/files'),
    terminal: exit('projects/:slug/releases/agents/:agentId/terminal'),
  });

  /** Each tab's exit, by its segment (`AGENT_TABS`). */
  private readonly exits: Readonly<Record<string, ExitOutcome>> = {
    chat: this.switching.chat,
    files: this.switching.files,
    terminal: this.switching.terminal,
  };

  /** The tabs, each with its exit (one per tab, `switch-agent-tab`): the Overview, then the others. */
  protected readonly tabs = [
    { segment: '', label: 'Overview', exit: this.switching.overview },
    ...AGENT_TABS.flatMap((tab) => {
      const exit = this.exits[tab.segment];
      return exit ? [{ ...tab, exit }] : [];
    }),
  ];

  private readonly route = inject(ActivatedRoute);

  /** The open tab's segment; empty on the Overview, which lists the waits itself. */
  protected readonly tab = toSignal(
    inject(Router).events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.openTab()),
    ),
    { initialValue: this.openTab() },
  );

  private openTab(): string {
    return this.route.snapshot.firstChild?.url[0]?.path ?? '';
  }

  /** The open project's slug, the exits' param. */
  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /** The slug of the item's own project, for its link; the open one's when the id names none. */
  protected itemSlug(qualifiedId: string): string {
    return projectOfItem(qualifiedId) ?? this.slug();
  }

  /** The agent's id in the URL. */
  readonly agentId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('agentId') ?? '')),
    { initialValue: '' },
  );

  /**
   * The agent, by its id, in the browser only; again after the lifecycle events naming it or its
   * slot.
   */
  protected readonly read = qitsResource(
    AGENT_DETAIL,
    () => {
      const id = this.agentId();
      return this.browser && id ? { path: { id } } : undefined;
    },
    {
      refreshOn: {
        names: WORKSPACE_EVENTS,
        when: (event) =>
          concerns(event, {
            agentId: this.agentId() || undefined,
            workspaceId: this.agent()?.workspaceRowId?.toString(),
          }),
        debounceMs: WORKSPACE_REFRESH_DEBOUNCE_MS,
      },
    },
  );

  /** The agent, once read. */
  readonly agent = computed((): AgentDetail | undefined =>
    this.read.hasValue() ? this.read.value() : undefined,
  );

  /**
   * The start bringing the agent's slot's container up, asked of the agent while it has a slot.
   * Its params are made anew by every answer of the agent's read, so it is read again each time.
   */
  private readonly start = qitsResource(AGENT_START, () => {
    const agent = this.agent();
    const id = this.agentId();
    return id && agent?.workspaceRowId ? { path: { id } } : undefined;
  });

  /** The status line's source: the project's ACTIVE agents, as the shell reads them. */
  protected readonly statusSource = sourceMark(LIST_PROJECT_ACTIVE_AGENTS);

  /** The agent as the project's ACTIVE list holds it: its open waits and its attention. */
  protected readonly status = computed(() => {
    const agentId = this.agentId();
    return agentId ? this.activeAgents.agents().find((a) => a.agentId === agentId) : undefined;
  });

  /** The start bringing the agent's slot's container up, while one is live; none when not known. */
  protected readonly processId = computed(() =>
    this.start.hasValue() ? (this.start.value()?.technicalProcessId ?? null) : null,
  );

  protected readonly title = computed(() => {
    const agent = this.agent();
    const name = agent?.entityId || agent?.name;
    return name ? `Agent ${name}` : 'Agent';
  });
  /** The title's data marks (qits-2146): the agent's work item or name, once the agent is read. */
  protected readonly titleMarks = computed(() => {
    const agent = this.agent();
    return agent?.entityId || agent?.name
      ? valueMarks(AGENT_DETAIL, agent, 'agentId', { derived: ['entityId', 'name'] })
      : undefined;
  });

  protected readonly runState = computed(() => {
    const agent = this.agent();
    return agent ? runStateLabel(agent) : '';
  });

  protected readonly adhoc = computed(() => isAdhoc(this.agent()));

  /** Whether the signed-in person may open the agent's tabs: an ad-hoc agent's leader only. */
  protected readonly opens = computed(() => this.leaders.opens(this.agent()));

  protected readonly doing = computed(() => {
    const agent = this.agent();
    if (!agent) return null;
    const needs = unmetNeeds(this.work.entryOf(agent.entityId)?.needs).length;
    return awaitedLabel(
      activityLabel(agent.activity, agent.waitingOn, agent.entityStatus, needs),
      this.leaders.opens(agent),
    );
  });

  protected readonly wait = computed(() => {
    const agent = this.agent();
    return agent ? agentWaitLabel(agent) : null;
  });

  protected readonly stateTone = computed((): ChipTone =>
    this.agent()?.state === 'ACTIVE' ? 'ok' : 'neutral',
  );

  /** The read's state: `missing` when the service does not know the agent (a 404). */
  protected readonly state = computed((): LoadState | 'missing' =>
    isMissing(this.read) ? 'missing' : loadState(this.read),
  );

  /** The spinner's state: a missing agent is a loaded page that says so. */
  protected readonly spinnerState = computed((): LoadState => {
    const state = this.state();
    return state === 'missing' ? 'loaded' : state;
  });

  /** Reads the agent, and with it its start, again (after a discard, a verb, a tab's ask). */
  reload(): void {
    if (this.agentId()) this.read.reload();
  }
}
