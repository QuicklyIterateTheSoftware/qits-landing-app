import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  untracked,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { asFile, asTree, fileLines } from '$core/code/code';
import { REPOSITORY_FILE, REPOSITORY_TREE } from '$core/code/code.operations';
import {
  aroundLine,
  goCandidates,
  goModule,
  goPath,
  scriptPath,
  type TestPlace,
} from '$core/release-requests/test-code';
import { shortShaOrNone } from '$core/release-requests/release-request-model';
import {
  githostAddress,
  sameRepository,
  type RepositoryRef,
} from '$core/repositories/repository-ref';
import { ResourceFamily } from '$core/resources/resource-family';
import { FileView } from '$ui/components/file-view/file-view';

/**
 * The code a failed test failed at (qits-5226): the lines around it, numbered, and a link to the
 * file on the Code page at the report's commit (`open-failed-test-code`).
 *
 * The test's texts name a file, which need not be a path from the repository's root, so it is found
 * in the tree at that commit: a script test's path there or below one directory only; a Go test's in
 * the directory of its package, by the module each `go.mod` above such a file declares. Without
 * exactly one file that has that line, a sentence says so and no code is shown: rather none than
 * wrong code.
 *
 * Staleness (qits-1270): nothing to follow, a commit's files never change.
 */
@Component({
  selector: 'app-release-test-code',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FileView, QitsEntity, QitsEntityList, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    @if (lines(); as lines) {
      <div [qitsEntityList]="file" data-test-code>
        <p class="m-0 mb-1 text-xs font-semibold text-fg-soft">
          Code
          <a
            class="ml-1 font-mono font-normal break-all text-accent no-underline hover:underline"
            [qitsExit]="code.file"
            [exitParams]="{ slug: slug(), repo: repository()?.name ?? '' }"
            [exitQueryParams]="{ commit: sha(), path: path(), lines: '' + place().line }"
            [fieldOf]="opened()"
            [qitsField]="{ derived: ['path'] }"
            >{{ path() }}:{{ place().line }}</a
          >
        </p>
        <ui-file-view
          [lines]="lines"
          [startLine]="place().line"
          [reveal]="false"
          [qitsEntity]="opened()"
          entityKey="path"
          [fieldOf]="opened()"
          [qitsField]="{ derived: ['content'] }"
        />
      </div>
    } @else if (searched()) {
      <p class="m-0 text-xs text-fg-muted" data-no-code>
        No code is shown: {{ place().file }}:{{ place().line }} could not be found for certain at
        commit {{ short(sha()) }}.
      </p>
    }
  `,
})
export class ReleaseTestCode {
  readonly repository = input<RepositoryRef | undefined>(undefined);
  /** The commit the report was made from. */
  readonly sha = input.required<string>();
  /** The file and line the test's texts name. */
  readonly place = input.required<TestPlace>();
  readonly slug = input.required<string>();

  /** The file on the Code page, at the report's commit, its line marked. */
  protected readonly code = outcomes('open-failed-test-code', {
    file: exit('projects/:slug/components/:repo/code'),
  });
  protected readonly short = shortShaOrNone;

  private readonly at = computed(
    () => {
      const repository = this.repository();
      return repository && { repository, sha: this.sha() };
    },
    { equal: (a, b) => a?.sha === b?.sha && sameRepository(a?.repository, b?.repository) },
  );

  private readonly tree = qitsResource(REPOSITORY_TREE, () => {
    const at = this.at();
    const address = at && githostAddress(at.repository);
    return address && { path: address.path, query: { ...address.query, rev: at.sha } };
  });
  private readonly paths = computed(() =>
    this.tree.hasValue() ? (asTree(this.tree.value()).paths ?? []) : [],
  );

  /** What a Go test's file may be, and the `go.mod` files that decide it, each read once. */
  private readonly candidates = computed(() =>
    this.place().goPackage ? goCandidates(this.paths(), this.place()) : [],
  );
  private readonly goMods = new ResourceFamily(REPOSITORY_FILE, inject(Injector));
  private readonly modules = computed(
    () =>
      new Map(
        this.candidates().map(({ goMod }) => {
          const read = this.goMods.get(this.key(goMod));
          return [goMod, read?.hasValue() ? goModule(asFile(read.value()).content) : undefined];
        }),
      ),
  );
  private readonly modulesRead = computed(() =>
    this.candidates().every(({ goMod }) => {
      const status = this.goMods.get(this.key(goMod))?.status();
      return status === 'resolved' || status === 'error';
    }),
  );

  /** The file's path in the repository, once it is certain. */
  protected readonly path = computed(() => {
    const { file, goPackage } = this.place();
    if (!goPackage) return scriptPath(this.paths(), file);
    return this.modulesRead() ? goPath(this.candidates(), goPackage, this.modules()) : undefined;
  });

  protected readonly file = qitsResource(REPOSITORY_FILE, () => {
    const path = this.path();
    return path ? this.fileParams(path) : undefined;
  });
  protected readonly opened = computed(() =>
    asFile(this.file.hasValue() ? this.file.value() : undefined),
  );
  /** The lines around the place; undefined until the file is read, and when it has no such line. */
  protected readonly lines = computed(() => {
    const lines = this.file.hasValue()
      ? aroundLine(fileLines(this.opened().content), this.place().line)
      : [];
    return lines.length ? lines : undefined;
  });

  /** Whether every read that could find the code has ended. */
  protected readonly searched = computed(() => {
    if (!this.at() || this.tree.status() === 'error') return true;
    if (!this.tree.hasValue() || !this.modulesRead()) return false;
    return !this.path() || this.file.hasValue() || this.file.status() === 'error';
  });

  constructor() {
    effect(() => {
      for (const { goMod } of this.candidates()) {
        const params = this.fileParams(goMod);
        if (params) untracked(() => this.goMods.read(this.key(goMod), params));
      }
    });
  }

  private key(path: string): string {
    return `${this.sha()} ${path}`;
  }

  private fileParams(path: string) {
    const at = this.at();
    const address = at && githostAddress(at.repository);
    return address && { path: address.path, query: { ...address.query, rev: at.sha, path } };
  }
}
