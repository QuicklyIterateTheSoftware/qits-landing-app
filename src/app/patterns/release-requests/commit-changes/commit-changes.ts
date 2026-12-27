import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import type { CommitChanges, CommitFileDiff } from '$core/code/history.consumes';
import { COMMIT_CHANGES, COMMIT_FILE_DIFF } from '$core/code/history.operations';
import {
  baselineHint,
  baselinePicturePath,
  isShownAsPicture,
  withBaselineLabels,
} from '$core/githost/baseline-ref';
import { imageReads } from '$core/githost/raw-image';
import { ChangedPictures } from '$core/githost/changed-pictures';
import { githostAddress, type AskedRepository } from '$core/repositories/repository-ref';
import { githostRefusal } from '$core/githost/githost-refusal';
import { loadState } from '$core/resources/load-state';
import { ChangeList } from '$ui/components/change-list/change-list';
import { DiffViewer } from '$ui/components/diff-viewer/diff-viewer';
import { ImageDiff } from '$ui/components/image-diff/image-diff';
import { Spinner } from '$ui/components/spinner/spinner';

/** ` <reason>` after a sentence, or nothing without one. */
const suffix = (reason: string | undefined): string => (reason ? ` ${reason}` : '');

/**
 * One commit's changeset (a commit under "What this release folds in", opened): the files it
 * changes against its first parent, and the patch of the file chosen, beside the list on a wide
 * screen and below it on a narrow one. The first file is chosen at first. Read through the
 * component's own `qitsResource`s (qits-2146): the commit's files (`COMMIT_CHANGES`) once, and the
 * chosen file's patch (`COMMIT_FILE_DIFF`) as it is chosen, both from qits-githost (qits-3387;
 * qits-projects' before). A cut list (`truncated`, at most 2000 files of `total`) and a patch over
 * 1 MiB (`truncated`, no `diff`) say so; a refused read says the githost's reason.
 *
 * An image (`isImagePath`, qits-734) shows as images instead of its diff: read through `RawImages`
 * at the first parent and at the commit. Its text diff is not asked for. The first parent is the
 * answer's `parent` (the githost names it), else the page's (`parent`, from the fold's commit
 * list).
 *
 * A screenshot baseline held as a store reference (`.baselines/<image>.ref`, qits-3013) is listed
 * and shown as the image it stands for, read from the artifact store through `RawImages`, with a
 * line saying git holds its reference; a frozen page (`….html.ref`, qits-5501) the
 * same way, drawn as the page; a reference to anything else keeps its text diff.
 *
 * Marks (qits-2141): the list is the commit's files (derived from its read's `files`), the patch
 * is the chosen file (`qitsEntity` by `path`, its own read), an image's sides derived from the
 * files and the commits around it.
 */
