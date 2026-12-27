import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsMutation,
  type QitsResourceRef,
} from '@qits/angular';
import { openIssues, readFailed } from '$core/work/open-issues';
import { commentRefusal } from '$core/work/work-detail';
import { ADD_WORK_COMMENT, MOVE_WORK } from '$core/work/work.operations';
import type { OpenIssue, OpenIssueList } from '$core/work/work.consumes';
import { refusalOf } from '$core/work/moves';
import { IssueDescription } from '$patterns/desk/issue-description/issue-description';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';

/**
 * The open issues of all projects (qits-1819, qits-5417): what the delivery desk could not resolve on
 * its own, for a person to answer. Each shows its project, which its link and the references in its
 * texts use. The same list as `qits work list --archetype ISSUE --status OPEN`, with the
 * same writes as `qits work comment create` and `qits work status`.
 *
 * Resolve writes the answer on the thread first, when there is one, and then moves the issue. The
 * desk hears of both. The list row has no description: each issue's own read has it
 * (`app-issue-description`). An issue's id opens its page through the declared exit
 * `open-open-issue:issue`. The ids in its title are references, as in its description (qits-5272).
 *
 * It reads them through its page's `AllOpenIssues`, the read the banner's desk icon counts, and writes through
 * `qitsMutation`s (`ADD_WORK_COMMENT`, `MOVE_WORK`; qits-2146), in the browser only. Marks
 * (qits-2141): the list is that read, each row an issue by its qualified id, that id, its project and its title.
 *
 * Staleness (qits-1270): `AllOpenIssues.follow`, which the page holds while it lives; a Resolve that went through
 * reads them again at once. A read that fails says so, with Retry, above the issues last read; a list the service cut says so too.
 */
@Component({
  selector: 'app-open-issues',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    IssueDescription,
    LoadFailure,
    QitsCommitMessage,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
  ],
  host: { class: 'block' },
  template: `
    <section class="mb-6" aria-label="Open issues">
      <h2 class="mt-0 mb-2 text-base font-semibold text-fg">Open issues</h2>
      <p
        class="m-0 text-sm text-fg-muted"
        [class.hidden]="failed() || !read().hasValue() || issues().length > 0"
      >
        Nothing waits on a person.
      </p>
      <ui-load-failure
        class="mb-2"
        message="The open issues could not be read."
        [class.hidden]="!failed()"
        (retry)="read().reload()"
      />
      <p
        class="m-0 mb-2 text-xs text-fg-muted"
        [class.hidden]="!truncated()"
        [qitsEntityList]="read()"
        [fieldOf]="list()"
        [qitsField]="{ derived: ['truncated'] }"
        data-truncated
      >
        Only the newest {{ issues().length }} open issues are shown; more are open.
      </p>
      <ul class="m-0 flex list-none flex-col gap-2 p-0" [qitsEntityList]="read()">
        @for (issue of issues(); track issue.qualifiedId) {
          <li
            class="rounded-md border border-line bg-surface px-3 py-2"
            [qitsEntity]="issue"
            entityKey="qualifiedId"
          >
            <div class="flex flex-wrap items-baseline gap-2">
              <a
                class="font-mono text-sm text-accent no-underline hover:underline"
                [qitsExit]="opening.issue"
                [exitParams]="{ slug: slugOf(issue), id: ref(issue) }"
                [fieldOf]="issue"
                qitsField="qualifiedId"
                >{{ issue.qualifiedId }}</a
              >
              <span class="text-xs text-fg-muted" [fieldOf]="issue" qitsField="projectSlug">{{
                issue.projectSlug
              }}</span>
              <qits-commit-message
                class="text-sm font-semibold text-fg"
                [message]="issue.title ?? ''"
                [project]="slugOf(issue)"
                [fieldOf]="issue"
                qitsField="title"
              />
            </div>
            <p class="mt-1 mb-2 text-sm text-fg-soft">
              <app-issue-description [qualifiedId]="ref(issue)" [slug]="slugOf(issue)" />
            </p>
            <textarea
              class="block w-full rounded-md border border-line-strong px-2 py-1.5 text-sm"
              rows="2"
              [attr.aria-label]="'Answer ' + issue.qualifiedId"
              [value]="draftOf(issue)"
              (input)="setDraft(issue, $event)"
            ></textarea>
            <div class="mt-2 flex items-center justify-end gap-2">
              <!-- The refusal of this issue's last write, kept by its id. -->
              <span
                class="mr-auto text-xs text-danger"
                role="alert"
                [fieldOf]="issue"
                [qitsField]="{ derived: ['qualifiedId'] }"
                >{{ refusalOf(issue) }}</span
              >
              <button
                type="button"
                class="rounded-md border border-line-strong bg-surface px-2 py-1 text-sm disabled:opacity-50"
                [disabled]="!draftOf(issue).trim()"
                (click)="comment(issue)"
              >
                Comment
              </button>
              <button
                type="button"
                class="rounded-md border border-accent bg-accent px-2 py-1 text-sm text-fg-on-accent"
                (click)="resolve(issue)"
              >
                Resolve
              </button>
            </div>
          </li>
        }
      </ul>
    </section>
  `,
})
export class OpenIssues {
  /** An issue's id opens its page (`open-open-issue`, epic qits-2000). */
  protected readonly opening = outcomes('open-open-issue', {
    issue: exit('projects/:slug/work/detail/:id'),
  });

