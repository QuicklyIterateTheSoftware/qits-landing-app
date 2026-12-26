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
import { SelectedProject } from '$core/projects/selected-project';
import { agentHolderName, asAssignee, sameAssignee, type Assignee } from '$core/work/assignees';
import { projectOfItem } from '$core/work/work-ids';
import { LIST_PROJECT_ACTIVE_AGENTS, REFERABLE_AGENTS } from '$core/workspaces/agents.operations';
import { ProjectActiveAgents } from '$core/workspaces/project-active-agents';

/** What the list calls no holder. */
const NOBODY = 'Nobody';

/**
 * Who holds an epic or a ticket, chosen and not typed (qits-5034): nobody, a user (qits-idp's
 * accounts, `USER_SUBJECTS`, `list-assignable-users`), a live agent of the open project
 * (`ProjectActiveAgents`) or one of another project (`REFERABLE_AGENTS`, `list-assignable-agents`,
 * qits-5428), in three groups. An agent is called by its name, a dispatched one by its item's
 * qualified id; one of another project shows its project too. No id is ever shown.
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
 * The users and the other projects' agents are read when the field is first focused, in the browser
 * only; the users again on opening after a failed read, the agents on each opening. Only qits:admin
 * may list the users. The open project's agents are the shell's read. A list that cannot be read
 * says so in its group; the others are still offered.
 *
 * Staleness (qits-1270): the open project's agents as `ProjectActiveAgents` follows them; the other
 * projects' on the next opening; no event tells of an account.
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
              [class]="option"
              [class.bg-surface-active]="above() + users().length + i === active()"
              [attr.aria-selected]="chosen(asAgent(agent))"
              [attr.data-qits-item]="agentMark(agent)"
              data-qits-derived="name entityId"
              (click)="choose(asAgent(agent))"
            >
              {{ nameOf(agent) }}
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
        </div>
        @if (others().length || othersNote()) {
          <div role="group" aria-label="Agents of other projects" [qitsEntityList]="everyAgent">
            <p role="presentation" [class]="heading">Agents of other projects</p>
            @for (agent of others(); track agent.agentId; let i = $index) {
              <div
                role="option"
                data-qits-state="assignee"
                [id]="'assignee-' + (above() + users().length + agents().length + i)"
                [class]="option"
                [class.bg-surface-active]="
                  above() + users().length + agents().length + i === active()
                "
                [attr.aria-selected]="chosen(asAgent(agent))"
                [qitsEntity]="agent"
                entityKey="agentId"
                [fieldOf]="agent"
                [qitsField]="{ derived: ['name', 'entityId', 'projectSlug'] }"
                (click)="choose(asAgent(agent))"
              >
                {{ nameOf(agent) }}
                <span class="text-xs text-fg-muted">{{ projectOf(agent) }}</span>
              </div>
            }
            @if (othersNote(); as note) {
              <p id="assignee-others-note" role="presentation" [class]="noteClass">
                @switch (note) {
                  @case ('failed') {
                    The agents of other projects could not be read.
                  }
                  @case ('reading') {
                    Reading the agents of other projects…
                  }
                }
              </p>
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
  private readonly selected = inject(SelectedProject);

  /** Who is chosen; null for nobody. */
  readonly value = model.required<Assignee | null>();
  /** Who holds the item now, as it was read; null for nobody, or for a new item. */
  readonly present = input<Assignee | null>(null);
  /** Why the service refused the chosen holder, in its words. */
  readonly refusal = input<string | null>(null);

  protected readonly nobody = NOBODY;
  protected readonly option =
    'cursor-pointer truncate rounded px-2 py-1 text-sm text-fg-soft hover:bg-surface-muted aria-selected:font-semibold aria-selected:text-fg';
  protected readonly heading = 'm-0 px-2 pt-2 pb-1 text-xs font-semibold text-fg-muted';
  protected readonly noteClass = 'm-0 px-2 py-1 text-xs text-fg-muted';

  /** Whether the field was used: the users and the other projects' agents are not read before. */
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
  // The shell's read, which the data-mark rule cannot trace: its marks are plain attributes.
  private readonly agentsRead = inject(ProjectActiveAgents).resource;
  protected readonly agentsSource = sourceMark(LIST_PROJECT_ACTIVE_AGENTS);
  protected readonly everyAgent = qitsResource(REFERABLE_AGENTS, () =>
    this.browser && this.asked() ? { query: { state: 'ACTIVE' as const } } : undefined,
  );

  private readonly allUsers = computed(() =>
    (this.subjects.hasValue() ? (this.subjects.value() ?? []) : []).filter((user) => asUser(user)),
  );
  private readonly allAgents = computed(() =>
    (this.agentsRead.hasValue() ? (this.agentsRead.value()?.agents ?? []) : []).filter((agent) =>
      asAgent(agent),
    ),
  );

  /** The live agents of the other projects. */
  private readonly allOthers = computed(() => {
    const own = new Set(this.allAgents().map((agent) => agent.agentId));
    return (this.everyAgent.hasValue() ? (this.everyAgent.value()?.agents ?? []) : []).filter(
      (agent) =>
        asAgent(agent) && !own.has(agent.agentId) && projectOf(agent) !== this.selected.slug(),
    );
  });

  protected readonly users = computed(() =>
    this.allUsers().filter((user) => this.matches(user.username ?? '')),
  );
  protected readonly agents = computed(() =>
    this.allAgents().filter((agent) => this.matches(agentHolderName(agent))),
  );
  protected readonly others = computed(() =>
    this.allOthers().filter((agent) =>
      this.matches(`${agentHolderName(agent)} ${projectOf(agent) ?? ''}`),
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
    const listed = [
      ...this.allUsers().map(asUser),
      ...[...this.allAgents(), ...this.allOthers()].map(asAgent),
    ];
    return !listed.some((holder) => sameAssignee(holder, present));
  });

  /** How many entries stand above the groups. */
  protected readonly above = computed(
    () => (this.offersNobody() ? 1 : 0) + (this.offersPresent() ? 1 : 0),
  );

  /** Whom each entry shown above the other projects' agents chooses, in the list's order. */
  private readonly near = computed((): readonly (Assignee | null)[] => [
    ...(this.offersNobody() ? [null] : []),
    ...(this.offersPresent() ? [this.present()] : []),
    ...[...this.users().map(asUser), ...this.agents().map(asAgent)].filter(
      (holder) => holder !== null,
    ),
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

  /** What the group of the other projects' agents says below its entries; null for nothing. */
  protected readonly othersNote = computed(() => {
    if (this.everyAgent.error()) return 'failed';
    return this.everyAgent.hasValue() ? null : 'reading';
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
        this.open() && this.othersNote() ? 'assignee-others-note' : '',
      ]
        .filter(Boolean)
        .join(' ') || null,
  );

  protected readonly asUser = asUser;
  protected readonly asAgent = asAgent;
  protected readonly nameOf = agentHolderName;
  protected readonly projectOf = projectOf;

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
    this.agentsRead.reload();
    if (this.everyAgent.error() || this.everyAgent.hasValue()) this.everyAgent.reload();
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

/** An agent's project: a dispatched one is of its item's. */
function projectOf(agent: {
  readonly projectSlug?: string;
  readonly entityId?: string | null;
}): string | undefined {
  return agent.projectSlug || projectOfItem(agent.entityId);
}
