import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  inject,
  Injector,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { PageVisibility } from './page-visibility';

/**
 * How often a running CI run is read again for its live step's output (qits-2321).
 */
export const RUNNING_RUN_POLL_MS = 10_000;

/** What {@link pollWhile} reads again, and while when. */
export interface PollWhileOptions {
  /** Whether there is something only a read can bring (a signal read: the poll follows it). */
  readonly active: () => boolean;
  /** Between two reads. */
  readonly everyMs: number;
  /** Reads again. */
  readonly refresh: () => void;
}

/**
 * The one poll the staleness rule (qits-1270) allows, for what no domain event announces: a
 * platform-wide sign-in flow, which moves on with no event (`harness-sign-in-control.ts`; it was a qits-ci run's
 * live output until qits-ci was retired), and what the public ingress does (`public-edge-read.ts`,
 * qits-5261), and the memory, CPU and storage of the nodes, which their agents send every 15 s
 * (`node-resources-read.ts`, qits-5331), and how many tests a running release step ran so far
 * (`core/release/live-step-tests.ts`, qits-5228), and the passes of the queue of work with what holds a
 * worker that ends (`work-workers.page.ts`, qits-5552), and what qits-5566 took off the events as
 * measurement or progress: the use of the targets (`nodes-menu.ts`) and the steps of a running
 * process run (`orchestrator-process.page.ts`) and what a target's release preparer runs
 * (`target-preparer.ts`), and the leases as they are granted and run (`TARGETS_POLL_MS`), and the
 * services in the Docker swarms of the nodes with the orphans (`pollServices`, qits-5769), as
 * nodes-control announces neither, and a service's move to another node while there is no live stream to
 * tell of its steps (`service-move.ts`, qits-5941). So while `active()` holds AND the document is visible,
 * `refresh` runs every `everyMs`; it stops as soon as either ends (a finished flow, a hidden tab)
 * and starts again when both hold. Everything an event does announce still follows the event
 * (`refreshOn`), never this.
 *
 * Called in an injection context (a component's field or constructor); stops with `destroy`, the
 * injection context's `DestroyRef` when not given. On the server it does nothing.
 */
export function pollWhile(options: PollWhileOptions, destroyRef?: DestroyRef): void {
  assertInInjectionContext(pollWhile);
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
  const document = inject(DOCUMENT);
  const destroy = destroyRef ?? inject(DestroyRef);
  const visible = signal(document.visibilityState !== 'hidden');
  const seen = () => visible.set(document.visibilityState !== 'hidden');
  document.addEventListener('visibilitychange', seen);

  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  const watching = effect(
    () => {
      const on = options.active() && visible();
      untracked(() => {
        if (!on) stop();
        else if (timer === undefined) timer = setInterval(() => options.refresh(), options.everyMs);
      });
    },
    { injector: inject(Injector) },
  );
  destroy.onDestroy(() => {
    watching.destroy();
    stop();
    document.removeEventListener('visibilitychange', seen);
  });
}

/** A read {@link pollRead} makes again. */
export interface PolledRead {
  hasValue(): boolean;
  isLoading(): boolean;
  reload(): boolean;
}

/**
 * Makes `reads` again every `everyMs` while `active()` holds and the tab is shown ({@link pollWhile}),
 * and at once when the tab is shown again. Each only once it answered (a refused or failed first
 * read stays as the page says it) and never while it is on its way: a slow answer is waited for.
 */
export function pollRead(
  reads: readonly PolledRead[],
  everyMs: number,
  active: () => boolean = () => true,
): void {
  const refresh = () => {
    for (const read of reads) if (read.hasValue() && !read.isLoading()) read.reload();
  };
  pollWhile({ active, everyMs, refresh });
  inject(PageVisibility)
    .shown.pipe(takeUntilDestroyed())
    .subscribe(() => untracked(() => active() && refresh()));
}
