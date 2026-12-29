import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {
  itemMark,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsResource,
  sourceMark,
} from '@qits/angular';
import { USER_SUBJECTS } from '$core/idp/user-subjects.operations';
import {
  agentHolderName,
  asAssignee,
  NEW_AGENT,
  NEW_AGENT_LABEL,
  sameAssignee,
  type Assignee,
} from '$core/work/assignees';
import { WORK_LOADS } from '$core/work/workers.operations';
import { identifierOf } from '$core/workspaces/agent-labels';
import { projectOfAgent } from '$core/workspaces/agent-lists';
import { ACTIVE_AGENTS, WORKSPACE_CAPACITY } from '$core/workspaces/agents.operations';
import { ActiveAgents } from '$core/workspaces/active-agents';

/** What the list calls no holder. */
const NOBODY = 'Nobody';

/**
 * Who holds an epic or a ticket, chosen and not typed (qits-5034): nobody, a user (qits-idp's
 * accounts, `USER_SUBJECTS`, `list-assignable-users`), a live agent of the open project or one of
 * another project (qits-5428; both `ActiveAgents`, the shell's read of all projects', qits-5418), in
 * three groups. An agent is called by its name, with an ad-hoc one's display name beside it (qits-5788),
 * a dispatched one by its item's qualified id; one of another project shows its project too. No id is
 * ever shown.
 *
 * It is an ARIA combobox as `app-component-search` is: the field keeps the focus and shows the
 * chosen name; a click, an arrow key or typing opens the list, typing narrows it by name (or by
 * the project of another project's agent), Enter or a click chooses, Escape closes it. Leaving the
 * field chooses a name typed whole, or nobody when the field was emptied; any other text goes back
 * to the chosen name. Where several have the name typed, one of the open project's list or a user
 * goes before the agents of other projects, as at the server; if it still fits several, none is
 * chosen.
 *
 * The item's present holder (`present`) stays in the list when no group has it: a name from before
 * the ids, or an agent that is gone.
 *
 * The users are read when the field is first focused, in the browser only, and again on opening after
 * a failed read; only admins and the delivery desk may list them. The agents are read again on each opening. A list
 * that cannot be read says so in its group; the others are still offered.
 *
 * Staleness (qits-1270): the agents as `ActiveAgents` follows them; no event tells of an account.
 */
