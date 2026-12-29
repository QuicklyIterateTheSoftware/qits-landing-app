import {
  assertInInjectionContext,
  computed,
  DestroyRef,
  effect,
  inject,
  untracked,
  type Signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, switchMap } from 'rxjs';
import { PageVisibility } from '$core/events/page-visibility';
import { onMissedOrMoved } from '$core/events/live-changes';
import type { Followed } from '$core/events/live-subjects';
import { projectQuery, type ProjectSet } from '$core/projects/project-scope';
import { owedReload, type Reloadable } from '$core/resources/owed-reload';
import { RELEASE_REQUEST_PLACES } from './release-places.operations';
import type { ReleasePlace } from './release-places.consumes';
import type { ProjectLive } from './release-live';

/** The most requests one read of the places names. */
export const PLACES_AT_ONCE = 200;

/** A row of a list of requests, as far as its place goes. */
export interface PlacedRow {
  readonly qualifiedId?: string;
  readonly queue?: { readonly group?: string; readonly position?: number | null } | null;
}

/** The groups in the order the lists have them. */
const GROUPS = ['RUNNING', 'NEXT', 'WAITING', 'STOPPED', 'FINISHED'];
const rank = (row: PlacedRow) => {
  const at = GROUPS.indexOf(row.queue?.group ?? '');
  return at < 0 ? GROUPS.length : at;
};

/**
 * `rows` with the places read, in the order qits-release lists them: by group, the next ones by
 * their position, and otherwise as they were. A list from before the queue keeps its order.
 */
export function withPlaces<R extends PlacedRow>(
  rows: readonly R[],
  places: readonly ReleasePlace[],
): R[] {
  const byId = new Map(places.map((place) => [place.qualifiedId, place]));
  return rows
    .map((row): R => {
      const place = byId.get(row.qualifiedId ?? '');
      return place ? ({ ...row, queue: place.queue, placement: place.placement } as R) : row;
    })
    .sort(
      (one, other) =>
        rank(one) - rank(other) ||
        (one.queue?.group === 'NEXT'
          ? (one.queue.position ?? Infinity) - (other.queue?.position ?? Infinity) || 0
          : 0),
    );
}

/** A list of release requests whose places {@link followPlaces} keeps. */
export interface PlacedList<R extends PlacedRow> {
  /** The projects the list was read with (none named: all): a place counts among theirs. */
  readonly projects: () => ProjectSet | undefined;
  readonly resource: Reloadable;
  /** The rows of the answer on show; undefined before one. */
  readonly rows: () => readonly R[] | undefined;
  /** Shows `rows` in place of the answer's. */
  readonly put: (rows: R[]) => void;
  /** Whether somebody looks at the places now; until then what changed is kept, not read. */
  readonly shown?: () => boolean;
  /** Whether a request that is not on the list makes it be read again. */
  readonly takesNew?: boolean;
}

/**
 * Keeps a list of release requests by its projects' live stream (qits-5566): of the requests the
 * stream names it reads the places alone, one read at a time and none in a hidden tab, and puts
 * them on the rows. The list itself is read again when a request is new to it (`takesNew`), when
 * one of its requests ended, and after the stream was away. Its state moves come by event.
 */
export function followPlaces<R extends PlacedRow>(
  followed: Signal<Followed<ProjectLive> | undefined>,
  list: PlacedList<R>,
): void {
  assertInInjectionContext(followPlaces);
  const page = inject(PageVisibility);
  const reload = owedReload(list.resource);
  const shown = list.shown ?? (() => true);
  const isLive = computed(() => followed()?.mode() === 'live');
  let changed = new Set<string>();
  let reading = false;
  let destroyed = false;
  inject(DestroyRef).onDestroy(() => (destroyed = true));

  const read = async (): Promise<void> => {
    if (reading || destroyed) return;
    const subject = untracked(followed);
    const projects = untracked(list.projects);
    const rows = untracked(list.rows);
    // A read on its way is waited for: showing places meanwhile would cancel it.
    const ready = untracked(() => isLive() && shown() && !list.resource.isLoading());
    if (!projects || !rows || !changed.size || !ready || page.hidden()) return;
    const listed = new Set(rows.map((row) => row.qualifiedId));
    const isNew = [...changed].some((id) => !listed.has(id));
    const ids = [...changed].filter((id) => listed.has(id)).slice(0, PLACES_AT_ONCE);
    if (isNew && list.takesNew) {
      changed = new Set();
      reload();
      return;
    }
    changed = new Set([...changed].filter((id) => listed.has(id) && !ids.includes(id)));
    if (!ids.length) return;
    reading = true;
    try {
      const { data, error } = await RELEASE_REQUEST_PLACES.fetch({
        query: { ...projectQuery(projects), requests: ids.join(',') },
      });
      if (destroyed || untracked(followed) !== subject) return;
      const places = data?.requests;
      if (error !== undefined || !places) {
        // The list has the places too, and says why when it cannot be read either.
        reload();
        return;
      }
      if (untracked(() => list.resource.isLoading())) {
        ids.forEach((id) => changed.add(id));
        return;
      }
      const now = untracked(list.rows) ?? [];
      const groups = new Map(now.map((row) => [row.qualifiedId, row.queue?.group]));
      const ended = places.some(
        ({ qualifiedId, queue }) =>
          queue?.group === 'FINISHED' && groups.get(qualifiedId) !== 'FINISHED',
      );
      list.put(withPlaces(now, places));
      if (ended) reload();
    } catch {
      if (!destroyed) reload();
      return;
    } finally {
      reading = false;
    }
    void read();
  };

  toObservable(followed)
    .pipe(
      switchMap((subject) => {
        changed = new Set();
        return subject?.live.changed ?? EMPTY;
      }),
      takeUntilDestroyed(),
    )
    .subscribe((ids) => {
      ids.forEach((id) => changed.add(id));
      void read();
    });
  page.shown.pipe(takeUntilDestroyed()).subscribe(() => void read());
  effect(() => {
    if (shown() && isLive() && !list.resource.isLoading()) untracked(() => void read());
  });
  onMissedOrMoved(
    followed,
    (live) => live.readies(),
    () => {
      changed = new Set();
      reload();
    },
  );
}
