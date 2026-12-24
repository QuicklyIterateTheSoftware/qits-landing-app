import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import type { BranchCommit } from '$core/code/history.consumes';
import { releaseHistory, type CommitStack, type HistoryRow } from '$core/code/release-history';
import type { RepositoryReleaseRequest } from '$core/release-requests/repository-release-requests.consumes';
import { CommitCards } from './commit-cards';

/** How many commits a stack shows at first, and one that has the page to itself. */
const FIRST = 5;
const FIRST_ALONE = 100;
/** How many releases are drawn at first, and how many more each time. */
const STEP = 25;

/** A stack as it is drawn: the commits shown, and the words of its button. */
interface ShownStack {
  readonly key: string;
  readonly title: string;
  readonly commits: readonly BranchCommit[];
  readonly more: string;
  readonly whole: boolean;
}

/** A release as it is drawn. */
interface ShownRow {
  readonly key: string;
  readonly release: RepositoryReleaseRequest;
  readonly title: string;
  readonly own?: ShownStack;
  /** The branches side by side, each over the ones that were merged into it. */
  readonly columns: readonly (readonly ShownStack[])[];
}

/**
 * A branch's commits as cards, the newest at the top. Given the repository's `releases`, as the
 * default branch is, a row per release (`releaseHistory`): the release in the first column, with
 * the platform's own commits of it on request, and to its right a box per branch it released, with
 * that branch's commits; a branch merged into another before stands under that one's box. Commits no known release brought, pushed since or older than the list, stand on top. Without
 * `releases`, all commits are one stack.
 *
 * A card opens its commit's page and remembers the branch (`app-commit-cards`); a release opens
 * its release request under the repository (`open-history-release`). The page's own scrolling reads
 * through the history; long ones start with their newest part, and offer the rest.
 */
