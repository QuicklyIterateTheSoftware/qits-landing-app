import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  outcomes,
  QITS_SIGN_IN,
  QitsEntity,
  QitsField,
  qitsMutation,
  type QitsResourceRef,
  QitsTokens,
  stay,
} from '@qits/angular';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { formatInstant } from '$core/release-requests/release-request-model';
import { addressOf } from '$core/release-requests/release-request-writes';
import {
  anchorLabel,
  editThreadCommentParams,
  putIntoThreads,
  replyThreadParams,
  resolveThreadParams,
  takesComments,
  threadAnchor,
  threadRefusal,
  withThread,
  withThreadComment,
} from '$core/release-requests/release-threads';
import type {
  ReviewComment,
  ReviewThread,
  ReviewThreads,
} from '$core/release-requests/release-threads.consumes';
import {
  EDIT_RELEASE_THREAD_COMMENT,
  REPLY_RELEASE_THREAD,
  RESOLVE_RELEASE_THREAD,
} from '$core/release-requests/release-threads.operations';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { ImagePaste } from '$ui/components/image-paste/image-paste';
import { Markdown } from '$ui/components/markdown/markdown';

/** Which write of the thread is in flight. */
type ThreadWrite = 'reply' | 'save' | 'resolve';

/**
 * One review thread of a release request (qits-3668): where it is anchored, whether it is outdated
 * or resolved (by whom and when, UTC), its comments, oldest first (author, an agent linked by its
 * readable name (`app-agent-name`), time in UTC, "edited",
 * the body as Markdown with the work ids linked), and a box to reply. The Comments tab
 * lists it and a file's diff draws it under its lines, so it is compact and wraps in a narrow
 * column. Its element has the id `thread-<id>` (`threadAnchor`); `targeted` outlines it.
 *
 * `linked` makes the anchor a link to the file on the Changes tab; inside the diff it is text.
 *
 * Edit shows on the signed-in person's own comments (`QitsTokens.subject()` is the author), since
 * the service lets nobody else edit one. Resolve or Reopen always shows: whoever may not (the
 * service lets a person, the project's desk and the thread's starter) reads its refusal. A request
 * that takes no new comments (`takesComments`) has no reply box; Edit and Resolve still work.
 *
 * Reply and Save stay disabled while their box is blank or a write is in flight. An answer goes into
 * `threads`, the page's one read of them, at once (`withThreadComment`, `withThread`), and the
 * request is read again (`OPEN_RELEASE_REQUEST`), because its gates and requirements follow its
 * unresolved threads. A refusal is said as the service words it, and the typed text stays.
 *
 * An image pasted into the reply or the edit box is stored for the project and its Markdown written
 * into the box (`uiImagePaste`, qits-5210); Reply and Save wait while it uploads.
 */