@Component({
  selector: 'app-assignee-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsEntityList, QitsField],
  host: { class: 'flex flex-col gap-1 text-fg' },
  template: `
    <label for="assignee-field">Assignee</label>
    <div class="relative w-full max-w-xs">
      <input
        #field
        id="assignee-field"
        class="h-8 w-full rounded-md border border-line-strong px-2 text-sm"
        type="text"
        role="combobox"
        aria-label="Assignee"
        autocomplete="off"
        aria-autocomplete="list"
        aria-controls="assignee-list"
        [placeholder]="nobody"
        [attr.aria-expanded]="open()"
        [attr.aria-activedescendant]="activeId()"
        [attr.aria-describedby]="notes()"
        [attr.aria-invalid]="refusal() ? true : null"
        [value]="text()"
        (focus)="asked.set(true)"
        (click)="pressed()"
        (input)="typed($event)"
        (keydown)="key($event)"
        (blur)="leave()"
      />
      <div
        id="assignee-list"
        role="listbox"
        aria-label="Assignees"
        class="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-lg"
        [class.hidden]="!open()"
        (mousedown)="$event.preventDefault()"
      >
        @if (offersNobody()) {
          <div
            role="option"
            data-qits-state="assignee"
            id="assignee-0"
            [class]="option"
            [class.bg-surface-active]="active() === 0"
            [attr.aria-selected]="chosen(null)"
            (click)="choose(null)"
          >
            {{ nobody }}
          </div>
        }
        @if (offersPresent()) {
          <div
            role="option"
            data-qits-state="assignee"
            [id]="'assignee-' + (above() - 1)"
            [class]="option"
            [class.bg-surface-active]="active() === above() - 1"
            [attr.aria-selected]="chosen(present())"
            (click)="choose(present())"
          >
            {{ present()?.name }} <span class="text-xs text-fg-muted">(now)</span>
          </div>
        }
        <div role="group" aria-label="Users" [qitsEntityList]="subjects">
          <p role="presentation" [class]="heading">Users</p>
          @for (user of users(); track user.subject; let i = $index) {
            <div
              role="option"
              data-qits-state="assignee"
              [id]="'assignee-' + (above() + i)"
              [class]="option"
              [class.bg-surface-active]="above() + i === active()"
              [attr.aria-selected]="chosen(asUser(user))"
              [qitsEntity]="user"
              entityKey="subject"
              [fieldOf]="user"
              qitsField="username"
              (click)="choose(asUser(user))"
            >
              {{ user.username }}
            </div>
          }
          @if (usersNote(); as note) {
            <p id="assignee-users-note" role="presentation" [class]="noteClass">
              @switch (note) {
                @case ('refused') {
                  Your sign-in may not list the users.
                }
                @case ('failed') {
                  The users could not be read.
                }
                @case ('reading') {
                  Reading the users…
                }
                @case ('none') {
                  {{ wanted() ? 'No user matches.' : 'No users.' }}
                }
              }
            </p>
          }
        </div>
        <div role="group" aria-label="Agents" [attr.data-qits-source]="agentsSource">
          <p role="presentation" [class]="heading">Agents</p>
          @for (agent of agents(); track agent.agentId; let i = $index) {
            <div
              role="option"
              data-qits-state="assignee"
              [id]="'assignee-' + (above() + users().length + i)"
              [class]="agentOption"
              [class.bg-surface-active]="above() + users().length + i === active()"
              [attr.aria-selected]="chosen(asAgent(agent))"
              [attr.data-qits-item]="agentMark(agent)"
              data-qits-derived="name entityId displayName"
              (click)="choose(asAgent(agent))"
            >
              <span class="min-w-0 truncate">
                {{ nameOf(agent) }}
                @if (shownAs(agent); as shown) {
                  <span class="text-xs text-fg-muted">{{ shown }}</span>
                }
              </span>
              @if (loadOf(agent); as load) {
                <span
                  class="shrink-0 tabular-nums text-xs text-fg-muted"
                  [attr.data-qits-source]="loadsSource"
                  >{{ ' ' + load }}</span
                >
              }
            </div>
          }
          @if (agentsNote(); as note) {
            <p id="assignee-agents-note" role="presentation" [class]="noteClass">
              @switch (note) {
                @case ('failed') {
                  The agents could not be read.
                }
                @case ('reading') {
                  Reading the agents…
                }
                @case ('none') {
                  {{ wanted() ? 'No agent matches.' : 'This project has no live agents.' }}
                }
              }
            </p>
          }
          @if (offersNewAgent()) {
            <div
              role="option"
              data-qits-state="assignee"
              [id]="canChooseNewAgent() ? 'assignee-' + newAgentIndex() : 'assignee-new-agent'"
              [class]="canChooseNewAgent() ? newAgentOption : disabledOption"
              [class.bg-surface-active]="canChooseNewAgent() && newAgentIndex() === active()"
              [attr.aria-selected]="chosen(newAgent)"
              [attr.aria-disabled]="canChooseNewAgent() ? null : true"
              [attr.data-qits-source]="capacitySource"
              (click)="canChooseNewAgent() && choose(newAgent)"
            >
              <span>{{ newAgent.name }}</span>
              @if (newAgentNote(); as note) {
                <span class="text-xs text-fg-muted">
                  @switch (note) {
                    @case ('reading') {
                      Checking room…
                    }
                    @case ('full') {
                      No room for a new agent
                    }
                    @case ('failed') {
                      Room could not be checked
                    }
                  }
                </span>
              }
            </div>
          }
        </div>
        @if (others().length) {
          <div
            role="group"
            aria-label="Agents of other projects"
            [attr.data-qits-source]="agentsSource"
          >
            <p role="presentation" [class]="heading">Agents of other projects</p>
            @for (agent of others(); track agent.agentId; let i = $index) {
              <div
                role="option"
                data-qits-state="assignee"
                [id]="'assignee-' + (othersStart() + i)"
                [class]="agentOption"
                [class.bg-surface-active]="othersStart() + i === active()"
                [attr.aria-selected]="chosen(asAgent(agent))"
                [attr.data-qits-item]="agentMark(agent)"
                data-qits-derived="name entityId displayName projectSlug repositoryProjectSlug"
                (click)="choose(asAgent(agent))"
              >
                <span class="min-w-0 truncate">
                  {{ nameOf(agent) }}
                  @if (shownAs(agent); as shown) {
                    <span class="text-xs text-fg-muted">{{ shown }}</span>
                  }
                  <span class="text-xs text-fg-muted">{{ projectOf(agent) }}</span>
                </span>
                @if (loadOf(agent); as load) {
                  <span
                    class="shrink-0 tabular-nums text-xs text-fg-muted"
                    [attr.data-qits-source]="loadsSource"
                    >{{ ' ' + load }}</span
                  >
                }
              </div>
            }
          </div>
        }
      </div>
    </div>
    @if (refusal(); as refusal) {
      <p id="assignee-refusal" class="m-0 break-words text-danger" role="alert">{{ refusal }}</p>
    }
  `,
})
export class AssigneePicker {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Who is chosen; null for nobody. */
  readonly value = model.required<Assignee | null>();
  /** The slug of the item's project: its agents are listed first, apart from the others'. */
  readonly project = input.required<string | undefined>();
  /** Who holds the item now, as it was read; null for nobody, or for a new item. */
  readonly present = input<Assignee | null>(null);
  /** Why the service refused the chosen holder, in its words. */
  readonly refusal = input<string | null>(null);