@Component({
  selector: 'app-release-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommitCards, NgTemplateOutlet, QitsEntity, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    @if (releases()) {
      @if (loose(); as stack) {
        <section
          class="mb-6 max-w-3xl rounded-lg border border-dashed border-line-strong px-3 py-2"
          aria-label="Not in a known release"
        >
          <h3 class="m-0 text-sm font-semibold text-fg-soft">Not in a known release</h3>
          <app-commit-cards
            [commits]="stack.commits"
            label="Commits in no known release"
            [slug]="slug()"
            [repo]="repo()"
            [branch]="branch()"
          />
          <ng-container
            [ngTemplateOutlet]="rest"
            [ngTemplateOutletContext]="{ $implicit: stack }"
          />
        </section>
      }
      <ol class="m-0 flex list-none flex-col gap-6 p-0" aria-label="Releases">
        @for (row of rows(); track row.key) {
          <li
            class="flex flex-col md:flex-row md:items-start"
            [attr.data-release]="row.key"
            [qitsEntity]="row.release"
            entityKey="qualifiedId"
          >
            <div
              class="shrink-0 rounded-lg border border-l-4 border-line border-l-accent bg-surface px-3 py-2 md:w-64"
            >
              <div>
                <a
                  class="block font-mono text-sm font-semibold text-fg no-underline hover:underline"
                  [qitsExit]="opening.request"
                  [exitParams]="{
                    slug: slug(),
                    repo: repo(),
                    requestId: row.release.qualifiedId ?? '',
                  }"
                  [fieldOf]="row.release"
                  [qitsField]="marks.title"
                  >{{ row.title }}</a
                >
                <span
                  class="text-xs text-fg-muted"
                  [fieldOf]="row.release"
                  [qitsField]="marks.title"
                  >{{ row.release.qualifiedId }}</span
                >
              </div>
              @if (row.own; as own) {
                <button
                  type="button"
                  class="mt-1 block cursor-pointer border-0 bg-transparent p-0 text-left text-xs text-accent hover:underline"
                  [attr.aria-expanded]="own.whole"
                  (click)="turn(own.key)"
                  [fieldOf]="row.release"
                  [qitsField]="marks.history"
                >
                  {{ own.more }}
                </button>
                @if (own.whole) {
                  <app-commit-cards
                    [commits]="own.commits"
                    [label]="'Commits of ' + own.title"
                    [slug]="slug()"
                    [repo]="repo()"
                    [branch]="branch()"
                  />
                }
              }
            </div>
            @if (row.columns.length) {
              <!-- The line out of the release's card, which its branches hang from. -->
              <div
                class="ml-4 flex min-w-0 flex-wrap items-start gap-x-4 gap-y-3 border-l-2 border-line-strong pt-3 pl-4 md:mt-5 md:ml-0 md:border-t-2 md:border-l-0 md:pt-0"
              >
                @for (column of row.columns; track column[0].key) {
                  <div class="w-full min-w-0 sm:w-72">
                    @for (stack of column; track stack.key; let first = $first) {
                      @if (!first) {
                        <!-- Merged into the branch above it. -->
                        <div class="mx-auto h-4 w-0.5 bg-line-strong" aria-hidden="true"></div>
                      }
                      <section
                        class="min-w-0 rounded-b-lg border border-line bg-surface-muted px-2 py-2"
                        [attr.aria-label]="stack.title"
                      >
                        <h3
                          class="m-0 truncate px-1 font-mono text-xs font-semibold"
                          [fieldOf]="row.release"
                          [qitsField]="marks.history"
                          [title]="stack.title"
                        >
                          {{ stack.title }}
                        </h3>
                        <app-commit-cards
                          [commits]="stack.commits"
                          [label]="'Commits of ' + stack.title"
                          [slug]="slug()"
                          [repo]="repo()"
                          [branch]="branch()"
                        />
                        <ng-container
                          [ngTemplateOutlet]="rest"
                          [ngTemplateOutletContext]="{ $implicit: stack }"
                        />
                      </section>
                    }
                  </div>
                }
              </div>
            }
          </li>
        }
      </ol>
      @if (older()) {
        <button
          type="button"
          class="mt-6 cursor-pointer rounded-md border border-line bg-surface px-3 py-1 text-sm font-semibold text-fg hover:bg-surface-muted"
          [attr.aria-expanded]="false"
          (click)="shown.set(shown() + step)"
        >
          Show older releases
        </button>
      }
    } @else if (alone(); as stack) {
      <div class="max-w-3xl">
        <app-commit-cards
          [commits]="stack.commits"
          [label]="'Commits of ' + stack.title"
          [slug]="slug()"
          [repo]="repo()"
          [branch]="branch()"
        />
        <ng-container [ngTemplateOutlet]="rest" [ngTemplateOutletContext]="{ $implicit: stack }" />
      </div>
    }

    <ng-template #rest let-stack>
      @if (stack.more) {
        <button
          type="button"
          class="mt-1.5 cursor-pointer rounded border border-dashed border-line-strong bg-surface px-2 py-0.5 text-xs text-fg-soft hover:bg-surface"
          [attr.aria-expanded]="stack.whole"
          (click)="turn(stack.key)"
        >
          {{ stack.more }}
        </button>
      }
    </ng-template>
  `,
})
export class ReleaseHistory {
  /** The branch's commits, newest first. */
  readonly commits = input.required<readonly BranchCommit[]>();
  /** The repository's merged release requests; none: the branch has no releases of its own. */
  readonly releases = input<readonly RepositoryReleaseRequest[] | undefined>(undefined);
  readonly slug = input.required<string>();
  readonly repo = input.required<string>();
  readonly branch = input.required<string>();

  /** A release: its release request, under the repository. */
  protected readonly opening = outcomes('open-history-release', {
    request: exit('projects/:slug/components/:repo/release-requests/:requestId'),
  });

  protected readonly marks = {
    title: { derived: ['version', 'qualifiedId'] },
    /** What the grouping says is worked out of all the reads, not read from a field. */
    history: { derived: [] },
  } as const;

  protected readonly step = STEP;
  protected readonly shown = signal(STEP);
  /** The stacks turned over from how they start, by key. */
  private readonly turned = signal<ReadonlySet<string>>(new Set());

  protected turn(key: string): void {
    const next = new Set(this.turned());
    if (!next.delete(key)) next.add(key);
    this.turned.set(next);
  }

  private readonly byHash = computed(
    () => new Map(this.commits().map((commit) => [commit.hash ?? '', commit])),
  );

  private readonly history = computed((): readonly HistoryRow<RepositoryReleaseRequest>[] =>
    releaseHistory(
      this.commits().map(({ hash, parents }) => ({ hash: hash ?? '', parents: parents ?? [] })),
      this.releases() ?? [],
      this.branch(),
    ),
  );

  private readonly released = computed(() =>
    this.history().flatMap(({ release, ...row }) => (release ? [{ ...row, release }] : [])),
  );
  protected readonly older = computed(() => this.released().length > this.shown());

  protected readonly rows = computed((): readonly ShownRow[] =>
    this.released()
      .slice(0, this.shown())
      .map(({ release, own, stacks }) => {
        const key = release.qualifiedId ?? '';
        return {
          key,
          release,
          title: release.version ?? key,
          own: own.length ? this.ownOf(key, own) : undefined,
          columns: columnsOf(stacks).map((column) =>
            column.map((stack) => this.stackOf(`${key} ${stack.branches.join(' ')}`, stack, FIRST)),
          ),
        };
      }),
  );

  /** The commits no known release brought. */
  protected readonly loose = computed(() => {
    const stack = this.history().find((row) => !row.release)?.stacks[0];
    return stack && this.stackOf('loose', stack, FIRST);
  });

  /** Every commit, for a branch without releases of its own. */
  protected readonly alone = computed(() => {
    const hashes = this.commits().map((commit) => commit.hash ?? '');
    return hashes.length
      ? this.stackOf('alone', { branches: [this.branch()], hashes }, FIRST_ALONE)
      : undefined;
  });

  private commitsOf(hashes: readonly string[]): readonly BranchCommit[] {
    return hashes.flatMap((hash) => this.byHash().get(hash) ?? []);
  }

  private ownOf(key: string, hashes: readonly string[]): ShownStack {
    const whole = this.turned().has(`${key} own`);
    const count = `${hashes.length} ${hashes.length === 1 ? 'commit' : 'commits'}`;
    return {
      key: `${key} own`,
      title: `the platform in ${key}`,
      commits: whole ? this.commitsOf(hashes) : [],
      more: `${whole ? 'Hide' : 'Show'} ${count} of the platform`,
      whole,
    };
  }

  private stackOf(key: string, stack: CommitStack, first: number): ShownStack {
    const whole = this.turned().has(key);
    const rest = stack.hashes.length - first;
    return {
      key,
      title: stack.branches.join(', ') || 'Commits',
      commits: this.commitsOf(whole ? stack.hashes : stack.hashes.slice(0, first)),
      more:
        rest > 0 ? `${whole ? 'Hide ' : ''}${rest} older ${rest === 1 ? 'commit' : 'commits'}` : '',
      whole,
    };
  }
}

/** The stacks side by side, each followed by the ones merged into it, and into those. */
function columnsOf(stacks: readonly CommitStack[]): readonly (readonly CommitStack[])[] {
  const named = new Set(stacks.flatMap((stack) => stack.branches));
  const withInner = (stack: CommitStack): readonly CommitStack[] => [
    stack,
    ...stacks
      .filter((inner) => inner.into !== undefined && stack.branches.includes(inner.into))
      .flatMap(withInner),
  ];
  return stacks.filter(({ into }) => into === undefined || !named.has(into)).map(withInner);
}
