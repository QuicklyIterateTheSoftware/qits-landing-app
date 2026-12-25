import { isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  PLATFORM_ID,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { QitsEntity, QitsEntityList, QitsField, type QitsResourceRef } from '@qits/angular';
import { of } from 'rxjs';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import {
  closedToComments,
  inThreadOrder,
  threadAnchor,
  threadOfAnchor,
} from '$core/release-requests/release-threads';
import type { ReviewThreads } from '$core/release-requests/release-threads.consumes';
import { ReleaseThreadView } from '$patterns/release-requests/release-thread/release-thread';
import { ReleaseThreadStart } from '$patterns/release-requests/release-thread/release-thread-start';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The Comments tab of a release request (qits-3668): its review threads, the unresolved ones first,
 * then the resolved, oldest first in each (`inThreadOrder`), "No comments yet" for none; and below
 * them the box that starts a thread about the whole request, or, where the request takes no new
 * comments, the sentence saying why (`closedToComments`).
 *
 * `threads` is the page's one read of them, which marks what it answers as read, so the page makes
 * it only while this tab or Changes is open. A `#thread-<id>` fragment outlines that thread and
 * scrolls to it once it is drawn.
 */
@Component({
  selector: 'app-release-threads',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsField,
    ReleaseThreadStart,
    ReleaseThreadView,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <section
      class="flex flex-col gap-3 rounded-md border border-line bg-surface px-3 py-2"
      aria-labelledby="review-threads"
      [qitsEntityList]="threads()"
    >
      <h2 id="review-threads" class="m-0 text-base font-semibold">Comments</h2>
      <ui-load-failure
        message="The comments could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="threads().reload()"
      />
      <ui-spinner [state]="state()" class="min-h-8" [class.hidden]="state() === 'error'">
        <div class="flex flex-col gap-3">
          @for (thread of ordered(); track thread.id) {
            <app-release-thread
              [thread]="thread"
              [threads]="threads()"
              [request]="request()"
              [project]="slug()"
              [linked]="true"
              [targeted]="targeted() === thread.id"
            />
          }
        </div>
        <p
          class="m-0 text-sm text-fg-muted"
          [class.hidden]="state() !== 'loaded' || ordered().length > 0"
        >
          No comments yet
        </p>
      </ui-spinner>
      @if (closed(); as reason) {
        <p
          class="m-0 text-sm text-fg-soft"
          [qitsEntity]="request()"
          entityKey="qualifiedId"
          [fieldOf]="request()"
          [qitsField]="closedMark"
          data-closed
        >
          {{ reason }}
        </p>
      } @else if (state() === 'loaded') {
        <app-release-thread-start [request]="request()" [threads]="threads()" [project]="slug()" />
      }
    </section>
  `,
})
export class ReleaseThreadsView {
  private readonly injector = inject(Injector);

  readonly request = input.required<ReleaseRequest>();
  /** The page's read of the threads (`RELEASE_THREADS`). */
  readonly threads = input.required<QitsResourceRef<ReviewThreads>>();
  /** How far that read is (`loadState`). */
  readonly state = input.required<LoadState>();
  /** The project's slug: the work ids the comments name are its. */
  readonly slug = input<string>('');

  protected readonly ordered = computed(() => {
    const read = this.threads();
    return inThreadOrder((read.hasValue() ? read.value() : undefined)?.threads ?? []);
  });

  protected readonly closedMark = { derived: ['state', 'version'] } as const;

  /** Why the request takes no new comment; null while it does. */
  protected readonly closed = computed(() => closedToComments(this.request()));

  private readonly fragment = toSignal(
    inject(ActivatedRoute, { optional: true })?.fragment ?? of(null),
    { initialValue: null },
  );

  /** The thread the URL's fragment names (`#thread-<id>`); undefined when it names none. */
  protected readonly targeted = computed(() => threadOfAnchor(this.fragment()));

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    let scrolledTo: string | undefined;
    effect(() => {
      const id = this.targeted();
      if (!id || id === scrolledTo || !this.ordered().some((thread) => thread.id === id)) return;
      scrolledTo = id;
      afterNextRender(
        () => document.getElementById(threadAnchor(id))?.scrollIntoView({ block: 'start' }),
        { injector: this.injector },
      );
    });
  }
}