  protected readonly nobody = NOBODY;
  protected readonly newAgent = NEW_AGENT;
  protected readonly option =
    'cursor-pointer truncate rounded px-2 py-1 text-sm text-fg-soft hover:bg-surface-muted aria-selected:font-semibold aria-selected:text-fg';
  protected readonly agentOption =
    'flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 text-sm text-fg-soft hover:bg-surface-muted aria-selected:font-semibold aria-selected:text-fg';
  protected readonly newAgentOption =
    'flex cursor-pointer flex-wrap items-baseline justify-between gap-x-2 rounded px-2 py-1 text-sm text-fg-soft hover:bg-surface-muted aria-selected:font-semibold aria-selected:text-fg';
  protected readonly disabledOption =
    'flex cursor-not-allowed flex-wrap items-baseline justify-between gap-x-2 rounded px-2 py-1 text-sm text-fg-muted opacity-75';
  protected readonly heading = 'm-0 px-2 pt-2 pb-1 text-xs font-semibold text-fg-muted';
  protected readonly noteClass = 'm-0 px-2 py-1 text-xs text-fg-muted';

  /** Whether the field was used: the users, loads and capacity are not read before. */
  protected readonly asked = signal(false);
  protected readonly open = signal(false);
  /** The highlighted entry's index; -1 for none. */
  protected readonly active = signal(-1);
  /** What was typed since the list opened; null while nothing was. */
  private readonly query = signal<string | null>(null);
  protected readonly wanted = computed(() => (this.query() ?? '').trim().toLowerCase());

  protected readonly subjects = qitsResource(USER_SUBJECTS, () =>
    this.browser && this.asked() ? {} : undefined,
  );
  /** Open item counts per holder across all projects and the worker limit (qits-5414). */
  private readonly loads = qitsResource(WORK_LOADS, () =>
    this.browser && this.asked() ? {} : undefined,
  );
  /** Room for a new worker (`grantable`, qits-5414). */
  private readonly capacity = qitsResource(WORKSPACE_CAPACITY, () =>
    this.browser && this.asked() ? {} : undefined,
  );
  // The shell's read, which the data-mark rule cannot trace: its marks are plain attributes.
  private readonly agentsRead = inject(ActiveAgents).resource;
  protected readonly agentsSource = sourceMark(ACTIVE_AGENTS);
  protected readonly loadsSource = sourceMark(WORK_LOADS);
  protected readonly capacitySource = sourceMark(WORKSPACE_CAPACITY);

  private readonly allUsers = computed(() =>
    (this.subjects.hasValue() ? (this.subjects.value() ?? []) : []).filter((user) => asUser(user)),
  );
  /** The live agents of every project, from the shell's read. */
  private readonly liveAgents = computed(() =>
    (this.agentsRead.hasValue() ? (this.agentsRead.value()?.agents ?? []) : []).filter((agent) =>
      asAgent(agent),
    ),
  );
  private readonly allAgents = computed(() =>
    this.liveAgents().filter(
      (agent) => agent.kind === 'WORKER' || projectOfAgent(agent) === this.project(),
    ),
  );
  private readonly allOthers = computed(() =>
    this.liveAgents().filter(
      (agent) => agent.kind !== 'WORKER' && projectOfAgent(agent) !== this.project(),
    ),
  );

  private readonly agentLoads = computed(() => {
    if (!this.loads.hasValue()) return null;
    const counts = new Map<string, number>();
    for (const holder of this.loads.value()?.holders ?? []) {
      if (holder.assigneeType === 'AGENT' && holder.assigneeId) {
        counts.set(holder.assigneeId, holder.openItems ?? 0);
      }
    }
    return counts;
  });

  private readonly perWorker = computed(() =>
    this.loads.hasValue() ? (this.loads.value()?.perWorker ?? null) : null,
  );

