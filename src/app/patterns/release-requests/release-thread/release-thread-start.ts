import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  output,
  signal,
  type WritableSignal,
} from '@angular/core';
import { qitsMutation, type QitsResourceRef } from '@qits/angular';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { addressOf } from '$core/release-requests/release-request-writes';
import {
  anchorLabel,
  type AskedAnchor,
  putIntoThreads,
  type StartedThread,
  startedThread,
  startThreadParams,
  threadRefusal,
  withThread,
} from '$core/release-requests/release-threads';
import type { ReviewThreads } from '$core/release-requests/release-threads.consumes';
import { START_RELEASE_THREAD } from '$core/release-requests/release-threads.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * What a start box holds while a person writes. A parent that draws the box in a place that moves
 * keeps one and hands it in (`draft`), so the text, a write in flight and its outcome outlive the
 * component.
 */
export interface ThreadDraft {
  readonly body: WritableSignal<string>;
  /** The write is in flight. */
  readonly writing: WritableSignal<boolean>;
  /** Why the last write was refused, as a sentence. */
  readonly failure: WritableSignal<string | null>;
  /** The thread it last started was anchored on another fold than the one on show. */
  readonly refolded: WritableSignal<boolean>;
}

/** An empty draft. */
export function threadDraft(): ThreadDraft {
  return {
    body: signal(''),
    writing: signal(false),
    failure: signal<string | null>(null),
    refolded: signal(false),
  };
}

/**
 * A box that starts a review thread on a release request (qits-3668): Markdown, and Comment. With
 * an `anchor` (lines of a file of the fold on show) it names them and offers Cancel (`cancelled`);
 * without one the thread is about the whole request.
 *
 * The parent shows it only while the request takes comments (`takesComments`). The answered thread
 * goes into `threads` at once and the request is read again, as `app-release-thread` does; then
 * `started` tells the parent, with `refolded` when the service anchored the thread on another fold
 * than the one on show, so its lines may have moved. A refusal is said as the service words it, and
 * the typed text stays. What is typed and how its write stands is the `draft`, its own unless the
 * parent hands one in.
 */
@Component({
  selector: 'app-release-thread-start',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton],
  host: { class: 'block min-w-0' },
  template: `
    <div class="flex flex-col gap-2">
      @if (position(); as position) {
        <p class="m-0 text-xs text-fg-soft">
          Comment on <span class="font-mono break-all">{{ position }}</span>
        </p>
      }
      <textarea
        class="block min-h-20 w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-sm"
        rows="3"
        [attr.aria-label]="position() ? 'Comment on ' + position() : 'Comment on the request'"
        [placeholder]="
          position() ? 'Say something about these lines.' : 'Say something about this request.'
        "
        [value]="draft().body()"
        (input)="typed($event)"
      ></textarea>
      <div class="flex flex-wrap justify-end gap-2">
        @if (anchor()) {
          <ui-action-button [action]="cancelAction()" />
        }
        <ui-action-button [action]="commentAction()" />
      </div>
      @if (draft().failure(); as failure) {
        <p class="m-0 text-sm break-words text-danger" role="alert">{{ failure }}</p>
      }
    </div>
  `,
})
export class ReleaseThreadStart {
  private readonly page = inject(OPEN_RELEASE_REQUEST, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly starting = qitsMutation(START_RELEASE_THREAD);

  /** The request to comment on, as it is on show: its `mergedSha` is the fold the lines are of. */
  readonly request = input.required<ReleaseRequest>();
  /** The page's read of the threads, which the started one goes into. */
  readonly threads = input.required<QitsResourceRef<ReviewThreads>>();
  /** The lines the thread is about; left out for the whole request. */
  readonly anchor = input<AskedAnchor | undefined>(undefined);

  /** What is typed, and how its write stands; its own unless the parent keeps it. */
  readonly draft = input<ThreadDraft>(threadDraft());

  /** The thread was started. */
  readonly started = output<StartedThread>();
  /** Cancel was pressed (offered with an anchor only). */
  readonly cancelled = output<void>();

  protected readonly position = computed(() => anchorLabel(this.anchor()));

  protected readonly commentAction = computed((): Action => ({
    label: this.draft().writing() ? 'Commenting…' : 'Comment',
    variant: 'success',
    disabled: !this.draft().body().trim() || this.draft().writing(),
    callback: () => void this.start(),
  }));

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.draft().writing(),
    callback: () => this.cancelled.emit(),
  }));

  protected typed(event: Event): void {
    this.draft().body.set((event.target as HTMLTextAreaElement).value);
  }

  private async start(): Promise<void> {
    // The draft at the press: the parent may hand in another before the answer comes.
    const draft = this.draft();
    const body = draft.body();
    if (!body.trim() || draft.writing()) return;
    // The fold the reader chose the lines on, not the one on show by the time the answer comes.
    const request = this.request();
    draft.writing.set(true);
    draft.failure.set(null);
    try {
      const thread = await this.starting.run(
        startThreadParams(addressOf(request), body, this.anchor()),
      );
      draft.body.set('');
      this.page?.reload();
      if (!thread?.id) {
        this.threads().reload();
        return;
      }
      putIntoThreads(this.threads(), (answer) => withThread(answer, thread));
      const started = startedThread(thread, request.mergedSha);
      draft.refolded.set(started.refolded);
      // A new fold can close the box before the answer comes.
      if (!this.destroyRef.destroyed) this.started.emit(started);
    } catch (error) {
      draft.failure.set(`The comment was not added. ${threadRefusal(error)}`);
    } finally {
      draft.writing.set(false);
    }
  }
}
