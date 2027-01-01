import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { injectRefreshOn } from '$core/events/refresh-on';
import { projectQuery } from '$core/projects/project-scope';
import { owedReload } from '$core/resources/owed-reload';
import { AgentNames } from '$core/workspaces/agent-names';
import { changesOrphanedWork, ORPHANED_WORK_EVENTS } from './orphaned-work';
import { ORPHANED_WORK } from './orphaned-work.operations';
import { SelectedWork } from './selected-work';
import type { WorkEntry } from './work.consumes';
import { WorkGraph } from './work-tree';

/** The choice of the items nobody holds. No holder's key: those start with a type or `NAME`. */
export const UNASSIGNED = 'UNASSIGNED';

/**
 * The agents known only by the name of their token (`tok-workspace-agent-…`), from before a holder
 * had an id. Each held an item or two and nobody can read the names, so they are one holder.
 */
const UNNAMED = 'UNNAMED';
const TOKEN_NAME = /^tok-workspace-/;

/** One user or agent that holds work, as the filter offers it. */
export interface WorkHolder {
  /** Who it is: its type and id, or the name of a holder from before the ids. */
  readonly key: string;
  readonly name: string;
  /** Resolved live display name when distinct from raw `name` (or when `name === 'No name'`). */
  readonly displayName?: string;
  /** qits-projects says that this user or agent is gone (`listAllOrphanedWork`). */
  readonly orphaned: boolean;
}

/** The visible label of `holder`: its resolved display name when present, otherwise raw `name`. */
export function holderLabel(holder: Pick<WorkHolder, 'name' | 'displayName'>): string {
  return holder.displayName?.trim() || holder.name;
}

/** Optional resolver returning a live display name for a holder (e.g. from `ActiveAgents`). */
export type HolderDisplayName = (holder: Pick<WorkHolder, 'key' | 'name'>) => string | undefined;

function resolvedDisplayName(
  holder: Pick<WorkHolder, 'key' | 'name'>,
  displayNameOf?: HolderDisplayName,
): string | undefined {
  const resolved = displayNameOf?.(holder)?.trim();
  if (!resolved) return undefined;
  return resolved !== holder.name || holder.name === 'No name' ? resolved : undefined;
}

/** Who holds `entry` itself, as it says; {@link UNASSIGNED} for nobody. */
export function holderKey(entry: WorkEntry): string {
  const name = entry.assignee?.trim();
  if (entry.assigneeType && entry.assigneeId) {
    return `${entry.assigneeType} ${entry.assigneeId.toLowerCase()}`;
  }
  if (!name) return UNASSIGNED;
  return TOKEN_NAME.test(name) ? UNNAMED : `NAME ${name}`;
}

/** The work nobody holds, as a choice. */
export const NOBODY: WorkHolder = { key: UNASSIGNED, name: 'Unassigned', orphaned: false };

/**
 * The key a holder's key stands for among `entries` (qits-5519). Work from before the ids holds a
 * name only: where exactly one holder with an id has that name, among the entries or the `chosen`
 * (whose work may be on another tab), the two are one.
 */
export function holderKeys(
  entries: readonly WorkEntry[],
  chosen: readonly WorkHolder[] = [],
): (key: string) => string {
  const byName = new Map<string, Set<string>>();
  const add = (name: string | undefined, key: string) => {
    if (name && /^(USER|AGENT) /.test(key)) {
      byName.set(name, (byName.get(name) ?? new Set()).add(key));
    }
  };
  for (const { name, key } of chosen) add(name, key);
  for (const entry of entries) add(entry.assignee?.trim(), holderKey(entry));
  return (key) => {
    const known = key.startsWith('NAME ') ? byName.get(key.slice('NAME '.length)) : undefined;
    return known?.size === 1 ? [...known][0] : key;
  };
}

/**
 * The entries that `choices` ({@link UNASSIGNED} and holders' keys) keep: those of any of them, and
 * all for none. Only an epic and a ticket have a holder: a feature or a task goes with its epic. One
 * whose epic is not among the entries (a closed one, qits-5108) is kept only when nothing is chosen.
 */
