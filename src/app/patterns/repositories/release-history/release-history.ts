import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import type { BranchCommit } from '$core/code/history.consumes';
import { releaseHistory, type CommitStack, type HistoryRow } from '$core/code/release-history';
import type { RepositoryReleaseRequest } from '$core/release-requests/repository-release-requests.consumes';
import { CommitCards } from './commit-cards';

/** How many commits a branch shows at first, and one that has the page to itself. */
const FIRST = 7;
const FIRST_ALONE = 100;
/** How many releases are drawn at first, and how many more each time. */
const STEP = 25;
/** What the row of the platform's own commits is called. */
const PLATFORM = 'by the platform';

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
  /** The branches one below the other, each followed by the ones that were merged into it. */
  readonly branches: readonly ShownBranch[];
}

/** A branch as it is drawn: its place in the tree of what was merged into what. */
interface ShownBranch {
  readonly stack: ShownStack;
  readonly names: readonly string[];
  readonly depth: number;
  /** For each level from 0 to its own: whether another branch follows on it. */
  readonly follows: readonly boolean[];
  /** Whether branches that were merged into this one follow. */
  readonly holds: boolean;
}

/**
 * A branch's commits as cards, the newest at the top. Given the repository's `releases`, as the
 * default branch is, a row per release (`releaseHistory`): the releases are the first
 * column, joined by a line in the order of time. To the right of each, one row per branch it
 * released: its name, joined to the release, and its commits running to the right, the newest first. A
 * branch merged into another before follows that one, indented and joined to it. The names and the
 * commits of all releases stand in the same columns. The platform's own commits of a release are a
 * last row, on request. Commits no known release brought, pushed since or older than the list, stand
 * on top. With little room, the names stand above their commits, and the release above both. Without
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
  host: { class: '@container block' },
  template: `
    @if (releases()) {
      <ol class="m-0 list-none p-0" aria-label="Releases">
        @if (loose(); as stack) {
          <li class="relative pb-5 @3xl:grid @3xl:grid-cols-[13rem_minmax(0,1fr)] @3xl:gap-x-3">
            <ng-container [ngTemplateOutlet]="time" />
            <div
              class="relative self-start rounded-lg border border-dashed border-line-strong bg-surface px-3 py-1.5"
            >
              <h3 class="m-0 text-xs font-semibold text-fg-soft">Not in a known release</h3>
            </div>
            <section class="mt-2 ml-4 @3xl:mt-0 @3xl:ml-0" aria-label="Not in a known release">
              <ng-container
                [ngTemplateOutlet]="commitGrid"
                [ngTemplateOutletContext]="{
                  $implicit: stack,
                  label: 'Commits in no known release',
                }"
              />
            </section>
          </li>
        }
        @for (row of rows(); track row.key; let last = $last) {
          <li
            class="relative pb-5 @3xl:grid @3xl:grid-cols-[13rem_minmax(0,1fr)]"
            [attr.data-release]="row.key"
            [qitsEntity]="row.release"
            entityKey="qualifiedId"
          >
            @if (!last || older()) {
              <ng-container [ngTemplateOutlet]="time" />
            }
            <div
              class="relative self-start rounded-lg border border-l-4 border-line border-l-accent bg-surface px-3 py-1"
            >
              <a
                class="block truncate font-mono text-sm font-semibold text-fg no-underline hover:underline"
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
              @if (row.own; as own) {
                <button
                  type="button"
                  class="block cursor-pointer border-0 bg-transparent p-0 text-left text-xs text-accent hover:underline"
                  [attr.aria-expanded]="own.whole"
                  (click)="turn(own.key)"
                  [fieldOf]="row.release"
                  [qitsField]="marks.history"
                >
                  {{ own.more }}
                </button>
              }
            </div>
            @if (row.branches.length) {
              <div class="mt-2 min-w-0 @3xl:mt-0">
                @for (shown of row.branches; track shown.stack.key; let first = $first) {
                  <section
                    class="relative min-w-0 pb-2 last:pb-0 @3xl:grid @3xl:grid-cols-[14rem_minmax(0,1fr)] @3xl:gap-x-3"
                    [attr.aria-label]="shown.stack.title"
                  >
                    <!-- The lines: from the release, or the branch it was merged into, to its name. -->
                    <div class="pointer-events-none absolute inset-0" aria-hidden="true">
                      @for (follows of shown.follows; track $index; let level = $index) {
                        @if (follows || level === shown.depth) {
                          <span
                            class="absolute w-0.5 bg-line-strong"
                            [style.left.px]="indent(level)"
                            [style.top.px]="first ? line : 0"
                            [style.height]="follows ? null : (first ? 0 : line) + 'px'"
                            [style.bottom.px]="follows ? 0 : null"
                          ></span>
                        }
                      }
                      <span
                        class="absolute h-0.5 bg-line-strong"
                        [style.left.px]="first ? 0 : indent(shown.depth)"
                        [style.top.px]="line"
                        [style.width.px]="
                          indent(shown.depth + 1) - (first ? 0 : indent(shown.depth))
                        "
                      ></span>
                      @if (shown.holds) {
                        <span
                          class="absolute bottom-0 w-0.5 bg-line-strong"
                          [style.left.px]="indent(shown.depth + 1)"
                          [style.top.px]="line"
                        ></span>
                      }
                    </div>
                    <h3
                      class="relative m-0 min-w-0 self-start rounded border border-line bg-surface-muted px-2 py-1 font-mono text-xs font-semibold"
                      [style.margin-left.px]="indent(shown.depth + 1)"
                      [fieldOf]="row.release"
                      [qitsField]="marks.history"
                      [title]="shown.stack.title"
                    >
                      @for (name of shown.names; track name) {
                        <span class="block truncate">{{ name }}</span>
                      }
                    </h3>
                    <div
                      class="mt-1.5 @3xl:mt-0 @3xl:!ml-0"
                      [style.margin-left.px]="indent(shown.depth + 2)"
                    >
                      <ng-container
                        [ngTemplateOutlet]="commitGrid"
                        [ngTemplateOutletContext]="{
                          $implicit: shown.stack,
                          label: 'Commits of ' + shown.stack.title,
                        }"
                      />
                    </div>
                  </section>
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

    <!-- The line of time, behind the releases' cards. -->
    <ng-template #time>
      <span class="absolute top-0 bottom-0 left-1 w-0.5 bg-line-strong" aria-hidden="true"></span>
    </ng-template>

    <ng-template #commitGrid let-stack let-label="label">
      <div class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-3 gap-y-1.5">
        <app-commit-cards
          [across]="true"
          [commits]="stack.commits"
          [label]="label"
          [slug]="slug()"
          [repo]="repo()"
          [branch]="branch()"
        />
        <ng-container [ngTemplateOutlet]="rest" [ngTemplateOutletContext]="{ $implicit: stack }" />
      </div>
    </ng-template>

    <ng-template #rest let-stack>
      @if (stack.more) {
        <button
          type="button"
          class="mt-1.5 cursor-pointer self-start justify-self-start rounded border border-dashed border-line-strong bg-surface px-2 py-0.5 text-xs text-fg-soft hover:bg-surface"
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

  /** Where a level's lines stand, and how far down a row its name is met, in px. */
  protected readonly indent = (level: number) => 12 + level * 16;
  protected readonly line = 13;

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
          branches: treeOf([
            ...stacks,
            ...(this.turned().has(`${key} own`) ? [{ branches: [PLATFORM], hashes: own }] : []),
          ]).map(({ stack, ...place }) => ({
            ...place,
            names: stack.branches.length ? stack.branches : ['Commits'],
            stack: this.stackOf(`${key} ${stack.branches.join(' ')}`, stack, FIRST),
          })),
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
    return {
      key: `${key} own`,
      title: key,
      commits: [],
      more: `${whole ? 'Hide' : 'Show'} ${hashes.length} by the platform`,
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

/** The stacks one below the other, each followed by the ones merged into it, and into those. */
function treeOf(stacks: readonly CommitStack[]): readonly {
  readonly stack: CommitStack;
  readonly depth: number;
  readonly follows: readonly boolean[];
  readonly holds: boolean;
}[] {
  const named = new Set(stacks.flatMap((stack) => stack.branches));
  const rowsOf = (
    level: readonly CommitStack[],
    before: readonly boolean[],
  ): ReturnType<typeof treeOf> =>
    level.flatMap((stack, at) => {
      const follows = [...before, at < level.length - 1];
      const inner = stacks.filter(
        ({ into }) => into !== undefined && stack.branches.includes(into),
      );
      return [
        { stack, depth: before.length, follows, holds: inner.length > 0 },
        ...rowsOf(inner, follows),
      ];
    });
  return rowsOf(
    stacks.filter(({ into }) => into === undefined || !named.has(into)),
    [],
  );
}
