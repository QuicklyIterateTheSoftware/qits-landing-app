import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { payloadField, refreshOn } from '$core/events/refresh-on';
import { isStepChange, RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import { isLiveStep } from '$core/release/release-steps';
import { RELEASE_STEP_LOG } from '$core/release/release-steps.operations';
import { logLines, NO_LOG, withPage, type StepLogState } from '$core/release/step-log';

/** The step whose log is shown: where its log is, and whether it still runs. */
export interface LoggedStep {
  readonly id?: number | null;
  readonly repoId?: string | null;
  readonly requestId?: string | null;
  readonly state?: string | null;
}

/**
 * A step's log (qits-3953), read from qits-release page by page (`RELEASE_STEP_LOG`,
 * `getReleaseRequestStepLog`, as the old shadow panel read it, qits-3377): from its container
 * while the step runs (`LEASE`), then the tail the service kept when it failed (`STORED`). Each
 * line shows its time of day and its text in colour (`logLines`, `ansiSegments`: text in styled
 * spans, never HTML).
 *
 * While the step is live the log grows with no event of its own, so it is read again, from where
 * the last page ended (`next`), after each event of the step (`ReleaseRequestStepChanged` naming
 * its `stepRunId`, either spelling), and when a person presses "Read newer lines". When the step
 * ends it is read again from the start, which is the stored tail for a failed step. No polling
 * (qits-1270).
 */
@Component({
  selector: 'app-step-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    @switch (log().status) {
      @case ('error') {
        <p class="m-0 text-sm text-danger" role="alert" data-log-error>
          The step’s log could not be read.
          <button
            type="button"
            class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
            (click)="read(true)"
          >
            Retry
          </button>
        </p>
      }
      @case ('loading') {
        <p class="m-0 text-sm text-fg-soft" data-log-loading>Reading the log…</p>
      }
      @default {
        @if (log().source === 'STORED') {
          <p class="mt-0 mb-1 text-xs text-fg-muted" data-log-stored>
            The last lines kept when the step failed.
          </p>
        }
        @if (lines().length) {
          <pre
            class="m-0 max-h-[32rem] overflow-auto rounded bg-surface-muted p-2 font-mono text-xs whitespace-pre-wrap text-fg"
            data-log
          >@for (line of lines(); track line.key) {<span class="text-fg-faint select-none" [attr.title]="line.at">{{ line.time ? line.time + ' ' : '' }}</span>@for (segment of line.segments; track $index) {<span [class]="segment.classes">{{ segment.text }}</span>}{{ '
' }}}</pre>
        } @else {
          <p class="m-0 text-sm text-fg-muted" data-log-empty>
            {{ live() ? 'No lines yet.' : 'This step left no log.' }}
          </p>
        }
        <div class="mt-1 flex flex-wrap gap-3 text-sm">
          @if (log().truncated) {
            <button
              type="button"
              class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
              (click)="read(false)"
              data-log-more
            >
              Show more
            </button>
          } @else if (live()) {
            <button
              type="button"
              class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
              (click)="read(false)"
              data-log-newer
            >
              Read newer lines
            </button>
          }
        </div>
      }
    }
  `,
})
export class StepLog {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The step whose log this is. */
  readonly step = input.required<LoggedStep>();

  /** What has been read of the log. */
  protected readonly log = signal<StepLogState>(NO_LOG);
  protected readonly lines = computed(() => logLines(this.log().text));
  protected readonly live = computed(() => isLiveStep(this.step().state));

  /** The step whose log is held, and whether it was live when read: a change reads again. */
  private shown: { readonly id: string; readonly live: boolean } | undefined;
  /** Each read's number: an answer to an older read is dropped. */
  private reads = 0;

  constructor() {
    effect(() => {
      const step = this.step();
      const id = step.id === null || step.id === undefined ? '' : String(step.id);
      const live = isLiveStep(step.state);
      untracked(() => {
        if (!this.browser || !id) return;
        const before = this.shown;
        this.shown = { id, live };
        // A new step, or one that just ended (its stored tail replaces the live lines).
        if (before?.id !== id || (before.live && !live)) void this.read(true);
      });
    });
    refreshOn({
      names: RELEASE_STEP_EVENTS,
      when: (event) => isStepChange(event) && payloadField(event, 'stepRunId') === this.shown?.id,
      refresh: () => {
        if (this.shown?.live) void this.read(false);
      },
    });
  }

  /** Reads the next page, or the log again from its start (`reset`). */
  protected async read(reset: boolean): Promise<void> {
    const step = this.step();
    if (!step.repoId || !step.requestId || step.id === null || step.id === undefined) return;
    const read = ++this.reads;
    const before = reset ? NO_LOG : this.log();
    if (reset) this.log.set(NO_LOG);
    const after = before.next ?? undefined;
    const { data, error } = await RELEASE_STEP_LOG.fetch({
      path: { repoId: step.repoId, requestId: step.requestId, stepRunId: step.id },
      query: after ? { after } : undefined,
    });
    if (read !== this.reads) return;
    if (error !== undefined || !data) {
      this.log.update((log) => ({ ...log, status: 'error' }));
      return;
    }
    this.log.set(withPage(before, data));
  }
}
