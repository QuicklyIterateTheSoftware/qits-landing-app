import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { scanRefs, type ScannedRef } from '$core/refs/scan-refs';
import { QitsWorkBriefs } from '$core/work/work-briefs';
import { QitsTextRef } from './text-ref';
import { QitsWorkRef } from './work-ref';

/**
 * One run of a commit message: text as it is, a work item's qualified id, or another reference (a
 * release request, an idea, a mention).
 */
export type QitsCommitMessageRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'ref'; readonly qualifiedId: string }
  | { readonly kind: 'text-ref'; readonly ref: ScannedRef };

/**
 * `message` split into text and the references it makes (`scanRefs`): the work ids of `project`
 * (its slug, case-sensitive; any other slug stays text, as `UTF-8` must) and its ideas' ids
 * (`qits-i-12`, by the same rule), `idea:<uuid>`, release requests and mentions. Without a project it is all text.
 *
 * `rendered` is for a text node of rendered Markdown, which has no code marks left: `'prose'`, or
 * `'code'` inside a code span or block, where only work ids are references (qits-1898).
 */
export function qitsCommitMessageRuns(
  message: string,
  project: string | undefined,
  rendered?: 'prose' | 'code',
): QitsCommitMessageRun[] {
  if (!message) return [];
  if (!project) return [{ kind: 'text', text: message }];
  const runs: QitsCommitMessageRun[] = [];
  let from = 0;
  for (const ref of scanRefs(message, { rendered: !!rendered })) {
    if (rendered === 'code' && ref.kind !== 'work-item') continue;
    // A package's scope (`@angular/core`) names nobody.
    if (ref.kind === 'mention' && message[ref.end] === '/') continue;
    const slug = slugOf(ref);
    if (slug !== undefined && slug !== project) continue;
    if (ref.start > from) runs.push({ kind: 'text', text: message.slice(from, ref.start) });
    runs.push(
      ref.kind === 'work-item' ? { kind: 'ref', qualifiedId: ref.text } : { kind: 'text-ref', ref },
    );
    from = ref.end;
  }
  if (from < message.length) runs.push({ kind: 'text', text: message.slice(from) });
  return runs;
}

/** The project slug an id spells, `<slug>-<n>` or `<slug>-i-<n>`; none for any other reference. */
function slugOf(ref: ScannedRef): string | undefined {
  if (ref.kind === 'work-item') return ref.text.replace(/-\d+$/, '');
  if (ref.kind === 'idea' && !ref.text.startsWith('idea:')) return ref.text.replace(/-i-\d+$/, '');
  return undefined;
}

/**
 * A commit message — usually its subject — with every work id of `project` in it drawn as a
 * `<qits-work-ref>` and every release request, idea and mention as a `<qits-text-ref>`. Not for use
 * inside a link: it draws links of its own.
 */
@Component({
  selector: 'qits-commit-message',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsTextRef, QitsWorkRef],
  template: `@for (run of runs(); track $index) {
    @if (run.kind === 'ref') {
      <qits-work-ref [project]="project()" [qualifiedId]="run.qualifiedId" />
    } @else if (run.kind === 'text-ref') {
      <qits-text-ref [project]="project() ?? ''" [ref]="run.ref" />
    } @else {
      <ng-container>{{ run.text }}</ng-container>
    }
  }`,
  styles: `
    :host {
      display: inline;
    }
  `,
})
export class QitsCommitMessage {
  /** The message, as git has it. */
  readonly message = input<string>('');
  /** The slug of the project the message belongs to; none means plain text. */
  readonly project = input<string | undefined>(undefined);

  private readonly briefs = inject(QitsWorkBriefs);

  protected readonly runs = computed(() => {
    const project = this.project();
    const runs = qitsCommitMessageRuns(this.message() ?? '', project);
    if (project) {
      for (const run of runs) if (run.kind === 'ref') this.briefs.request(project, run.qualifiedId);
    }
    return runs;
  });
}
