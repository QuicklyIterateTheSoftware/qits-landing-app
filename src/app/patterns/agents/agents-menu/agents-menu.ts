import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsEntityList, QitsExit, QitsField } from '@qits/angular';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { requestTone } from '$core/projects/release-request-states';
import { lifecycleSummary, type SummaryPoint } from '$core/release-requests/release-lifecycle';
import { projectOfItem } from '$core/work/work-ids';
import { adhocStanding, isAdhoc } from '$core/workspaces/adhoc';
import { AdhocLeaders } from '$core/workspaces/adhoc-leaders';
import {
  attentionAction,
  attentionCount,
  namesSubject,
  needsAttention,
  waitSubject,
  type AttentionAction,
  type WaitSubject,
} from '$core/workspaces/agent-attention';
import type { AgentWait, ListedAgent } from '$core/workspaces/agents.consumes';
import {
  agentTitle,
  identifierOf,
  itemDoneLabel,
  nameBesideTitle,
} from '$core/workspaces/agent-labels';
import { OpenProjectWaits } from '$core/workspaces/open-project-waits';
import { projectOfAgent } from '$core/workspaces/agent-lists';
import type { ActiveAgents } from '$core/workspaces/active-agents';
import { AdminMark } from '$ui/components/admin-mark/admin-mark';
import { AdhocMark } from '$ui/components/adhoc-mark/adhoc-mark';
import { chipClass, type ChipTone } from '$ui/components/chip/chip';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import { LifecycleLine } from '$ui/components/lifecycle-line/lifecycle-line';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** An instant as the wall clock read it, `HH:mm`; empty for none or an unparseable one. */
export function clockTime(iso: string | null | undefined): string {
  const at = iso ? new Date(iso) : undefined;
  if (!at || Number.isNaN(at.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/**
 * Whole minutes from `since` to `now`, ` · N min` (` · <1 min` under one); empty for no instant or
 * an unparseable one.
 */
function elapsed(since: string | null | undefined, now: number): string {
  const at = since ? Date.parse(since) : NaN;
  if (Number.isNaN(at)) return '';
  const minutes = Math.floor((now - at) / 60_000);
  return minutes < 1 ? ' · <1 min' : ` · ${minutes} min`;
}

/**
 * The activity chip: what the agent is doing, in a word or three, and its tone.
 *
 * An ended session first. Then what proves the harness is up, whatever its phase reads: working,
 * waiting on its waits, its item done. Only then, while the agent comes up (qits-2007, `phase`),
 * where its start stands and for how long (`phaseSince`, whole minutes to `now`): queued for a
 * slot, its workspace provisioning, its session launching (a READY agent with no activity yet is
 * still launching too). Last: idle, since when it went idle. A READY agent shows Idle only on an
 * IDLE activity (or WAITING, the harness blocked on its user, which reads as idle here as it always
 * did). An agent with no phase (stopped, its workspace stopped, an older qits-workspaces) keeps the old fallback,
 * Idle on any activity. An ad-hoc agent (qits-4758) never waits for a slot: until its leader opens it
 * it waits for its terminal, and stopped it says so.
 */
export function activityChip(
  agent: {
    readonly activity?: string | null;
    readonly entityStatus?: string | null;
    readonly waitingSince?: string | null;
    readonly waits?: readonly unknown[] | null;
    readonly phase?: string | null;
    readonly phaseSince?: string | null;
    readonly runState?: string | null;
    readonly adhoc?: boolean | null;
  },
  now = Date.now(),
): { readonly label: string; readonly tone: ChipTone } {
  const standing = adhocStanding(agent);
  if (standing === 'stopped') return { label: 'Stopped', tone: 'neutral' };
  if (standing === 'waiting') {
    return { label: `Waits for its terminal${elapsed(agent.phaseSince, now)}`, tone: 'waiting' };
  }
  if (agent.activity === 'ENDED') return { label: 'Ended', tone: 'neutral' };
  if (agent.activity === 'BUSY') return { label: 'Working', tone: 'ok' };
  if (agent.waits?.length) return { label: 'Waiting', tone: 'waiting' };
  const done = itemDoneLabel(agent.entityStatus);
  if (done) return { label: done.charAt(0).toUpperCase() + done.slice(1), tone: 'ok' };
  const phaseFor = elapsed(agent.phaseSince, now);
  if (agent.phase === 'QUEUED') {
    return { label: `Queued: waiting for a slot${phaseFor}`, tone: 'waiting' };
  }
  if (agent.phase === 'PROVISIONING') {
    return { label: `Starting: provisioning workspace${phaseFor}`, tone: 'waiting' };
  }
  if (agent.phase === 'STARTING') {
    return { label: `Starting: launching session${phaseFor}`, tone: 'waiting' };
  }
  // READY with no activity yet: the session is still coming up. `phaseSince` is when it turned
  // READY, not when the launch began, so no minutes.
  if (agent.phase && !agent.activity) {
    return { label: 'Starting: launching session', tone: 'waiting' };
  }
  const since = clockTime(agent.waitingSince);
  return { label: since ? `Idle since ${since}` : 'Idle', tone: 'neutral' };
}

/** A run's or an item's state as a chip tone: done, on its way, or stuck. */
function stateTone(state: string | undefined): ChipTone {
  switch (state) {
    case 'SUCCESS':
    case 'SUCCEEDED':
    case 'PASSED':
    case 'DONE':
    case 'VERIFIED':
    case 'IMPLEMENTED':
      return 'ok';
    case 'FAILED':
    case 'FAILURE':
    case 'ERROR':
    case 'CANCELLED':
    case 'REJECTED':
      return 'failed';
    case undefined:
    case '':
      return 'neutral';
    default:
      return 'waiting';
  }
}

/** One wait's line, with the request's lifecycle line when the project's requests hold it. */
interface WaitLine {
  readonly id: string;
  /** The wait as qits-workspaces listed it: the entity the line marks. */
  readonly wait: AgentWait;
  readonly subject: WaitSubject;
  readonly tone: ChipTone;
  readonly lifecycle?: readonly SummaryPoint[];
}

/**
 * The data marks of what a row shows (qits-2141), each derived from the fields of the agent or the
 * wait it marks. Bound as constants: what the template shows is the row's view of them
 * (`AgentMenuRow`, `WaitLine`), which names other paths than the agent's and the wait's own.
 */
const MARKS = {
  activity: {
    derived: [
      'activity',
      'waits',
      'entityStatus',
      'phase',
      'phaseSince',
      'waitingSince',
      'runState',
      'adhoc',
    ],
  },
  subject: {
    derived: ['subjectKind', 'subjectQualifiedId', 'subjectRef', 'label'],
  },
  run: { derived: ['subjectKind', 'subjectRef', 'label'] },
  subjectState: { derived: ['subjectKind', 'subjectState'] },
  request: { derived: ['subjectKind', 'subjectQualifiedId', 'subjectRef'] },
  name: { derived: ['sessionName', 'displayName', 'name', 'agentId'] },
  ownName: { derived: ['sessionName', 'displayName', 'name'] },
  led: { derived: ['adhoc', 'leader', 'host'] },
  prompt: { derived: ['attention.code', 'attention.waitId', 'waits'] },
  openItem: { derived: ['attention.code', 'entityId'] },
  project: { derived: ['projectSlug', 'repositoryProjectSlug'] },
} as const;

/** The agents' answer, as `ACTIVE_AGENTS` cuts it. */
type ActiveAgentsAnswer = NonNullable<ReturnType<ActiveAgents['resource']['value']>>;

/** One agent's row. */
interface AgentMenuRow {
  readonly agent: ListedAgent;
  /** Its title (`agentTitle`). */
  readonly name: string;
  /** Its own name, where the title lacks it. */
  readonly ownName?: string;
  /** The whole title and the name commands use, on hover. */
  readonly hover?: string;
  /** Its project's slug, for an agent whose item does not name it. */
  readonly project?: string;
  /** Who leads an ad-hoc agent; undefined for any other. */
  readonly leader?: string;
  /** Whether the signed-in person may prompt it: an ad-hoc agent hears only its leader. */
  readonly opens: boolean;
  readonly activity: { readonly label: string; readonly tone: ChipTone };
  readonly waits: readonly WaitLine[];
  readonly blockedAt?: string;
  readonly action?: AttentionAction;
}

/**
 * The sidebar's agents menu (epic qits-1681; the top bar's, beside the lightning menu, until
 * qits-2792 moved it to the sidebar's foot): a row, the robot, "Agents" and the badge, whose panel
 * lists the ACTIVE agents of all projects (`agents`, the shell's `ActiveAgents.resource`, qits-2146,
 * qits-5418), each with its item, or its name and project, linked to the agent's page
 * (`agents/<agent id>`), an
 * activity chip (Queued / Starting while it comes up, with the minutes in that phase (qits-2007),
 * Working, Waiting, Done, awaiting acceptance / Done (qits-1776), Idle since HH:mm, Ended), a line
 * per open wait
 * (`waitSubject`: a request with its state and lifecycle line, a run, an item, comments, or the
 * wait's label), "Blocked since HH:mm" when its item is blocked (the work list carries no block
 * reason), and, when it needs a person (`needsAttention`), the attention's reason in the danger tone with
 * its action (`attentionAction`: Prompt agent → the agent page's Chat tab, Open item → the item,
 * or the overdue wait's subject). Every link leads into the subject's own project; a subject whose
 * project is not known yet has none. Shown on every page, with or without a project open.
 *
 * An ad-hoc agent (qits-4758) and a worker go by what their session is called (`agentTitle`, qits-5785),
 * cut to one line with the whole of it and the identifier on hover, and their own name below where that
 * lacks it. An ad-hoc agent's row says who leads it and on which machine
 * (`ui-adhoc-mark`, `AdhocLeaders`, whose names are asked for on an opening only); Prompt agent is
 * offered to its leader alone. An admin agent (qits-5065) has its mark (`ui-admin-mark`).
 *
 * Rows needing a person come first, then the rest by `lastActivityAt`, newest first. The badge
 * counts the agents needing a person, in red; with none, the active agents, in amber; it is hidden
 * at none. The footer links "All agents" to the Agents page; it sits below the list's
 * spinner rather than in it, so it stays usable while the agents cannot be read (a refusal, an
 * error: the spinner's overlay covers only the list, qits-2225).
 *
 * The agents are read with the shell (`ActiveAgents`, a root service), and again on each opening (`reload()`). The
 * shell hands the menu that service's resource and its load state; the menu reads nothing on its
 * own. A start-up chip's minutes are counted when the agents are read (no timer: the lint rule
 * keeps refresh timers in `core/events/`), so they move on the next read, an opening or a status
 * event. A wait's request comes from the open project's release requests (`ProjectReleaseRequests`), an
 * item's status from its work, when something has read it, else the wait's last
 * known state shows; both through `OpenProjectWaits`. Staleness (qits-1270): `AGENT_STATUS_EVENTS`
 * of any project (its start-up's `AgentStarted` and `WorkspaceStarted` among them,
 * qits-2007) → the agents (the resource's `refreshOn`, debounced 1 s, see `ActiveAgents`);
 * a request's gates follow `RELEASE_REQUEST_EVENTS` through `ProjectReleaseRequests`, an item's
 * status `WORK_EVENTS` wherever the work is followed. Every link closes the panel and emits
 * `chosen`, on which the shell closes the burger's navigation, as a sidebar link does (qits-2493).
 * From 768px up the panel floats below the row (`ui-dropdown`'s `start` edge, the menu's 20rem),
 * over the page beside the sidebar; below 768px it is the dropdown's sheet under the top bar.
 *
 * What it shows carries the data marks (qits-2141): each row its agent (`qitsEntity`, by
 * `agentId`, from `agents`' read), each wait's line its wait (by `id`), each value its field or the
 * fields it is derived from (`qitsField`); the badge is derived from the list's `agents`. A wait's
 * state, its request's lifecycle and gates, and an item's words, may come from the project's
 * release requests or its work rather than the wait: the marks name the wait's fields only.
 *
 * Its links are declared exits (epic qits-2000), declared here rather than handed down from the
 * shell that draws the menu: like the shell's, a pattern's declarations are app-wide. The agent's
 * page (`open-menu-agent`); a wait's subject, one exit per kind (`open-menu-agent-wait`: its
 * release request, its work item, the item whose comments it waits on; a CI run, a qits-release step
 * run, the step's page, qits-4063); the attention's action (`act-on-menu-agent-attention`: Prompt
 * agent → the Chat tab, Open item → the item, an overdue release request → the request, an overdue
 * CI run → the step); and "All agents"
 * (`open-all-agents`).
 */
@Component({
  selector: 'app-agents-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AdhocMark,
    AdminMark,
    Dropdown,
    LifecycleLine,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <ui-dropdown
      #menu
      class="w-full"
      label="Agents"
      panelLabel="Active agents"
      panelId="agents-menu"
      align="start"
      [triggerClass]="rowClass"
      [panelClass]="panelFrame"
      (opened)="load()"
    >
      <svg
        dropdown-trigger
        viewBox="0 0 24 24"
        aria-hidden="true"
        class="size-5 shrink-0"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <rect x="4" y="8" width="16" height="12" rx="3" />
        <path d="M12 8V4" />
        <circle cx="12" cy="3.5" r="1" />
        <circle cx="9" cy="14" r="1" />
        <circle cx="15" cy="14" r="1" />
        <path d="M2 13v3M22 13v3" />
      </svg>
      <span dropdown-trigger>Agents</span>
      <span
        dropdown-trigger
        class="ml-auto min-w-4 rounded-full px-1 text-center text-[0.625rem] leading-4 font-semibold"
        [class]="
          (attention()
            ? 'bg-danger text-fg-on-accent'
            : 'bg-warning-soft text-warning-strong ring-1 ring-warning-line') +
          (count() ? '' : ' hidden')
        "
        aria-hidden="true"
        [qitsEntityList]="agents()"
        [fieldOf]="answer()"
        [qitsField]="{ derived: ['agents'] }"
        >{{ attention() || count() }}</span
      >
      <ui-spinner dropdown-panel [state]="state()" class="min-h-16">
        <ul class="m-0 list-none p-0" [qitsEntityList]="agents()">
          @for (row of rows(); track row.agent.agentId) {
            @let agent = row.agent;
            <li
              class="flex flex-col gap-1 border-b border-line-subtle px-3 py-2 last:border-b-0"
              [class]="row.action ? 'border-l-4 border-l-danger bg-danger-soft' : ''"
              [qitsEntity]="agent"
              entityKey="agentId"
            >
              <div class="flex items-baseline justify-between gap-2">
                @if (agent.agentId; as agentId) {
                  <a
                    class="min-w-0 truncate text-sm text-fg no-underline hover:underline"
                    [qitsExit]="opening.agent"
                    [exitParams]="{ agentId }"
                    (click)="choose(menu)"
                    [fieldOf]="agent"
                    [qitsField]="{
                      derived: ['sessionName', 'entityId', 'displayName', 'name', 'entityTitle'],
                    }"
                    [attr.title]="row.hover"
                  >
                    @if (agent.entityId; as id) {
                      <span class="font-semibold" [fieldOf]="agent" qitsField="entityId">{{
                        id
                      }}</span>
                    } @else {
                      <span class="font-semibold" [fieldOf]="agent" [qitsField]="marks.name">{{
                        row.name
                      }}</span>
                    }
                    {{ agent.entityTitle }}
                    @if (row.project; as project) {
                      <span class="text-fg-muted" [fieldOf]="agent" [qitsField]="marks.project">{{
                        project
                      }}</span>
                    }
                  </a>
                } @else {
                  <span
                    class="min-w-0 truncate text-sm text-fg"
                    [fieldOf]="agent"
                    [qitsField]="{
                      derived: [
                        'sessionName',
                        'entityId',
                        'displayName',
                        'name',
                        'agentId',
                        'entityTitle',
                      ],
                    }"
                    [attr.title]="row.hover"
                    ><span class="font-semibold">{{ row.name }}</span> {{ agent.entityTitle }}</span
                  >
                }
                <span
                  class="shrink-0 rounded px-1.5 text-[0.6875rem] leading-4 font-semibold whitespace-nowrap"
                  [class]="chip(row.activity.tone)"
                  data-activity
                  [fieldOf]="agent"
                  [qitsField]="marks.activity"
                  >{{ row.activity.label }}</span
                >
              </div>
              @if (row.ownName; as name) {
                <span
                  class="truncate text-[0.8125rem] text-fg-muted"
                  [fieldOf]="agent"
                  [qitsField]="marks.ownName"
                  >{{ name }}</span
                >
              }
              @if (agent.admin) {
                <ui-admin-mark
                  class="self-start"
                  [fieldOf]="agent"
                  [qitsField]="{ derived: ['admin'] }"
                />
              }
              @if (row.leader; as leader) {
                <ui-adhoc-mark
                  class="text-[0.8125rem]"
                  [who]="leader"
                  [machine]="agent.host"
                  [fieldOf]="agent"
                  [qitsField]="marks.led"
                />
              }
              @for (wait of row.waits; track wait.id) {
                @let source = wait.wait;
                <div
                  class="flex flex-col gap-0.5 text-[0.8125rem] text-fg-soft"
                  data-wait
                  [qitsEntity]="source"
                  entityKey="id"
                >
                  <div class="flex items-baseline justify-between gap-2">
                    <span class="flex min-w-0">
                      <span class="shrink-0 whitespace-pre text-fg-muted">waits on </span>
                      @switch (wait.subject.project && wait.subject.id ? wait.subject.kind : null) {
                        @case ('RELEASE_REQUEST') {
                          <a
                            class="min-w-0 truncate text-fg"
                            [qitsExit]="waiting.releaseRequest"
                            [exitParams]="{
                              slug: wait.subject.project!,
                              requestId: wait.subject.id!,
                            }"
                            (click)="choose(menu)"
                            [fieldOf]="source"
                            [qitsField]="marks.subject"
                            >{{ wait.subject.text }}</a
                          >
                        }
                        @case ('WORK_ITEM') {
                          <a
                            class="min-w-0 truncate text-fg"
                            [qitsExit]="waiting.workItem"
                            [exitParams]="{
                              slug: wait.subject.project!,
                              id: wait.subject.id!,
                            }"
                            (click)="choose(menu)"
                            [fieldOf]="source"
                            [qitsField]="marks.subject"
                            >{{ wait.subject.text }}</a
                          >
                        }
                        @case ('CI_RUN') {
                          <a
                            class="min-w-0 truncate text-fg"
                            [qitsExit]="waiting.step"
                            [exitParams]="{
                              slug: wait.subject.project!,
                              stepRunId: wait.subject.id!,
                            }"
                            (click)="choose(menu)"
                            [fieldOf]="source"
                            [qitsField]="marks.run"
                            >{{ wait.subject.text }}</a
                          >
                        }
                        @case ('COMMENTS') {
                          <a
                            class="min-w-0 truncate text-fg"
                            [qitsExit]="waiting.comments"
                            [exitParams]="{
                              slug: wait.subject.project!,
                              id: wait.subject.id!,
                            }"
                            (click)="choose(menu)"
                            [fieldOf]="source"
                            [qitsField]="marks.subject"
                            >{{ wait.subject.text }}</a
                          >
                        }
                        @default {
                          <span
                            class="min-w-0 truncate text-fg"
                            [fieldOf]="source"
                            [qitsField]="marks.run"
                            >{{ wait.subject.text }}</span
                          >
                        }
                      }
                    </span>
                    @if (wait.subject.state; as state) {
                      <span
                        class="shrink-0 rounded px-1.5 text-[0.6875rem] leading-4 font-semibold whitespace-nowrap"
                        [class]="chip(wait.tone)"
                        [fieldOf]="source"
                        [qitsField]="marks.subjectState"
                        >{{ state }}</span
                      >
                    }
                  </div>
                  @if (wait.lifecycle; as points) {
                    <ui-lifecycle-line
                      [points]="points"
                      [spread]="true"
                      [fieldOf]="source"
                      [qitsField]="marks.request"
                    />
                  } @else if (wait.subject.gates?.length) {
                    <span
                      class="flex flex-wrap gap-1"
                      [fieldOf]="source"
                      [qitsField]="marks.request"
                    >
                      @for (gate of wait.subject.gates; track $index) {
                        <span
                          class="rounded px-1.5 text-[0.6875rem] leading-4 font-semibold"
                          [class]="chip(tone(gate.state))"
                          >{{ gate.kind }} {{ gate.state }}</span
                        >
                      }
                    </span>
                  }
                </div>
              }
              @if (row.blockedAt !== undefined) {
                <span
                  class="text-[0.8125rem] text-fg-soft"
                  data-blocked
                  [fieldOf]="agent"
                  [qitsField]="{ derived: ['entityBlocked', 'blockedAt'] }"
                  >{{ row.blockedAt ? 'Blocked since ' + row.blockedAt : 'Blocked' }}</span
                >
              }
              @if (row.action; as action) {
                <div class="flex flex-wrap items-baseline gap-x-2 text-[0.8125rem]" data-attention>
                  <span class="text-danger" [fieldOf]="agent" qitsField="attention.reason">{{
                    agent.attention?.reason
                  }}</span>
                  @switch (action.kind) {
                    @case ('prompt') {
                      @if (row.opens && agent.agentId; as agentId) {
                        <a
                          class="font-semibold text-fg"
                          [qitsExit]="acting.prompt"
                          [exitParams]="{ agentId }"
                          (click)="choose(menu)"
                          [fieldOf]="agent"
                          [qitsField]="marks.prompt"
                          data-action
                          >{{ action.label }}</a
                        >
                      }
                    }
                    @case ('open-item') {
                      @if (itemSlug(action.itemId) && action.itemId; as id) {
                        <a
                          class="font-semibold text-fg"
                          [qitsExit]="acting.openItem"
                          [exitParams]="{ slug: itemSlug(id)!, id }"
                          (click)="choose(menu)"
                          [fieldOf]="agent"
                          [qitsField]="marks.openItem"
                          data-action
                          >{{ action.label }}</a
                        >
                      }
                    }
                    @case ('subject') {
                      @if (
                        action.subject.project &&
                          action.subject.kind === 'RELEASE_REQUEST' &&
                          action.subject.id;
                        as requestId
                      ) {
                        <a
                          class="font-semibold text-fg"
                          [qitsExit]="acting.overdueRequest"
                          [exitParams]="{ slug: action.subject.project!, requestId }"
                          (click)="choose(menu)"
                          [fieldOf]="agent"
                          [qitsField]="marks.prompt"
                          data-action
                          >{{ action.label }}</a
                        >
                      } @else if (
                        action.subject.project &&
                        action.subject.kind === 'CI_RUN' &&
                        action.subject.id
                      ) {
                        <a
                          class="font-semibold text-fg"
                          [qitsExit]="acting.overdueStep"
                          [exitParams]="{
                            slug: action.subject.project,
                            stepRunId: action.subject.id,
                          }"
                          (click)="choose(menu)"
                          [fieldOf]="agent"
                          [qitsField]="marks.prompt"
                          data-action
                          >{{ action.label }}</a
                        >
                      }
                    }
                  }
                </div>
              }
            </li>
          }
        </ul>
        <p
          class="m-0 px-3 py-4 text-center text-sm text-fg-muted"
          [class.hidden]="state() !== 'loaded' || rows().length > 0"
        >
          No active agents
        </p>
      </ui-spinner>
      <!-- Below the spinner, not in it: its error overlay would cover the link (qits-2225). -->
      <a
        dropdown-panel
        class="block border-t border-line-subtle px-3 py-2 text-center text-sm font-semibold text-fg-soft no-underline hover:bg-surface-subtle"
        [qitsExit]="all.agents"
        (click)="choose(menu)"
        >All agents</a
      >
    </ui-dropdown>
  `,
})
export class AgentsMenu {
  /** The ACTIVE agents of all projects: the shell's `ActiveAgents.resource`. */
  readonly agents = input.required<ActiveAgents['resource']>();

  /** How the agents' read stands, as the shell's resource says it. */
  readonly state = input<LoadState>('loading');

  /** A choice in the panel (any of its links): the shell closes the burger's navigation on it. */
  readonly chosen = output<void>();

  protected readonly marks = MARKS;

  /** The trigger: a sidebar row, as the sidebar's links are. */
  protected readonly rowClass =
    'flex w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 py-[0.4rem] text-left text-fg-soft hover:bg-surface-muted aria-expanded:bg-surface-muted aria-expanded:text-fg';

  /** The panel: the menu's frame and its fixed width, hung from the row's left edge. */
  protected readonly panelFrame = 'w-80 rounded-xl border border-line bg-surface shadow-lg';

  private readonly releaseRequests = inject(ProjectReleaseRequests);
  private readonly waits = inject(OpenProjectWaits);
  private readonly leaders = inject(AdhocLeaders);

  /** The slug of an item's own project, for its link. */
  protected readonly itemSlug = projectOfItem;

  /** An agent's item, linked to the agent's page (epic qits-2000). */
  protected readonly opening = outcomes('open-menu-agent', {
    agent: exit('agents/:agentId'),
  });

  /** A wait's subject, one exit per kind that has a page here (epic qits-2000). */
  protected readonly waiting = outcomes('open-menu-agent-wait', {
    releaseRequest: exit('projects/:slug/releases/requests/:requestId'),
    workItem: exit('projects/:slug/work/detail/:id'),
    comments: exit('projects/:slug/work/detail/:id'),
    step: exit('projects/:slug/releases/builds/:stepRunId'),
  });

  /** What to do about an agent's attention, one exit per action (epic qits-2000). */
  protected readonly acting = outcomes('act-on-menu-agent-attention', {
    prompt: exit('agents/:agentId/chat'),
    openItem: exit('projects/:slug/work/detail/:id'),
    overdueRequest: exit('projects/:slug/releases/requests/:requestId'),
    overdueStep: exit('projects/:slug/releases/builds/:stepRunId'),
  });

  /** The footer's "All agents" (epic qits-2000). */
  protected readonly all = outcomes('open-all-agents', {
    agents: exit('agents'),
  });

  /** The agents' answer, once read; an empty one before. */
  protected readonly answer = computed((): ActiveAgentsAnswer => {
    const read = this.agents();
    return (read.hasValue() ? read.value() : undefined) ?? { agents: [] };
  });

  private readonly listed = computed((): readonly ListedAgent[] => this.answer().agents ?? []);

  /** The agents needing a person first, then by their last activity, newest first. */
  protected readonly rows = computed((): readonly AgentMenuRow[] => {
    const ctx = this.waits.context();
    const requests = this.releaseRequests.requests();
    const time = (agent: ListedAgent) => Date.parse(agent.lastActivityAt ?? '') || 0;
    const sorted = [...this.listed()].sort(
      (a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) || time(b) - time(a),
    );
    return sorted.map((agent) => {
      return {
        agent,
        name: agentTitle(agent),
        ownName: nameBesideTitle(agent),
        hover: [agent.sessionName, identifierOf(agent)].filter(Boolean).join(' · ') || undefined,
        project: agent.entityId ? undefined : projectOfAgent(agent),
        leader: isAdhoc(agent) ? this.leaders.who(agent) : undefined,
        opens: this.leaders.opens(agent),
        activity: activityChip(agent),
        waits: (agent.waits ?? []).map((wait, index) => {
          const subject = waitSubject(wait, ctx);
          const request =
            wait.subjectKind === 'RELEASE_REQUEST'
              ? requests.find((r) => namesSubject(wait, r))
              : undefined;
          return {
            id: wait.id ?? String(index),
            wait,
            subject,
            tone:
              subject.kind === 'RELEASE_REQUEST'
                ? requestTone(subject.state)
                : stateTone(subject.state),
            lifecycle: request ? lifecycleSummary(request) : undefined,
          };
        }),
        blockedAt: agent.entityBlocked ? clockTime(agent.blockedAt) : undefined,
        action: attentionAction(agent, ctx),
      };
    });
  });

  /** How many agents need a person: the badge shows these, in red, when there are any. */
  protected readonly attention = computed(() => attentionCount(this.listed()));

  /** How many agents are active, once read; undefined before. */
  protected readonly count = computed(() =>
    this.state() === 'loaded' ? this.listed().length : undefined,
  );

  protected chip(tone: ChipTone): string {
    return chipClass(tone);
  }

  protected tone(state: string | undefined): ChipTone {
    return stateTone(state);
  }

  /** A link in the panel was chosen: the panel closes, and the shell closes its navigation. */
  protected choose(menu: Dropdown): void {
    menu.close();
    this.chosen.emit();
  }

  /** On each opening: the agents again, and who leads the ad-hoc ones. */
  protected load(): void {
    this.leaders.want(this.listed());
    this.agents().reload();
  }
}