export function assignedTo(
  entries: readonly WorkEntry[],
  choices: ReadonlySet<string>,
  keyOf = holderKeys(entries),
): readonly WorkEntry[] {
  if (!choices.size) return entries;
  const byId = new Map(entries.map((entry) => [entry.qualifiedId, entry]));
  return entries.filter((entry) => {
    let root: WorkEntry | undefined = entry;
    for (let hops = 0; root?.parentQualifiedId && hops < 16; hops++) {
      root = byId.get(root.parentQualifiedId);
    }
    return root !== undefined && choices.has(keyOf(holderKey(root)));
  });
}

/**
 * Every holder of the entries once, by visible label, those that are gone last. `orphaned` are the
 * qualified ids of the items whose holder is gone.
 */
export function holdersOf(
  entries: readonly WorkEntry[],
  orphaned: ReadonlySet<string>,
  keyOf = holderKeys(entries),
  displayNameOf?: HolderDisplayName,
): readonly WorkHolder[] {
  const holders = new Map<string, WorkHolder>();
  for (const entry of entries) {
    const key = keyOf(holderKey(entry));
    // An issue is no work of these pages (`WorkGraph`).
    if (key === UNASSIGNED || entry.archetype === 'ISSUE') continue;
    const known = holders.get(key);
    holders.set(key, {
      key,
      name:
        known?.name || (key === UNNAMED ? 'Unnamed agents' : entry.assignee?.trim() || 'No name'),
      orphaned: !!known?.orphaned || orphaned.has(entry.qualifiedId ?? ''),
    });
  }
  return [...holders.values()]
    .map((holder) => {
      const displayName = resolvedDisplayName(holder, displayNameOf);
      return displayName ? { ...holder, displayName } : holder;
    })
    .sort(
      (a, b) =>
        Number(a.orphaned) - Number(b.orphaned) ||
        holderLabel(a).localeCompare(holderLabel(b)) ||
        a.name.localeCompare(b.name),
    );
}

/**
 * Every filter option among `entries` (qits-6079): {@link NOBODY} first if any non-issue entry
 * has no holder, followed by {@link holdersOf}.
 */
export function optionsOf(
  entries: readonly WorkEntry[],
  orphaned: ReadonlySet<string>,
  keyOf = holderKeys(entries),
  displayNameOf?: HolderDisplayName,
): readonly WorkHolder[] {
  const holders = holdersOf(entries, orphaned, keyOf, displayNameOf);
  const hasUnassigned = entries.some(
    (entry) => entry.archetype !== 'ISSUE' && holderKey(entry) === UNASSIGNED,
  );
  return hasUnassigned ? [NOBODY, ...holders] : holders;
}

/**
 * The work pages' filter by holder (qits-5498): any number of holders, and the work nobody holds
 * (qits-5519); nothing chosen keeps everything. One selection for all tabs, kept while a person moves
 * between them and chooses other projects (qits-5892). The pages draw {@link graph}, the
 * work read (`SelectedWork`) without what the choice leaves out; an item's own page and the
 * moves read `SelectedWork`, whatever is chosen.
 *
 * The page never decides who is gone. qits-projects does (`ORPHANED_WORK`, qits-5036): it asks
 * qits-idp for the users and qits-workspaces for the agents. It answers with the items, verified
 * and closed ones left out, so a holder of such items alone is never marked. When it cannot tell (a
 * 503), nothing is marked and {@link orphansUnknown} says so.
 *
 * Staleness (qits-1270): `follow(destroy)`: `ORPHANED_WORK_EVENTS` → who is gone. The work itself,
 * `EntityAssigned` included, is `SelectedWork.followTransitions`'.
 */
@Injectable({ providedIn: 'root' })
export class AssigneeFilter {
  private readonly work = inject(SelectedWork);
  private readonly agentNames = inject(AgentNames);
  private readonly refreshOn = injectRefreshOn();
  private readonly resolveDisplayName: HolderDisplayName = (holder) => this.displayNameOf(holder);
  /** Whether an open page offers the filter: who is gone is read only then. */
  private readonly offered = signal<() => boolean>(() => false);
  /** Whether the active tab currently applies the chosen filter (hidden when <= 1 option). */
  private readonly active = signal<() => boolean>(() => true);

  private readonly orphans = qitsResource(ORPHANED_WORK, () => {
    const projects = this.offered()() ? this.work.projects() : undefined;
    return projects && { query: projectQuery(projects) };
  });
  private readonly reload = owedReload(this.orphans);

