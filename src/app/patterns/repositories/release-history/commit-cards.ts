import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import type { BranchCommit } from '$core/code/history.consumes';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';

/**
 * Commits as a stack of cards, in the order given: each its subject, short sha, author and date (the
 * time and how many files it touches in the tooltip). A card opens the commit's page and remembers
 * the branch (`open-repository-commit`).
 */
@Component({
  selector: 'app-commit-cards',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsCommitMessage, QitsEntity, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    <ul class="m-0 mt-1.5 flex list-none flex-col gap-1.5 p-0" [attr.aria-label]="label()">
      @for (commit of commits(); track commit.hash) {
        <li [qitsEntity]="commit" entityKey="hash">
          <a
            class="flex flex-col gap-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-fg no-underline hover:border-line-strong"
            [qitsExit]="opening.commit"
            [exitParams]="{ slug: slug(), repo: repo(), sha: commit.hash ?? '' }"
            [exitQueryParams]="{ branch: branch() || null }"
            [fieldOf]="commit"
            [qitsField]="card"
          >
            <span class="block truncate" [title]="subject(commit)"
              ><qits-commit-message [message]="subject(commit)" [project]="slug()"
            /></span>
            <span class="flex items-center gap-2 text-xs text-fg-muted">
              <span class="shrink-0 font-mono text-fg-soft">{{ commit.shortHash }}</span>
              <span class="min-w-0 flex-1 truncate" [title]="commit.author ?? ''">{{
                commit.author
              }}</span>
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
    return `${at}, ${files} ${files === 1 ? 'file' : 'files'}`;
  }
}
