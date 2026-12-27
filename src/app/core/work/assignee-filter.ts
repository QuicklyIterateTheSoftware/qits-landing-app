import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { injectRefreshOn } from '$core/events/refresh-on';
import { owedReload } from '$core/resources/owed-reload';
import { changesOrphanedWork, ORPHANED_WORK_EVENTS } from './orphaned-work';
import { ORPHANED_WORK } from './orphaned-work.operations';
import { SelectedWork } from './selected-work';
import type { WorkEntry } from './work.consumes';
import { WorkGraph } from './work-tree';

/** The choice of every item, held or not. */
export const EVERYONE = '';
/** The choice of the items nobody holds. No holder's key: those start with a type or `NAME`. */
export const UNASSIGNED = 'UNASSIGNED';

/** One user or agent that holds work, as the filter offers it. */
export interface WorkHolder {
  /** Who it is: its type and id, or the name of a holder from before the ids. */
  readonly key: string;
  readonly name: string;
  /** qits-projects says that this user or agent is gone (`listOrphanedWork`). */
  readonly orphaned: boolean;
}

/** Who holds `entry` itself; {@link UNASSIGNED} for nobody. */
export function holderKey(entry: WorkEntry): string {
  const name = entry.assignee?.trim();
  if (entry.assigneeType && entry.assigneeId) {
    return `${entry.assigneeType} ${entry.assigneeId.toLowerCase()}`;
  }
  return name ? `NAME ${name}` : UNASSIGNED;
}

/**
 * The entries that `choice` ({@link EVERYONE}, {@link UNASSIGNED} or a holder's key) keeps. Only an
 * epic and a ticket have a holder: a feature or a task goes with its epic. One whose epic is not
 * among the entries (a closed one, qits-5108) is kept for everyone only.
 */
export function assignedTo(entries: readonly WorkEntry[], choice: string): readonly WorkEntry[] {
  if (choice === EVERYONE) return entries;
  const byId = new Map(entries.map((entry) => [entry.qualifiedId, entry]));
  return entries.filter((entry) => {
    let root: WorkEntry | undefined = entry;
    for (let hops = 0; root?.parentQualifiedId && hops < 16; hops++) {
      root = byId.get(root.parentQualifiedId);
    }
    return root !== undefined && holderKey(root) === choice;
  });
}

/**
 * Every holder of the entries once, by name, those that are gone last. `orphaned` are the
 * qualified ids of the items whose holder is gone.
 */
export function holdersOf(
  entries: readonly WorkEntry[],
  orphaned: ReadonlySet<string>,
): readonly WorkHolder[] {
  const holders = new Map<string, WorkHolder>();
  for (const entry of entries) {
    const key = holderKey(entry);
    // An issue is no work of these pages (`WorkGraph`).
    if (key === UNASSIGNED || entry.archetype === 'ISSUE') continue;
    const known = holders.get(key);
    holders.set(key, {
      key,
      name: known?.name || entry.assignee?.trim() || 'No name',
      orphaned: !!known?.orphaned || orphaned.has(entry.qualifiedId ?? ''),
    });
  }
  return [...holders.values()].sort(
    (a, b) => Number(a.orphaned) - Number(b.orphaned) || a.name.localeCompare(b.name),
  );
}

/**
 * The work pages' filter by holder (qits-5498): one choice for all tabs, kept while a person moves
 * between them, and back to everyone in another project. The pages draw {@link graph}, the open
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
  private readonly chosen = signal<{ project: string | undefined; holder: WorkHolder } | undefined>(
    undefined,
  );
  private readonly current = computed(() => {
    const chosen = this.chosen();
    return chosen && chosen.project === this.work.projectId() ? chosen.holder : undefined;
  });

  /** {@link EVERYONE}, {@link UNASSIGNED} or the chosen holder's key. */
  readonly choice = computed(() => this.current()?.key ?? EVERYONE);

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

  /** The holders to choose from; the chosen one stays when it holds nothing listed any more. */
  readonly holders = computed((): readonly WorkHolder[] => {
    const holders = holdersOf(this.work.entries(), this.orphaned());
    const current = this.current();
    return !current ||
      current.key === UNASSIGNED ||
      holders.some((holder) => holder.key === current.key)
      ? holders
      : [...holders, current];
  });

  /** The open project's work that the choice keeps. */
  readonly graph = computed(() =>
    this.choice() === EVERYONE
      ? this.work.graph()
      : new WorkGraph(assignedTo(this.work.entries(), this.choice())),
  );

  choose(key: string): void {
    const holder =
      key === UNASSIGNED
        ? { key, name: '', orphaned: false }
        : this.holders().find((one) => one.key === key);
    this.chosen.set(holder && { project: this.work.projectId(), holder });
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