@Component({
  selector: 'app-commit-changes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChangeList, DiffViewer, ImageDiff, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <p class="m-0 py-1 text-sm text-danger-strong" [class.hidden]="!changesRefusal()" data-refusal>
      {{ changesRefusal() }}
    </p>
    <ui-spinner [state]="changesState()" class="min-h-12" [qitsEntityList]="changes">
      @let files = answer().files ?? [];
      <p
        class="m-0 py-1 text-xs text-fg-muted"
        [class.hidden]="!answer().truncated"
        [fieldOf]="answer()"
        [qitsField]="{ derived: ['files', 'total', 'truncated'] }"
        data-truncated
      >
        The list was cut: {{ files.length }} of {{ answer().total }} files are shown.
      </p>
      <p
        class="m-0 py-1 text-sm text-fg-muted"
        [class]="changesState() === 'loaded' && files.length === 0 ? 'block' : 'hidden'"
      >
        This commit changes no files against its first parent (a merge shows none).
      </p>
      <div
        class="grid gap-3 md:grid-cols-[minmax(12rem,18rem)_minmax(0,1fr)]"
        [class.hidden]="files.length === 0"
      >
        <ui-change-list
          [entries]="entries()"
          [selected]="selected()"
          [label]="'Files changed by ' + sha()"
          (select)="chosen.set($event)"
          [fieldOf]="answer()"
          [qitsField]="{ derived: ['files'] }"
        />
        @if (image(); as shown) {
          @if (baseline(); as stored) {
            <div class="min-w-0">
              <h3
                class="m-0 font-mono text-sm font-semibold break-all"
                [fieldOf]="answer()"
                [qitsField]="{ derived: ['files'] }"
              >
                {{ stored }}
              </h3>
              <p
                class="m-0 mb-2 text-xs break-all text-fg-muted"
                [fieldOf]="answer()"
                [qitsField]="{ derived: ['files'] }"
              >
                {{ hint(selected()) }}
              </p>
              <ui-image-diff
                [changeType]="shown.changeType"
                [before]="shown.before"
                [after]="shown.after"
                [fieldOf]="answer()"
                [qitsField]="{ derived: ['files', 'parent', 'commit'] }"
              />
            </div>
          } @else {
            <ui-image-diff
              [changeType]="shown.changeType"
              [before]="shown.before"
              [after]="shown.after"
              [fieldOf]="answer()"
              [qitsField]="{ derived: ['files', 'parent', 'commit'] }"
            />
          }
        } @else {
          <p
            class="m-0 py-1 text-sm text-danger-strong"
            [class.hidden]="!diffRefusal()"
            data-diff-refusal
          >
            {{ diffRefusal() }}
          </p>
          <ui-spinner [state]="diffState()" class="min-h-12">
            @let patch = diffAnswer();
            <p
              class="m-0 py-1 text-xs text-fg-muted"
              [class.hidden]="!patch.truncated"
              [fieldOf]="patch"
              qitsField="truncated"
              data-diff-truncated
            >
              This patch is over 1 MiB, so the git host does not show it.
            </p>
            <ui-diff-viewer
              [patch]="patch.diff ?? ''"
              [path]="selected()"
              [qitsEntity]="patch"
              entityKey="path"
              [entitySource]="diff"
              [fieldOf]="patch"
              [qitsField]="{ derived: ['diff', 'path'] }"
            />
          </ui-spinner>
        }
      </div>
    </ui-spinner>
  `,
})
export class CommitChangesView {
  private readonly pictureReads = inject(ChangedPictures);

  readonly repository = input.required<AskedRepository | undefined>();
  readonly sha = input.required<string>();
  /** The commit's first parent, as the fold's commit list names it; none for a root commit. */
  readonly parent = input<string | null | undefined>(undefined);

  /** The file the reader chose; the first file until then. */
  protected readonly chosen = signal<string | null>(null);

  /** The files the commit changes against its first parent. */
  protected readonly changes = qitsResource(COMMIT_CHANGES, () => {
    const repository = this.repository();
    const commitHash = this.sha();
    if (!repository || !commitHash) return undefined;
    const { path, query } = githostAddress(repository);
    return { path: { ...path, commitHash }, query };
  });

  /** The commit's files, once read; none before. */
  protected readonly answer = computed(
    (): Partial<CommitChanges> =>
      (this.changes.hasValue() ? this.changes.value() : undefined) ?? {},
  );

  protected readonly changesState = computed(() => loadState(this.changes));

  /** Why the commit's files could not be read, in the githost's words; empty while they could. */
  protected readonly changesRefusal = computed(() =>
    this.changesState() === 'error'
      ? `This commit’s files could not be read.${suffix(githostRefusal(this.changes.error()))}`
      : '',
  );

  protected readonly selected = computed(
    () => this.chosen() ?? this.answer().files?.[0]?.path ?? '',
  );

  /** The commit's files as listed: a baseline reference by the image it stands for (qits-3013). */
  protected readonly entries = computed(() => withBaselineLabels(this.answer().files ?? []));

  /** The image the chosen file stands for, when it is a baseline reference; null otherwise. */
  protected readonly baseline = computed(() => baselinePicturePath(this.selected()));

  protected readonly hint = baselineHint;

  /** The chosen file's patch, unless it is an image or a reference to one (read as bytes instead). */
  protected readonly diff = qitsResource(COMMIT_FILE_DIFF, () => {
    const repository = this.repository();
    const commitHash = this.sha();
    const path = this.selected();
    if (!repository || !commitHash || !path || isShownAsPicture(path)) return undefined;
    const address = githostAddress(repository);
    return { path: { ...address.path, commitHash }, query: { ...address.query, path } };
  });

  /** The chosen file's patch, once read; none before (and none drawn while none is chosen). */
  protected readonly diffAnswer = computed(
    (): Partial<CommitFileDiff> => (this.diff.hasValue() ? this.diff.value() : undefined) ?? {},
  );

  /** The patch's spinner: nothing to wait for while no patch is asked for. */
  protected readonly diffState = computed(() =>
    this.diff.status() === 'idle' ? 'loaded' : loadState(this.diff),
  );

  /** Why the chosen file's patch could not be read, in the githost's words; empty while it could. */
  protected readonly diffRefusal = computed(() =>
    this.diffState() === 'error'
      ? `This file’s patch could not be read.${suffix(githostRefusal(this.diff.error()))}`
      : '',
  );

  /** Where each side of the chosen image is read; null when the chosen file is no image. */
  private readonly imageChange = computed(() => {
    const path = this.selected();
    if (!isShownAsPicture(path)) return null;
    const changes = this.answer();
    const file = changes.files?.find((entry) => entry.path === path);
    if (!file) return null;
    const reads = imageReads(
      file,
      this.repository(),
      changes.parent ?? this.parent(),
      changes.commit ?? this.sha(),
    );
    return { changeType: file.changeType, reads };
  });

  /** The chosen image's sides, as `ui-image-diff` draws them; null when no image is chosen. */
  protected readonly image = computed(() => {
    const change = this.imageChange();
    if (!change) return null;
    return {
      changeType: change.changeType,
      before: this.pictureReads.side(change.reads.before),
      after: this.pictureReads.side(change.reads.after),
    };
  });

  constructor() {
    // An image is read as bytes (`RawImages`), never as a diff.
    effect(() => {
      const image = this.imageChange();
      untracked(() => {
        for (const read of [image?.reads.before, image?.reads.after]) {
          if (read) this.pictureReads.start(read);
        }
      });
    });
  }
}