@Component({
  selector: 'app-release-thread',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    AgentName,
    Chip,
    DatePipe,
    ImagePaste,
    Markdown,
    QitsEntity,
    QitsField,
    RouterLink,
  ],
  host: {
    class: 'block min-w-0 scroll-mt-24 rounded-md border bg-surface px-3 py-2 text-sm',
    '[class]': "targeted() ? 'border-accent ring-2 ring-accent-soft' : 'border-line'",
    '[id]': 'elementId()',
  },
  template: `
    <article
      class="flex flex-col gap-2"
      [attr.aria-label]="'Thread ' + label()"
      [qitsEntity]="thread()"
      entityKey="id"
      [entitySource]="threads()"
    >
      <div class="flex flex-wrap items-center gap-2">
        @if (position(); as position) {
          @if (linked()) {
            <a
              class="min-w-0 font-mono text-xs break-all text-accent no-underline hover:underline"
              [routerLink]="[]"
              [queryParams]="{ tab: 'changes', path: thread().anchor?.path, lines: null }"
              queryParamsHandling="merge"
              [fieldOf]="thread()"
              [qitsField]="marks.anchor"
              data-anchor
              >{{ position }}</a
            >
          } @else {
            <span
              class="min-w-0 font-mono text-xs break-all text-fg-soft"
              [fieldOf]="thread()"
              [qitsField]="marks.anchor"
              data-anchor
              >{{ position }}</span
            >
          }
        } @else {
          <span class="text-xs text-fg-muted" [fieldOf]="thread()" [qitsField]="marks.anchor"
            >On the whole request</span
          >
        }
        @if (thread().anchor?.outdated) {
          <ui-chip
            label="outdated"
            tone="waiting"
            title="The lines were edited after this was written; this is where they were"
            [fieldOf]="thread()"
            [qitsField]="marks.anchor"
          />
        }
        @if (thread().resolved) {
          <ui-chip label="resolved" tone="ok" [fieldOf]="thread()" [qitsField]="marks.resolved" />
        }
        <ui-action-button
          class="ml-auto"
          [action]="resolveAction()"
          [fieldOf]="thread()"
          [qitsField]="marks.resolved"
        />
      </div>
      @if (thread().resolved && thread().resolvedBy) {
        <p
          class="m-0 text-xs break-words text-fg-soft"
          [fieldOf]="thread()"
          [qitsField]="marks.resolution"
          data-resolution
        >
          Resolved by
          <app-agent-name
            [name]="thread().resolvedBy ?? ''"
            [agentId]="thread().resolvedByAgentId"
            [project]="ownProject()"
          />
          @if (thread().resolvedAt; as at) {
            · <span [title]="instant(at)">{{ at | date: 'd MMM y, HH:mm' : 'UTC' }}</span>
          }
        </p>
      }
      <ol class="m-0 flex list-none flex-col gap-2 p-0">
        @for (comment of thread().comments ?? []; track comment.id) {
          <li
            class="min-w-0 border-t border-line-subtle pt-2"
            [qitsEntity]="comment"
            entityKey="id"
            [entitySource]="threads()"
            data-comment
          >
            <div class="mb-1 flex flex-wrap items-center justify-between gap-2">
              <p class="m-0 min-w-0 text-xs break-words text-fg-soft">
                <span
                  class="font-semibold text-fg"
                  [fieldOf]="comment"
                  [qitsField]="marks.commenter"
                  data-author
                  ><app-agent-name
                    [name]="comment.author"
                    [agentId]="comment.authorAgentId"
                    [project]="ownProject()"
                /></span>
                ·
                <span
                  [title]="instant(comment.createdAt)"
                  [fieldOf]="comment"
                  [qitsField]="marks.created"
                  >{{ comment.createdAt | date: 'd MMM y, HH:mm' : 'UTC' }}</span
                >
                @if (comment.editedAt; as at) {
                  ·
                  <span [title]="instant(at)" [fieldOf]="comment" [qitsField]="marks.edited"
                    >edited</span
                  >
                }
              </p>
              @if (own(comment) && editing() !== comment.id) {
                <ui-action-button
                  [action]="editAction(comment)"
                  [fieldOf]="comment"
                  [qitsField]="marks.author"
                />
              }
            </div>
            @if (editing() === comment.id) {
              <textarea
                class="block min-h-20 w-full rounded-md border border-line-strong px-2 py-1.5 text-sm"
                rows="3"
                aria-label="Edit the comment"
                [value]="draft()"
                (input)="draft.set(valueOf($event))"
                [uiImagePaste]="ownProject()"
                (uiImagePasteText)="draft.set($event)"
                (uiImagePasteFailure)="failure.set($event)"
                (uiImagePasteBusy)="editUploading.set($event)"
              ></textarea>
              <div class="mt-2 flex flex-wrap justify-end gap-2">
                <ui-action-button [action]="cancelAction()" />
                <ui-action-button [action]="saveAction()" />
              </div>
            } @else {
              <ui-markdown
                class="break-words"
                [fieldOf]="comment"
                qitsField="body"
                [text]="comment.body ?? ''"
                [workProject]="project()"
              />
            }
          </li>
        }
      </ol>
      @if (open()) {
        <div class="flex flex-wrap items-end justify-end gap-2">
          <textarea
            class="block min-h-8 min-w-40 flex-1 rounded-md border border-line-strong px-2 py-1 text-sm"
            rows="1"
            [attr.aria-label]="'Reply in thread ' + label()"
            placeholder="Reply"
            [value]="reply()"
            (input)="reply.set(valueOf($event))"
            [uiImagePaste]="ownProject()"
            (uiImagePasteText)="reply.set($event)"
            (uiImagePasteFailure)="failure.set($event)"
            (uiImagePasteBusy)="uploading.set($event)"
          ></textarea>
          <ui-action-button [action]="replyAction()" />
        </div>
      }
      @if (failure(); as failure) {
        <p class="m-0 text-sm break-words text-danger" role="alert">{{ failure }}</p>
      }
    </article>
  `,
})
export class ReleaseThreadView {
  private readonly page = inject(OPEN_RELEASE_REQUEST, { optional: true });
  // Without a sign-in (a component's own spec) nobody is signed in.
  private readonly tokens = inject(QITS_SIGN_IN, { optional: true }) ? inject(QitsTokens) : null;
  private readonly replying = qitsMutation(REPLY_RELEASE_THREAD);
  private readonly saving = qitsMutation(EDIT_RELEASE_THREAD_COMMENT);
  private readonly resolving = qitsMutation(RESOLVE_RELEASE_THREAD);

