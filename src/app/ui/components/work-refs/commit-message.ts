import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { QitsWorkBriefs } from '$core/work/work-briefs';
import { QitsWorkRef } from './work-ref';

/** One run of a commit message: text as it is, or a work item's qualified id. */
export type QitsCommitMessageRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'ref'; readonly qualifiedId: string };

/**
 * `message` split into text and the work ids of `project` it names — `<slug>-<digits>`, the slug
 * as given (regex-escaped, case-sensitive) and for that slug only.
 */
export function qitsCommitMessageRuns(
  message: string,
  project: string | undefined,
): QitsCommitMessageRun[] {
  if (!message) return [];
  if (!project) return [{ kind: 'text', text: message }];
  const slug = project.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![A-Za-z0-9_-])${slug}-\\d+(?![A-Za-z0-9_])`, 'g');
  const runs: QitsCommitMessageRun[] = [];
  let from = 0;
  for (const match of message.matchAll(pattern)) {
    if (match.index > from) runs.push({ kind: 'text', text: message.slice(from, match.index) });
    runs.push({ kind: 'ref', qualifiedId: match[0] });
    from = match.index + match[0].length;
  }
  if (from < message.length) runs.push({ kind: 'text', text: message.slice(from) });
  return runs;
}

/**
 * A commit message — usually its subject — with every work id of `project` in it drawn as a
 * `<qits-work-ref>`.
 */
@Component({
  selector: 'qits-commit-message',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsWorkRef],
  template: `@for (run of runs(); track $index) {
    @if (run.kind === 'ref') {
      <qits-work-ref [project]="project()" [qualifiedId]="run.qualifiedId" />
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
  /** The slug of the project whose work ids the message spells; none means plain text. */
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