  /** Open items held by `agent`: `open/limit` for workers, `open` for others; null while unknown. */
  protected loadOf(agent: { readonly agentId?: string; readonly kind?: string }): string | null {
    const counts = this.agentLoads();
    if (!counts || !agent.agentId) return null;
    const open = counts.get(agent.agentId) ?? 0;
    if (agent.kind === 'WORKER') {
      const limit = this.perWorker();
      return limit != null ? `${open}/${limit}` : `${open}`;
    }
    return `${open}`;
  }

  protected readonly users = computed(() =>
    this.allUsers().filter((user) => this.matches(user.username ?? '')),
  );
  protected readonly agents = computed(() =>
    this.allAgents().filter((agent) =>
      this.matches(`${agentHolderName(agent)} ${shownAs(agent) ?? ''}`),
    ),
  );
  protected readonly others = computed(() =>
    this.allOthers().filter((agent) =>
      this.matches(
        `${agentHolderName(agent)} ${shownAs(agent) ?? ''} ${projectOfAgent(agent) ?? ''}`,
      ),
    ),
  );

  /** Nobody comes first, but not while a name is typed: it would be the first match of an "n". */
  protected readonly offersNobody = computed(
    () => !this.wanted() || this.wanted() === NOBODY.toLowerCase(),
  );

  /** Whether the present holder has an entry of its own: no group has it. */
  protected readonly offersPresent = computed(() => {
    const present = this.present();
    if (!present || !this.matches(present.name)) return false;
    const listed = [...this.allUsers().map(asUser), ...this.liveAgents().map(asAgent)];
    return !listed.some((holder) => sameAssignee(holder, present));
  });

  /** How many entries stand above the groups. */
  protected readonly above = computed(
    () => (this.offersNobody() ? 1 : 0) + (this.offersPresent() ? 1 : 0),
  );

  /** Whether "New agent" is shown: always when nothing is typed, else when it matches (qits-5414). */
  protected readonly offersNewAgent = computed(() => this.matches(NEW_AGENT_LABEL));

  /** Why "New agent" cannot be chosen right now; null when `grantable > 0` (qits-5414). */
  protected readonly newAgentNote = computed((): 'reading' | 'failed' | 'full' | null => {
    if (this.capacity.error()) return 'failed';
    if (!this.capacity.hasValue()) return 'reading';
    return (this.capacity.value()?.grantable ?? 0) > 0 ? null : 'full';
  });

  /** Whether "New agent" is shown and can be chosen. */
  protected readonly canChooseNewAgent = computed(
    () => this.offersNewAgent() && this.newAgentNote() === null,
  );

  /** Index of "New agent" in `choices()` when it can be chosen. */
  protected readonly newAgentIndex = computed(
    () => this.above() + this.users().length + this.agents().length,
  );

  /** Index of the first entry in "Agents of other projects" in `choices()`. */
  protected readonly othersStart = computed(
    () => this.newAgentIndex() + (this.canChooseNewAgent() ? 1 : 0),
  );

  /** Whom each entry shown above the other projects' agents chooses, in the list's order. */
  private readonly near = computed((): readonly (Assignee | null)[] => [
    ...(this.offersNobody() ? [null] : []),
    ...(this.offersPresent() ? [this.present()] : []),
    ...[...this.users().map(asUser), ...this.agents().map(asAgent)].filter(
      (holder) => holder !== null,
    ),
    ...(this.canChooseNewAgent() ? [NEW_AGENT] : []),
  ]);

  /** Whom each entry of the other projects' agents chooses. */
  private readonly far = computed((): readonly (Assignee | null)[] =>
    this.others()
      .map(asAgent)
      .filter((holder) => holder !== null),
  );

  /** Whom each entry shown chooses, in the list's order: what the arrow keys move through. */
  private readonly choices = computed(() => [...this.near(), ...this.far()]);

  /** What the Users group says below its entries; null for nothing. */
  protected readonly usersNote = computed(() => {
    const error = this.subjects.error();
    if (error) return error instanceof QitsApiError && error.status === 403 ? 'refused' : 'failed';
    if (!this.subjects.hasValue()) return 'reading';
    return this.users().length ? null : 'none';
  });

  /** What the Agents group says below its entries; null for nothing. */
  protected readonly agentsNote = computed(() => {
    if (this.agentsRead.error()) return 'failed';
    if (!this.agentsRead.hasValue()) return 'reading';
    return this.agents().length ? null : 'none';
  });

  /** The field's text: what is typed, else the chosen name. */
  protected readonly text = computed(() => this.query() ?? this.value()?.name ?? '');

  protected readonly activeId = computed(() =>
    this.open() && this.active() >= 0 ? `assignee-${this.active()}` : null,
  );

