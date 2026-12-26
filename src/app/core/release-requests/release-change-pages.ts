import { computed, effect, inject, Injector, signal, untracked, type Signal } from '@angular/core';
import type { QitsResourceRef } from '@qits/angular';
import { ResourceFamily } from '$core/resources/resource-family';
import type { ChangedFile, ReleaseChanges } from './changes.consumes';
import { RELEASE_CHANGES } from './changes.operations';
import type { ReleaseAddress } from './release-request-writes';

/** How often a list that moved while it was read is started again by itself. */
const RESTARTS = 3;

/** The pages read so far after the first, and what comes next. */
interface Walk {
  readonly files: readonly ChangedFile[];
  /** The next page: where it starts, and the key its read is kept under. */
  readonly next?: { readonly key: string; readonly offset: number; readonly failed: boolean };
  /** A page is of another list than the first one: the request folded again, or main moved. */
  readonly moved?: boolean;
}

/** The files a fold changes past the first page (qits-5227). */
export interface ReleaseChangePages {
  /** The files read so far that follow the first page's, in the service's order. */
  readonly more: Signal<readonly ChangedFile[]>;
  /** The first page is there and more are on their way. */
  readonly reading: Signal<boolean>;
  /** Files are missing and nothing is on its way to them. */
  readonly stopped: Signal<boolean>;
  /** Goes on after `stopped`. */
  readonly retry: () => void;
}

/**
 * Reads the pages after `first`, one after the other, because a page only says where the next one
 * starts. Pages belong together while `mergedSha` and `base` stay the same; a page that has others
 * drops all of them and reads the first one again, at most {@link RESTARTS} times in a row. Call it
 * in an injection context.
 */
export function releaseChangePages(
  first: QitsResourceRef<ReleaseChanges>,
  address: Signal<ReleaseAddress | undefined>,
): ReleaseChangePages {
  const pages = new ResourceFamily(RELEASE_CHANGES, inject(Injector));
  /** Counts every start, so no page of an earlier one is used again. */
  const start = signal(0);
  const restarts = signal(0);

  const walk = computed((): Walk => {
    const head = first.hasValue() ? first.value() : undefined;
    if (!head) return { files: [] };
    const files: ChangedFile[] = [];
    let page: ReleaseChanges = head;
    while (page.truncated && page.files.length) {
      const offset = head.files.length + files.length;
      const key = `${start()}#${head.mergedSha}#${head.base}#${offset}`;
      const read = pages.get(key);
      const value = read?.hasValue() ? read.value() : undefined;
      if (!value) return { files, next: { key, offset, failed: read?.status() === 'error' } };
      if (value.mergedSha !== head.mergedSha || value.base !== head.base) {
        return { files, moved: true };
      }
      files.push(...value.files);
      page = value;
    }
    return { files };
  });

  effect(() => {
    const { next, moved } = walk();
    const asked = address();
    if (first.isLoading() || !asked) return;
    untracked(() => {
      if (moved && restarts() < RESTARTS) {
        restarts.update((n) => n + 1);
        restart();
      } else if (next && !next.failed) {
        pages.read(next.key, { ...asked, query: { ...asked.query, offset: next.offset } });
      } else if (!next && !moved) {
        restarts.set(0);
      }
    });
  });

  const restart = () => {
    start.update((n) => n + 1);
    first.reload();
  };

  const stopped = computed(() => {
    const { next, moved } = walk();
    return !first.isLoading() && (!!next?.failed || (!!moved && restarts() >= RESTARTS));
  });

  return {
    more: computed(() => walk().files),
    reading: computed(() => {
      const { next, moved } = walk();
      return (!!next || !!moved) && !stopped();
    }),
    stopped,
    retry: () => {
      restarts.set(0);
      restart();
    },
  };
}
