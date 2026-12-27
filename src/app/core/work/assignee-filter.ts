import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { injectRefreshOn } from '$core/events/refresh-on';
import { owedReload } from '$core/resources/owed-reload';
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
  /** qits-projects says that this user or agent is gone (`listOrphanedWork`). */
  readonly orphaned: boolean;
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
 * Every holder of the entries once, by name, those that are gone last. `orphaned` are the
 * qualified ids of the items whose holder is gone.
 */
export function holdersOf(
  entries: readonly WorkEntry[],
  orphaned: ReadonlySet<string>,
  keyOf = holderKeys(entries),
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
  return [...holders.values()].sort(
    (a, b) => Number(a.orphaned) - Number(b.orphaned) || a.name.localeCompare(b.name),
  );
}

/**
 * The work pages' filter by holder (qits-5498): any number of holders, and the work nobody holds
 * (qits-5519); nothing chosen keeps everything. One selection for all tabs, kept while a person moves
 * between them, and empty in another project. The pages draw {@link graph}, the open
 * project's work (`SelectedWork`) without what the choice leaves out; an item's own page and the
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
  private readonly refreshOn = injectRefreshOn();
  /** Whether an open page offers the filter: who is gone is read only then. */
  private readonly offered = signal<() => boolean>(() => false);

  private readonly orphans = qitsResource(ORPHANED_WORK, () => {
    const project = this.offered()() ? this.work.projectId() : undefined;
    return project ? { path: { project } } : undefined;
  });
  private readonly reload = owedReload(this.orphans);

  /** What was chosen, in which project. */
  private readonly chosen = signal<{
    readonly project: string | undefined;
    readonly holders: readonly WorkHolder[];
  }>({ project: undefined, holders: [] });
  private readonly current = computed((): readonly WorkHolder[] => {
    const { project, holders } = this.chosen();
    if (project !== this.work.projectId()) return [];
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
    return this.current().map((holder) => listed.get(holder.key) ?? { ...holder, orphaned: false });
  });

  /** The open project's work that the choices keep. */
  readonly graph = computed(() =>
    this.choices().size
      ? new WorkGraph(assignedTo(this.work.entries(), this.choices(), this.keyOf()))
      : this.work.graph(),
  );

  /** The holders of `entries`, some of the work read. */
  holdersAmong(entries: readonly WorkEntry[]): readonly WorkHolder[] {
    return holdersOf(entries, this.orphaned(), this.keyOf());
  }

  /** Chooses `holder` (or {@link NOBODY}) too, or no longer. */
  toggle(holder: WorkHolder): void {
    const current = this.current();
    this.chosen.set({
      project: this.work.projectId(),
      holders: this.choices().has(holder.key)
        ? current.filter((one) => one.key !== holder.key)
        : [...current, holder],
    });
  }

  /** Chooses nothing: everything shows. */
  clear(): void {
    this.chosen.set({ project: undefined, holders: [] });
  }

  /** Reads who is gone, and keeps it current, while `destroy` lives and `offered` holds. */
  follow(destroy: DestroyRef, offered: () => boolean): void {
    this.offered.set(offered);
    destroy.onDestroy(() => {
      if (this.offered() === offered) this.offered.set(() => false);
    });
    this.refreshOn(
      {
        names: ORPHANED_WORK_EVENTS,
        when: (event) => offered() && changesOrphanedWork(event, this.work.projectId()),
        refresh: () => this.reload(),
      },
      destroy,
    );
  }
}
