import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  input,
  PLATFORM_ID,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { breather, FOLLOW_QUICK_MS, FOLLOW_WAIT_SECONDS, whenVisible } from '$core/events/follow';
import { isLiveStep } from '$core/release/release-steps';
import { RELEASE_STEP_LOG } from '$core/release/release-steps.operations';
import { NO_LOG, plainLog, shownLines, withPage, type StepLogState } from '$core/release/step-log';

/** The step whose log is shown: where its log is, and whether it still runs. */
export interface LoggedStep {
  readonly id?: number | null;
  readonly repoId?: string | null;
  readonly requestId?: string | null;
  readonly state?: string | null;
}

/** How close to the bottom (px) a reader counts as reading the newest lines. */
const BOTTOM_SLACK_PX = 32;

/**
 * A step's plain terminal output (qits-3953, qits-4008), read from qits-release page by page
 * (`RELEASE_STEP_LOG`, `getReleaseRequestStepLog`): from its container while the step runs
 * (`LEASE`), then the log the service kept when it ended (`STORED`). Each line shows its time of
 * day, when it carries one, and its text in colour (`shownLines`, `ansiSegments`: text in styled
 * spans, never HTML).
 *
 * It reads, one page after another, until it has the whole log as far as it exists now. While the
 * step lives it then follows it: it asks again from the last page's `next` with `wait`
 * (`FOLLOW_WAIT_SECONDS`), which the service holds until new lines are written, so lines appear as
 * the step writes them. It follows only while the page is visible (`whenVisible`); after an empty
 * answer that came back at once it pauses (`breather`). When the step ends it reads once more, and
 * once the container is gone the first STORED page takes the place of what was read live: the
 * stored log is read from its start to its end (`truncated`, `next`). A failed read says so and
 * keeps what was read; Retry goes on from there.
 *
 * Staleness (qits-1270): what the log follows is the step's own output, which no event announces;
 * its state comes from the host's `step` (which follows the step's events): a change of id reads
 * the new step's log, a live step that ended is read once more. The follow is a chain of awaited
 * reads, never a timer (`core/events/follow.ts`).
 *
 * The view keeps to the newest line unless the reader scrolled up, and keeps its lines and its
 * scroll while the host reads the step again. Once the log is whole, Download log saves it as
 * plain text.
 */