  /** What was chosen. It stays when other projects are chosen: a holder can work in several. */
  private readonly chosen = signal<readonly WorkHolder[]>([]);
  private readonly current = computed((): readonly WorkHolder[] => {
    const holders = this.chosen();
    const keyOf = holderKeys(this.work.entries(), holders);
    return holders.map((holder) => ({ ...holder, key: keyOf(holder.key) }));
  });
  private readonly keyOf = computed(() => holderKeys(this.work.entries(), this.current()));

  /** What is chosen: {@link UNASSIGNED} and holders' keys; empty for everything. */
  readonly choices = computed(
    (): ReadonlySet<string> => new Set(this.current().map((holder) => holder.key)),
  );

  private readonly orphaned = computed(
    (): ReadonlySet<string> =>
      new Set(
        this.orphans.hasValue()
          ? (this.orphans.value()?.entities ?? []).flatMap((item) => item.qualifiedId ?? [])
          : [],
      ),
  );

  /** It is not known who is gone: the read failed, and no earlier answer is held. */
  readonly orphansUnknown = computed(() => this.orphans.status() === 'error');

  /** The holders of all the work read. */
  private readonly listed = computed(() => this.holdersAmong(this.work.entries()));

  /** The chosen holders, as they are {@link listed}. One that holds nothing
   * listed any more is not marked: whether it is gone is not known then. */
  readonly chosenHolders = computed((): readonly WorkHolder[] => {
    const listed = new Map(this.listed().map((holder) => [holder.key, holder]));
    return this.current().map((holder) => {
      const known = listed.get(holder.key);
      if (known) return known;
      const displayName = resolvedDisplayName(holder, this.resolveDisplayName);
      return displayName
        ? { key: holder.key, name: holder.name, displayName, orphaned: false }
        : { key: holder.key, name: holder.name, orphaned: false };
    });
  });

  /** The work read that the choices keep, when the filter is active on the open tab. */
  readonly graph = computed(() =>
    this.active()() && this.choices().size
      ? new WorkGraph(assignedTo(this.work.entries(), this.choices(), this.keyOf()))
      : this.work.graph(),
  );

  /**
   * Resolves a live agent display name from in-memory `ActiveAgents` (zero HTTP calls), or
   * `undefined` for users, unassigned/unnamed placeholders, and inactive agents (qits-6147).
   */
  displayNameOf(holder: Pick<WorkHolder, 'key' | 'name'>): string | undefined {
    let resolved: string | undefined;
    if (holder.key.startsWith('AGENT ')) {
      resolved = this.agentNames.activeById(holder.key.slice('AGENT '.length))?.name?.trim();
    } else if (holder.key.startsWith('NAME ')) {
      resolved = this.agentNames
        .findActiveByName(holder.key.slice('NAME '.length))
        ?.known.name?.trim();
    }
    return resolved || undefined;
  }

  /** The holders of `entries`, some of the work read. */
  holdersAmong(entries: readonly WorkEntry[]): readonly WorkHolder[] {
    return holdersOf(entries, this.orphaned(), this.keyOf(), this.resolveDisplayName);
  }

  /** Every filter option among `entries`: {@link NOBODY} when any is unassigned, then holders. */
  optionsAmong(entries: readonly WorkEntry[]): readonly WorkHolder[] {
    return optionsOf(entries, this.orphaned(), this.keyOf(), this.resolveDisplayName);
  }

  /** Chooses `holder` (or {@link NOBODY}) too, or no longer. */
  toggle(holder: WorkHolder): void {
    const current = this.current();
    this.chosen.set(
      this.choices().has(holder.key)
        ? current.filter((one) => one.key !== holder.key)
        : [...current, holder],
    );
  }

  /** Chooses nothing: everything shows. */
  clear(): void {
    this.chosen.set([]);
  }

  /**
   * Reads who is gone, and keeps it current, while `destroy` lives and `offered` holds; applies
   * the chosen filter to {@link graph} only while `active` holds (qits-6079).
   */
  follow(destroy: DestroyRef, offered: () => boolean, active: () => boolean = () => true): void {
    this.offered.set(offered);
    this.active.set(active);
    destroy.onDestroy(() => {
      if (this.offered() === offered) this.offered.set(() => false);
      if (this.active() === active) this.active.set(() => true);
    });
    this.refreshOn(
      {
        names: ORPHANED_WORK_EVENTS,
        when: (event) => offered() && changesOrphanedWork(event, this.work.projects()),
        refresh: () => this.reload(),
      },
      destroy,
    );
  }
}
