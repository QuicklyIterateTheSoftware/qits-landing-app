import { someMayBeProject } from '$core/events/project-ref';
import { isPlatformBrowser } from '@angular/common';
import {
  computed,
  DestroyRef,
  effect,
  Injector,
  inject,
  Injectable,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { qitsResource } from '@qits/angular';
import type { Subscription } from 'rxjs';
import { injectRefreshOn, REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { loadState, type ReadProgress } from '$core/resources/load-state';
import { owedReload } from '$core/resources/owed-reload';
import { SelectedProject } from '$core/projects/selected-project';
import type { LoadState } from '$ui/components/spinner/spinner';
import { PendingFinishes } from './pending-finishes';
import { PROJECT_WORK } from './project-work.operations';
import { OPEN_WORK_QUERIES } from './work-queries';
import type { WorkEntry } from './work.consumes';
import { WorkGraph, withoutHidden } from './work-tree';

/** The event qits-projects announces for every status or shape change of work entities. */
export const WORK_EVENTS = ['EntityTransitioned'];

/**
 * qits-projects' event for a new work item (qits-2976): it names the item's project as `projectId`.
 * The project's work, and so its open issues, can grow by it.
 */
export const WORK_CREATED_EVENTS = ['EntityCreated'];

/** qits-projects' event for a new comment; it names the item as `qualifiedId` (qits-1660). */
export const COMMENT_EVENTS = ['EntityCommented'];

/**
 * qits-projects' event for a need that is met now (qits-5194): it names the item that needs as
 * `qualifiedId` and its project as `projectId`. A needed release request, branch or date has no other
 * event of qits-projects.
 */
export const NEED_EVENTS = ['WorkNeedMet'];

/** qits-projects' event for a changed holder (qits-5498): it names the item's project. */
export const ASSIGNED_EVENTS = ['EntityAssigned'];

/** How long a burst of transitions waits before the work is fetched again. */
export const WORK_REFRESH_DEBOUNCE_MS = REFRESH_DEBOUNCE_MS;

/**
 * The open project's work, for the work section's pages (qits-2146, in place of `WorkStore`): root
 * `qitsResource`s over `PROJECT_WORK` (`listProjectWork`), one set of requests per project however
 * many pages, cards and lines read them, so moving between the pages fetches nothing. It reads in
 * the browser only (the server render holds no token to send), and only once something wants the
 * work (`want()`: the work pages, the work item page and its agent page); `OpenProjectWaits` reads
 * what it holds without asking for it, as it read `WorkStore`.
 *
 * What it reads (qits-5108): never the whole list (every item the project ever had, closed ones
 * included), unless a page needs the closed items. Outside the Archive it reads
 * `OPEN_WORK_QUERIES` (`work-queries.ts`), side by side: every item not yet VERIFIED
 * (`active=true`), the VERIFIED ones (Acceptance), and the DONE features and tasks an open epic
 * still shows (its epic board's rows and muted cards, its tally of verified tasks). Their entries
 * are one list ({@link loaded}), each item once. An item whose epic or feature is closed has its
 * parent outside these reads; `WorkGraph` puts it in the archive, as the closed parent would.
 * The Archive, and an item's page when none of these reads holds the item (a DONE ticket, a
 * DROPPED epic), want the closed items too (`wantClosed`): while one does, the whole list is read
 * as well, and what it answers is the work. A DROPPED task below an open epic is in neither read,
 * so outside the Archive its epic's tally counts it no more. The Archive tab's count is the
 * archived epics' and tickets', which only the whole list holds: it is shown while that is read.
 *
 * Moves write the answered status into the reads at once (`put`, `WorkMoves`), a drop the answered
 * priorities (`putPriorities`, `WorkReorders`): a local value, which also drops a read on its way,
 * so an answer that left before the move cannot undo it (qits-1223). An item whose finish waits for
 * its Undo, or is being sent, is left out of {@link entries} (`PendingFinishes.hidden`), and so is
 * everything below it (`withoutHidden`): it has left its list already.
 *
 * Staleness (qits-1270): `followTransitions(destroy)`, while a page following it lives:
 * `EntityTransitioned` whose `entities[].projectId` names the open project → the work (each read's
 * `reload()`), at most once a second, and once more after a read still on its way (as
 * `WorkStore.refresh` queued one, qits-1684); in a hidden tab, once it is shown again
 * (`refreshOn`, qits-5108). Not the resources' own `refreshOn`: the resources are the app's
 * (`OpenProjectWaits` reads them from the menus), and their events are wanted only while a follower
 * lives. Its needs (epic qits-1899) are met or not by the needed item's status, which moves by
 * the same event, so the "needs" badges follow it, also when it names a needed item of another
 * project (qits-5428); a needed release request, branch or date by
 * `WorkNeedMet` (qits-5194). A work item created is `EntityCreated`
 * (qits-2976), and a changed holder `EntityAssigned` (qits-5498), followed the same way. qits-projects sends no event for a work item edited (its
 * needs included), deleted, reshaped or blocked: those reach the lists on the next read (`reload()`
 * after the page's own write). The shell no longer follows it: the desk icon's badge reads the
 * open issues alone (`shell.layout.ts`, qits-5108), so a page that shows no work reads none.
 */
@Injectable({ providedIn: 'root' })
export class SelectedWork {
  private readonly selected = inject(SelectedProject);
  private readonly pending = inject(PendingFinishes);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly refreshOn = injectRefreshOn();
  private readonly injector = inject(Injector);
  private readonly wanted = signal(false);
  private readonly root = inject(DestroyRef);

  /** The one subscription `followTransitions` holds, and how many still follow through it. */
  private following: Subscription | undefined;
  private followers = 0;

  /** How many pages want the closed items too (`wantClosed`). */
  private readonly closedHolders = signal(0);

  /** Whether a page wants the closed items too: the Archive, a closed item's page. */
  readonly closedWanted = computed(() => this.closedHolders() > 0);

  /** The open project's slug, once the work is wanted, in the browser only: the reads wait for it. */
  readonly projectId = computed(() =>
    this.browser && this.wanted() ? this.selected.project()?.slug : undefined,
  );

  /** The open project's work outside the Archive: one read per `OPEN_WORK_QUERIES` entry. */
  readonly openReads = OPEN_WORK_QUERIES.map((query) =>
    qitsResource(PROJECT_WORK, () => {
      const project = this.projectId();
      return project ? { path: { project }, query } : undefined;
    }),
  );

  /** The open project's whole work, closed items included: read while `closedWanted`. */
  readonly wholeRead = qitsResource(PROJECT_WORK, () => {
    const project = this.projectId();
    return project && this.closedWanted() ? { path: { project } } : undefined;
  });

  /** Every read the work is made of now. */
  private readonly reads = computed(() =>
    this.closedWanted() ? [...this.openReads, this.wholeRead] : this.openReads,
  );

  /**
   * The work as read, or none: what `OpenProjectWaits` matches a wait's item in. The whole list
   * once it answered while wanted; else the open reads' entries, each item once (the first read
   * that holds it), once every one of them answered.
   */
  readonly loaded = computed((): readonly WorkEntry[] => {
    if (this.closedWanted() && this.wholeRead.hasValue()) {
      return this.wholeRead.value()?.entities ?? [];
    }
    if (!this.openReads.every((read) => read.hasValue())) return [];
    return eachOnce(this.openReads.map((read) => read.value()?.entities ?? []));
  });

  /** The open project's work entities without the finishes waiting or sent; empty until read. */
  readonly entries = computed(() => withoutHidden(this.loaded(), this.pending.hidden()));

  /**
   * The entry of the item with the qualified id `qualifiedId` (an agent's `entityId`), as read;
   * none while the work is not read or does not hold it. An agent's line reads its needs here.
   */
  entryOf(qualifiedId: string | null | undefined): WorkEntry | undefined {
    const id = qualifiedId?.trim();
    return id ? this.loaded().find((e) => e.qualifiedId === id) : undefined;
  }

  /** The open project's work as a tree: phases, columns and spans (`work-tree.ts`). */
  readonly graph = computed(() => new WorkGraph(this.entries()));

  /** Whether the work holds the closed epics and tickets: the whole list answered (`wantClosed`). */
  readonly holdsClosed = computed(() => this.closedWanted() && this.wholeRead.hasValue());

  /** Loading until the project is known and its work answered; an error if either failed. */
  readonly state = computed((): LoadState => {
    const list = this.selected.listState();
    if (list === 'error') return 'error';
    const work = this.closedWanted() ? loadState(this.wholeRead) : loadStateOfAll(this.openReads);
    if (work !== 'loading') return work;
    if (list === 'loaded' && !this.selected.project()) return 'error';
    return 'loading';
  });

  /** Reads the open project's work from now on (the work pages call it as they open). */
  want(): void {
    this.wanted.set(true);
  }

  /**
   * Wants the closed items too while `destroy` lives (the Archive; a page of an item the open reads
   * do not hold): the whole list is read besides the open reads, and is the work once it answered.
   */
  wantClosed(destroy: DestroyRef): void {
    this.want();
    this.closedHolders.update((n) => n + 1);
    destroy.onDestroy(() => this.closedHolders.update((n) => n - 1));
  }

  /**
   * Wants the closed items too, while `destroy` lives, once the open reads answered without the
   * item `holds` looks for (`holds()` false): the page of a DONE ticket or a DROPPED epic, which
   * only the whole list holds. Called in an injection context; once, per page.
   */
  wantClosedWhenMissing(holds: () => boolean, destroy: DestroyRef): void {
    let asked = false;
    const watch = effect(
      () => {
        if (asked || this.closedWanted() || this.state() !== 'loaded' || holds()) return;
        asked = true;
        untracked(() => this.wantClosed(destroy));
      },
      { injector: this.injector },
    );
    destroy.onDestroy(() => watch.destroy());
  }

  /** Each read's reload; a read on its way gets one more after it (qits-1684). */
  private readonly reloads = [...this.openReads, this.wholeRead].map((read) => ({
    read,
    reload: owedReload(read),
  }));

  /** Reads the work again, every read it is made of now; a read on its way gets one more after it. */
  reload(): void {
    const reads = untracked(this.reads);
    for (const { read, reload } of this.reloads) if (reads.includes(read)) reload();
  }

  /**
   * Reads the work again and settles once that read has answered (or failed): the create form waits
   * for it before it opens the new item's page, as it awaited `WorkStore.refresh`. Work nobody
   * wanted yet is read now (`want`), as `WorkStore.refresh` read it.
   */
  refreshed(): Promise<void> {
    const read = untracked(this.wanted);
    this.want();
    if (!this.browser || !untracked(this.selected.project)) return Promise.resolve();
    // Wanted only now, the first read is the read again.
    if (read) this.reload();
    return new Promise((resolve) => {
      const watch = effect(
        () => {
          const reads = this.reads();
          if (reads.some((read) => read.status() === 'idle' || read.isLoading())) return;
          watch.destroy();
          resolve();
        },
        { injector: this.injector },
      );
    });
  }

  /**
   * Keeps the open project's work current while `destroy` lives: on `EntityTransitioned` naming
   * the open project in one of its `entities[]`, or `EntityCreated` (qits-2976) or `WorkNeedMet`
   * (qits-5194) naming it itself, or one naming an item that the work needs (it may be of another
   * project, qits-5428), the work is read again, at most once a second. Nothing else of the
   * payload is relied on: the read is what tells which items moved or arrived. However many follow
   * (a work page while it shows, an agent page), one subscription reads again, held while any
   * follower lives. A hidden tab reads again once it is shown (`refreshOn`, qits-5108).
   */
  followTransitions(destroy: DestroyRef): void {
    this.want();
    this.followers++;
    this.following ??= this.refreshOn(
      {
        names: [...WORK_EVENTS, ...WORK_CREATED_EVENTS, ...NEED_EVENTS, ...ASSIGNED_EVENTS],
        debounceMs: WORK_REFRESH_DEBOUNCE_MS,
        when: (_, ids) => {
          return (
            someMayBeProject(ids.projects, this.selected.project()?.slug) ||
            this.needsOneOf(ids.qualifiedIds)
          );
        },
        refresh: () => this.reload(),
      },
      this.root,
    );
    destroy.onDestroy(() => {
      if (--this.followers > 0) return;
      this.following?.unsubscribe();
      this.following = undefined;
    });
  }

  /** Whether an item of the work needs one of the items `qualifiedIds`. */
  private needsOneOf(qualifiedIds: readonly string[]): boolean {
    return untracked(this.loaded).some((entry) =>
      entry.needs?.some((need) => !!need.qualifiedId && qualifiedIds.includes(need.qualifiedId)),
    );
  }

  /**
   * Writes `status` into the entry with the qualified id `qualifiedId`, as a move answered it: into every read that
   * answered, each a local value now, so a read of any of them on its way is dropped (qits-1223).
   */
  put(qualifiedId: string, status: string): void {
    for (const read of this.everyRead()) {
      if (!read.hasValue()) continue;
      read.update(
        (work) =>
          work && {
            ...work,
            entities: work.entities?.map((e) =>
              e.qualifiedId === qualifiedId ? { ...e, status } : e,
            ),
          },
      );
    }
  }

  /** Writes each item's answered priority into its entry, found by qualified id (qits-753). */
  putPriorities(
    items: readonly { readonly qualifiedId?: string; readonly priority?: number }[],
  ): void {
    const priorities = new Map(
      items.flatMap((item) => (item.qualifiedId ? [[item.qualifiedId, item.priority]] : [])),
    );
    if (!priorities.size) return;
    for (const read of this.everyRead()) {
      if (!read.hasValue()) continue;
      read.update(
        (work) =>
          work && {
            ...work,
            entities: work.entities?.map((e) =>
              e.qualifiedId && priorities.has(e.qualifiedId)
                ? { ...e, priority: priorities.get(e.qualifiedId) ?? 0 }
                : e,
            ),
          },
      );
    }
  }

  /** Every read, the idle ones included. */
  private everyRead() {
    return [...this.openReads, this.wholeRead];
  }
}

/** The entries of `lists`, in their order, each item (by qualified id) once: the first list's that holds it. */
function eachOnce(lists: readonly (readonly WorkEntry[])[]): readonly WorkEntry[] {
  if (lists.length === 1) return lists[0];
  const seen = new Set<string>();
  const out: WorkEntry[] = [];
  for (const list of lists) {
    for (const entry of list) {
      if (entry.qualifiedId) {
        if (seen.has(entry.qualifiedId)) continue;
        seen.add(entry.qualifiedId);
      }
      out.push(entry);
    }
  }
  return out;
}

/** Failed when one read failed, loaded once every read answered, else loading. */
function loadStateOfAll(reads: readonly ReadProgress[]): LoadState {
  const states = reads.map(loadState);
  if (states.includes('error')) return 'error';
  return states.every((state) => state === 'loaded') ? 'loaded' : 'loading';
}