@Component({
  selector: 'app-step-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @if (log().status === 'loading' && !lines().length) {
      <p class="m-0 text-sm text-fg-soft" data-log-loading>Reading the log…</p>
    } @else {
      @if (log().cut) {
        <p class="mt-0 mb-1 text-xs text-fg-muted" data-log-cut>
          Lines were left out where marked.
        </p>
      }
      @if (lines().length) {
        <pre
          #box
          class="m-0 max-h-[32rem] overflow-auto rounded bg-surface-muted p-2 font-mono text-xs whitespace-pre-wrap text-fg"
          tabindex="0"
          aria-label="Terminal output"
          (scroll)="scrolled()"
          data-log
        >@for (line of lines(); track line.key) {@if (line.time) {<span class="text-fg-faint select-none" [attr.title]="line.at">{{ line.time + ' ' }}</span>}@for (segment of line.segments; track $index) {<span [class]="segment.classes">{{ segment.text }}</span>}{{ '
' }}}</pre>
      } @else if (log().status === 'loaded') {
        <p class="m-0 text-sm text-fg-muted" data-log-empty>
          {{ live() ? 'No lines yet.' : 'This step left no log.' }}
        </p>
      }
      <div class="mt-1 flex flex-wrap items-baseline gap-3 text-sm">
        @if (following()) {
          <span class="text-xs text-fg-muted" role="status" data-log-following
            >Following the output…</span
          >
        }
        @if (whole() && lines().length) {
          <button
            type="button"
            class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
            (click)="download()"
            data-log-download
          >
            Download log
          </button>
        }
      </div>
    }
    @if (log().status === 'error') {
      <p class="mt-1 mb-0 text-sm text-danger" role="alert" data-log-error>
        The step’s log could not be read.
        <button
          type="button"
          class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
          (click)="retry()"
        >
          Retry
        </button>
      </p>
    }
  `,
})
export class StepLog {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);

  /** The step whose log this is. */
  readonly step = input.required<LoggedStep>();

  /** What has been read of the log. */
  protected readonly log = signal<StepLogState>(NO_LOG);
  protected readonly lines = computed(() => shownLines(this.log()));
  protected readonly live = computed(() => isLiveStep(this.step().state));

  /** The whole log is read: the stored one to its end, or an ended step's container to its end. */
  protected readonly whole = computed(() => {
    const log = this.log();
    return log.status === 'loaded' && !log.truncated && (log.source === 'STORED' || !this.live());
  });

  /** It waits for the step's next lines. */
  protected readonly following = computed(() => {
    const log = this.log();
    return log.status === 'loaded' && log.source !== 'STORED' && this.live();
  });

  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  /** The reader is at the newest line: new lines keep the view there. */
  private stick = true;

  /** The step whose log is held, and its state when last seen. */
  private shown: string | undefined;
  private shownState: string | undefined;
  /** Each step's number: a read for an earlier one is dropped. */
  private generation = 0;
  /** The generation whose reads run now, if any. */
  private pumping: number | undefined;
  /** The last read was asked while the step lived: once it ended, one more read is owed. */
  private askedWhileLive = false;
  private readonly stopped = new AbortController();

  constructor() {
    effect(() => {
      const step = this.step();
      const id = step.id === null || step.id === undefined ? '' : String(step.id);
      const state = step.state ?? '';
      untracked(() => {
        if (!this.browser || !id) return;
        if (this.shown !== id) {
          this.shown = id;
          this.generation++;
          this.log.set(NO_LOG);
          this.stick = true;
          this.askedWhileLive = false;
        } else if (this.shownState !== state && this.log().status === 'error') {
          // The step moved on since a read failed: that is worth reading again.
          this.clearError();
        }
        this.shownState = state;
        // A new step, or one whose state moved: read on from where the last read ended.
        void this.pump(this.generation);
      });
    });
    afterRenderEffect({
      write: () => {
        this.lines();
        const box = this.box()?.nativeElement;
        if (box && this.stick) box.scrollTop = box.scrollHeight;
      },
    });
    inject(DestroyRef).onDestroy(() => {
      this.generation++;
      this.stopped.abort();
    });
  }

  /** The reader scrolled: it keeps to the newest line only while at the bottom. */
  protected scrolled(): void {
    const box = this.box()?.nativeElement;
    if (box) this.stick = box.scrollHeight - box.scrollTop - box.clientHeight <= BOTTOM_SLACK_PX;
  }

  /** Reads on after a failed read. */
  protected retry(): void {
    this.clearError();
    void this.pump(this.generation);
  }

  private clearError(): void {
    this.log.update((log) => ({
      ...log,
      status: log.lines.length || log.partial ? 'loaded' : 'loading',
    }));
  }

  /** Saves the log as plain text. */
  protected download(): void {
    const blob = new Blob([plainLog(this.log())], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = `step-${this.shown ?? 'log'}.log`;
    link.rel = 'noopener';
    this.document.body.appendChild(link);
    link.click();
    link.remove();
    // Revoked once the click has handed the URL to the download, not before.
    setTimeout(() => URL.revokeObjectURL(url));
  }

  /**
   * Reads page after page for generation `generation` until the log is whole as far as it exists,
   * following the step while it lives; one runs at a time.
   */
  private async pump(generation: number): Promise<void> {
    if (this.pumping === generation) return;
    this.pumping = generation;
    try {
      while (generation === this.generation) {
        const before = this.log();
        const live = untracked(this.live);
        if (before.status === 'error') return;
        const caughtUp = before.status === 'loaded' && !before.truncated;
        if (caughtUp && (before.source === 'STORED' || (!live && !this.askedWhileLive))) return;
        const follow = caughtUp && live;
        if (follow) {
          await whenVisible(this.document, this.stopped.signal);
          if (generation !== this.generation) return;
        }
        const asked = Date.now();
        this.askedWhileLive = live;
        if (!(await this.read(generation, follow))) return;
        const after = this.log();
        const nothing =
          after.source === before.source &&
          after.lines.length === before.lines.length &&
          after.partial === before.partial;
        if (follow && nothing && untracked(this.live) && Date.now() - asked < FOLLOW_QUICK_MS) {
          await breather();
        }
      }
    } finally {
      if (this.pumping === generation) this.pumping = undefined;
    }
  }

  /** Reads the next page; false when the read failed or is for an earlier generation. */
  private async read(generation: number, follow: boolean): Promise<boolean> {
    const step = untracked(this.step);
    if (!step.repoId || !step.requestId || step.id === null || step.id === undefined) return false;
    const after = this.log().next ?? undefined;
    const query = {
      ...(after ? { after } : {}),
      ...(follow ? { wait: FOLLOW_WAIT_SECONDS } : {}),
    };
    const { data, error } = await RELEASE_STEP_LOG.fetch({
      path: { repoId: step.repoId, requestId: step.requestId, stepRunId: step.id },
      query: after || follow ? query : undefined,
    });
    if (generation !== this.generation) return false;
    if (error !== undefined || !data) {
      this.log.update((log) => ({ ...log, status: 'error' }));
      return false;
    }
    this.log.update((log) => withPage(log, data));
    return true;
  }
}
