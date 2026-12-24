import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import type { BranchCommit } from '$core/code/history.consumes';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';

/**
 * Commits as cards, in the order given: each its subject, short sha, author and date (the time and
 * how many files it touches in the tooltip). They are a stack, or with `across` the cells of the grid
 * around them, running to the right, each joined to what is left of it by a line; those are narrower,
 * and name the author in the tooltip. A card opens the commit's page and remembers
 * the branch (`open-repository-commit`).
 */
@Component({
  selector: 'app-commit-cards',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsCommitMessage, QitsEntity, QitsExit, QitsField],
  host: { '[class]': "across() ? 'contents' : 'block'" },
  template: `
    <ul
      class="list-none"
      [class]="across() ? 'contents' : 'm-0 mt-1.5 flex flex-col gap-1.5 p-0'"
      [attr.aria-label]="label()"
    >
      @for (commit of commits(); track commit.hash) {
        <li
          [class]="
            across()
              ? 'relative min-w-0 before:absolute before:top-3.5 before:-left-3 before:h-0.5 before:w-3 before:bg-line-strong'
              : ''
          "
          [qitsEntity]="commit"
          entityKey="hash"
        >
          <a
            class="flex h-full flex-col rounded-md border border-line bg-surface text-fg no-underline hover:border-line-strong"
            [class]="
              across() ? 'justify-between gap-0.5 px-2 py-1 text-xs' : 'gap-1 px-2.5 py-1.5 text-sm'
            "
            [qitsExit]="opening.commit"
            [exitParams]="{ slug: slug(), repo: repo(), sha: commit.hash ?? '' }"
            [exitQueryParams]="{ branch: branch() || null }"
            [fieldOf]="commit"
            [qitsField]="card"
          >
            <span [class]="across() ? 'line-clamp-2' : 'block truncate'" [title]="subject(commit)"
              ><qits-commit-message [message]="subject(commit)" [project]="slug()"
            /></span>
            <span
              class="flex items-center gap-2 text-fg-muted"
              [class]="across() ? 'justify-between text-[0.6875rem]' : 'text-xs'"
            >
              <span class="shrink-0 font-mono text-fg-soft">{{ commit.shortHash }}</span>
              @if (!across()) {
                <span class="min-w-0 flex-1 truncate" [title]="commit.author ?? ''">{{
                  commit.author
                }}</span>
              }
              <span class="shrink-0 tabular-nums" [title]="exactly(commit)">{{
                (commit.date ?? '').slice(0, 10)
              }}</span>
            </span>
          </a>
        </li>
      }
    </ul>
  `,
})
export class CommitCards {
  readonly commits = input.required<readonly BranchCommit[]>();
  /** What the stack is, for a screen reader. */
  readonly label = input.required<string>();
  /** To the right, in the grid around them. */
  readonly across = input(false);
  readonly slug = input.required<string>();
  readonly repo = input.required<string>();
  readonly branch = input.required<string>();

  /** A commit: its own page. */
  protected readonly opening = outcomes('open-repository-commit', {
    commit: exit('projects/:slug/components/:repo/commits/:sha'),
  });

  protected readonly card = {
    derived: ['shortHash', 'message', 'author', 'date', 'files'],
  } as const;

  protected subject(commit: BranchCommit): string {
    return (commit.message ?? '').split('\n')[0];
  }

  /** When, to the minute, and how many files. */
  protected exactly(commit: BranchCommit): string {
    const files = commit.files?.length ?? 0;
    const at = (commit.date ?? '').slice(0, 16).replace('T', ' ');
    const by = this.across() && commit.author ? `${commit.author}, ` : '';
    return `${by}${at}, ${files} ${files === 1 ? 'file' : 'files'}`;
  }
}