  readonly thread = input.required<ReviewThread>();
  /** The page's read of the threads, which each write's answer goes into. */
  readonly threads = input.required<QitsResourceRef<ReviewThreads>>();
  /** The request the thread is on. */
  readonly request = input.required<ReleaseRequest>();
  /** The project's slug: whose text the comments are. */
  readonly project = input<string | undefined>(undefined);
  /** The anchor links to its file on the Changes tab. */
  readonly linked = input(false);
  /** The URL names this thread: it is outlined. */
  readonly targeted = input(false);

  protected readonly marks = MARKS;
  protected readonly instant = formatInstant;

  protected readonly reply = signal('');
  /** The comment whose body is open for editing, and its text as typed. */
  protected readonly editing = signal<string | null>(null);
  protected readonly draft = signal('');
  protected readonly writing = signal<ThreadWrite | null>(null);
  protected readonly failure = signal<string | null>(null);
  /** An image pasted into the reply box, or into the edited comment's, is being stored. */
  protected readonly uploading = signal(false);
  protected readonly editUploading = signal(false);

  /** The project a pasted image is stored for (qits-5210), and of an agent that names none. */
  protected readonly ownProject = computed(
    () => this.project() || this.request().projectSlug || undefined,
  );

  protected readonly elementId = computed(() => threadAnchor(this.thread().id ?? ''));
  /** The anchor as text; `''` for a thread about the whole request. */
  protected readonly position = computed(() => anchorLabel(this.thread().anchor));
  protected readonly label = computed(() =>
    this.position() ? `at ${this.position()}` : 'on the whole request',
  );
  /** The request takes replies. */
  protected readonly open = computed(() => takesComments(this.request()));

  /** Edit opened the comment's body in a box, in place of the button. */
  protected readonly asking = outcomes('ask-edit-release-thread-comment', { asked: stay() });

  protected readonly resolveAction = computed((): Action => {
    const resolved = this.thread().resolved === true;
    const busy = this.writing() === 'resolve';
    return {
      label: resolved ? (busy ? 'Reopening…' : 'Reopen') : busy ? 'Resolving…' : 'Resolve',
      variant: 'muted',
      disabled: this.writing() !== null,
      callback: () => void this.resolve(!resolved),
    };
  });

  protected readonly replyAction = computed((): Action => ({
    label: this.writing() === 'reply' ? 'Replying…' : 'Reply',
    variant: 'success',
    disabled: !this.reply().trim() || this.writing() !== null || this.uploading(),
    callback: () => void this.send(),
  }));