  /** The OPEN issues' read: `AllOpenIssues`', which the desk icon counts too (qits-5417). */
  readonly read = input.required<QitsResourceRef<OpenIssueList>>();
  protected readonly list = computed(
    (): OpenIssueList =>
      (this.read().hasValue() ? this.read().value() : undefined) ?? { entities: [] },
  );
  protected readonly issues = computed(() => openIssues(this.list().entities));
  /** Whether the service left older open issues out of its list. */
  protected readonly truncated = computed(() => this.list().truncated === true);
  protected readonly failed = computed(() => readFailed(this.read()));

  private readonly commenting = qitsMutation(ADD_WORK_COMMENT);
  private readonly moving = qitsMutation(MOVE_WORK, { affects: () => [this.read()] });

  private readonly drafts = signal<Readonly<Record<string, string>>>({});
  private readonly refusals = signal<Readonly<Record<string, string>>>({});

  /** The issue's qualified id, for its page and its own read. */
  protected ref(issue: OpenIssue): string {
    return issue.qualifiedId ?? '';
  }

  /** The slug of the issue's project. */
  protected slugOf(issue: OpenIssue): string {
    return issue.projectSlug ?? '';
  }

  protected draftOf(issue: OpenIssue): string {
    return this.drafts()[this.ref(issue)] ?? '';
  }

  protected setDraft(issue: OpenIssue, event: Event): void {
    this.setIn(this.drafts, issue, (event.target as HTMLTextAreaElement).value);
  }

  protected refusalOf(issue: OpenIssue): string {
    return this.refusals()[this.ref(issue)] ?? '';
  }

  /** Writes the draft on the issue's thread. Answers whether the thread has it. */
  protected async comment(issue: OpenIssue): Promise<boolean> {
    const ref = issue.qualifiedId;
    const text = this.draftOf(issue).trim();
    if (!ref || !text) return false;
    const refusal = await this.commenting
      .run({ path: { qualifiedId: ref }, body: { body: text } })
      .then(
        (answer) => (answer?.comment ? null : commentRefusal(undefined, 200)),
        (error: unknown) =>
          error instanceof QitsApiError
            ? commentRefusal(error.error, error.status)
            : commentRefusal(undefined, undefined),
      );
    this.setIn(this.refusals, issue, refusal ?? '');
    if (refusal) return false;
    this.setIn(this.drafts, issue, '');
    return true;
  }

  /** Writes the answer, when there is one, then moves the issue to RESOLVED. */
  protected async resolve(issue: OpenIssue): Promise<void> {
    if (this.draftOf(issue).trim() && !(await this.comment(issue))) return;
    const ref = issue.qualifiedId;
    if (!ref) return;
    const refusal = await this.moving
      .run({ path: { qualifiedId: ref }, body: { target: 'RESOLVED' } })
      .then(
        (moved) => (moved?.status ? null : refusalOf(undefined, 200)),
        (error: unknown) =>
          error instanceof QitsApiError
            ? refusalOf(error.error, error.status)
            : refusalOf(undefined, undefined),
      );
    this.setIn(this.refusals, issue, refusal ?? '');
  }

  private setIn(target: typeof this.drafts, issue: OpenIssue, value: string): void {
    target.update((all) => ({ ...all, [this.ref(issue)]: value }));
  }
}