  /** The notes and the refusal that describe the field while they show. */
  protected readonly notes = computed(
    () =>
      [
        this.refusal() ? 'assignee-refusal' : '',
        this.open() && this.usersNote() ? 'assignee-users-note' : '',
        this.open() && this.agentsNote() ? 'assignee-agents-note' : '',
      ]
        .filter(Boolean)
        .join(' ') || null,
  );

  protected readonly asUser = asUser;
  protected readonly asAgent = asAgent;
  protected readonly nameOf = agentHolderName;
  protected readonly shownAs = shownAs;
  protected readonly projectOf = projectOfAgent;

  protected agentMark(agent: { readonly agentId?: string }) {
    return itemMark('agentId', agent.agentId);
  }

  protected chosen(holder: Assignee | null): boolean {
    return sameAssignee(holder, this.value());
  }

  /** A press on the closed field opens the list, the chosen name selected so typing replaces it. */
  protected pressed(): void {
    if (this.open()) return;
    this.show();
    this.field().nativeElement.select();
  }

  private show(): void {
    if (this.open()) return;
    this.asked.set(true);
    if (this.subjects.error()) this.subjects.reload();
    if (this.loads.hasValue() || this.loads.error()) this.loads.reload();
    if (this.capacity.hasValue() || this.capacity.error()) this.capacity.reload();
    this.agentsRead.reload();
    this.open.set(true);
    this.reveal('assignee-list');
  }

  protected typed(event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.show();
    this.query.set(text);
    this.active.set(-1);
  }

  protected key(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        this.show();
        const count = this.choices().length;
        if (!count) return;
        const down = event.key === 'ArrowDown';
        this.active.update((i) =>
          down ? (i + 1) % count : i <= 0 ? count - 1 : Math.min(i, count) - 1,
        );
        this.reveal(`assignee-${this.active()}`);
        return;
      }
      case 'Enter': {
        if (!this.open()) return;
        event.preventDefault();
        const holder = this.entered();
        if (holder !== undefined) this.choose(holder);
        else if (this.query() === null) this.close();
        return;
      }
      case 'Escape':
        if (!this.open()) return;
        event.preventDefault();
        this.close();
        return;
    }
  }

  protected choose(holder: Assignee | null): void {
    this.value.set(holder);
    this.close();
  }

  /**
   * Whom Enter chooses: the highlighted entry; else, once something is typed, who has the name typed
   * whole, or the first match when nobody has. Undefined for none.
   */
  private entered(): Assignee | null | undefined {
    if (this.active() >= 0) return this.choices()[this.active()];
    if (this.query() === null) return undefined;
    const meant = this.meant();
    return meant.length > 1 ? undefined : [...meant, ...this.choices()][0];
  }

  /** Who has the name typed whole; the agents of other projects only when nobody else has it. */
  private meant(): readonly (Assignee | null)[] {
    const named = (holders: readonly (Assignee | null)[]) =>
      holders.filter((holder) => (holder?.name ?? NOBODY).toLowerCase() === this.wanted());
    const near = named(this.near());
    return near.length ? near : named(this.far());
  }

  /** The field lost the focus: a whole name typed, or an emptied field, is a choice. */
  protected leave(): void {
    if (this.query() !== null) {
      const meant = this.wanted() ? this.meant() : [null];
      if (meant.length === 1) {
        this.choose(meant[0]);
        return;
      }
    }
    this.close();
  }

  private close(): void {
    this.open.set(false);
    this.query.set(null);
    this.active.set(-1);
    // The text may be the same signal value as before the typing, so it is written here.
    this.field().nativeElement.value = this.text();
  }

  private matches(name: string): boolean {
    return name.toLowerCase().includes(this.wanted());
  }

  /** Scrolls the element with `id` into view once it is drawn. */
  private reveal(id: string): void {
    setTimeout(() =>
      this.host.nativeElement.querySelector(`#${id}`)?.scrollIntoView?.({ block: 'nearest' }),
    );
  }
}

function asUser(user: { readonly subject?: string; readonly username?: string }) {
  return asAssignee('USER', { id: user.subject, name: user.username });
}

function asAgent(agent: {
  readonly agentId?: string;
  readonly name?: string | null;
  readonly entityId?: string | null;
}) {
  return asAssignee('AGENT', { id: agent.agentId, name: agentHolderName(agent) });
}

/** The display name of an agent, where it is not its name. */
function shownAs(agent: {
  readonly displayName?: string | null;
  readonly name?: string | null;
}): string | null | undefined {
  return identifierOf(agent) && agent.displayName;
}