  protected readonly saveAction = computed((): Action => ({
    label: this.writing() === 'save' ? 'Saving…' : 'Save',
    variant: 'success',
    disabled: !this.draft().trim() || this.writing() !== null || this.editUploading(),
    callback: () => void this.save(),
  }));

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.writing() !== null,
    callback: () => this.stopEditing(),
  }));

  /** The signed-in person wrote it. */
  protected own(comment: ReviewComment): boolean {
    return !!comment.author && comment.author === this.tokens?.subject();
  }

  protected editAction(comment: ReviewComment): Action {
    return {
      label: 'Edit',
      variant: 'muted',
      disabled: this.writing() !== null,
      callback: () => this.startEditing(comment),
      outcomes: [this.asking.asked],
    };
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }

  private startEditing(comment: ReviewComment): void {
    this.editUploading.set(false);
    this.draft.set(comment.body ?? '');
    this.failure.set(null);
    this.editing.set(comment.id ?? null);
    this.asking.asked.reach();
  }

  private stopEditing(): void {
    // A box taken away mid-upload tells nothing more.
    this.editUploading.set(false);
    this.editing.set(null);
    this.draft.set('');
    this.failure.set(null);
  }

  private async send(): Promise<void> {
    const body = this.reply();
    if (!body.trim() || this.uploading()) return;
    const { address, threadId } = this.target();
    const sent = await this.write('reply', 'The reply was not added.', async () =>
      this.putComment(
        threadId,
        await this.replying.run(replyThreadParams(address, threadId, body)),
      ),
    );
    if (sent) this.reply.set('');
  }

  private async save(): Promise<void> {
    const commentId = this.editing();
    const body = this.draft();
    if (!commentId || !body.trim() || this.editUploading()) return;
    const { address, threadId } = this.target();
    const saved = await this.write('save', 'The comment was not saved.', async () =>
      this.putComment(
        threadId,
        await this.saving.run(editThreadCommentParams(address, threadId, commentId, body)),
      ),
    );
    if (saved) this.stopEditing();
  }

  private async resolve(resolved: boolean): Promise<void> {
    const { address, threadId } = this.target();
    const refused = resolved ? 'The thread was not resolved.' : 'The thread was not reopened.';
    await this.write('resolve', refused, async () => {
      const thread = await this.resolving.run(resolveThreadParams(address, threadId, resolved));
      if (thread?.id) putIntoThreads(this.threads(), (answer) => withThread(answer, thread));
      else this.threads().reload();
    });
  }

  /** What a write addresses, read before it is sent. */
  private target() {
    return { address: addressOf(this.request()), threadId: this.thread().id ?? '' };
  }

  /** Runs one write at a time; whether it was taken. A refusal is said after `refused`. */
  private async write(
    kind: ThreadWrite,
    refused: string,
    run: () => Promise<void>,
  ): Promise<boolean> {
    if (this.writing() !== null) return false;
    this.writing.set(kind);
    this.failure.set(null);
    try {
      await run();
      this.page?.reload();
      return true;
    } catch (error) {
      this.failure.set(`${refused} ${threadRefusal(error)}`);
      return false;
    } finally {
      this.writing.set(null);
    }
  }

  private putComment(threadId: string, comment: ReviewComment | undefined): void {
    if (!comment?.id) this.threads().reload();
    else putIntoThreads(this.threads(), (answer) => withThreadComment(answer, threadId, comment));
  }
}

/** What each value the thread shows is derived from (qits-2141). */
const MARKS = {
  anchor: { derived: ['anchor'] },
  resolved: { derived: ['resolved'] },
  resolution: { derived: ['resolvedBy', 'resolvedByAgentId', 'resolvedAt'] },
  author: { derived: ['author'] },
  commenter: { derived: ['author', 'authorAgentId'] },
  created: { derived: ['createdAt'] },
  edited: { derived: ['editedAt'] },
} as const;
