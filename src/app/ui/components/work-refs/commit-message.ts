import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RefKinds, type RefLink } from '$core/refs/ref-kinds';
import { refWords } from '$core/refs/ref-words';
import { QitsWorkBriefs } from '$core/work/work-briefs';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { WorkspaceRef } from '$patterns/workspaces/workspace-ref/workspace-ref';
import { QitsReleaseRequestRef } from './release-request-ref';
import { QitsTextRef } from './text-ref';
import { QitsWorkRef } from './work-ref';

/**
 * One run of a commit message: text as it is, a work item's qualified id with the slug of its
 * project, a release request's qualified id (`<qits-rr-ref>`), a workspace id
 * (`<app-workspace-ref>`), or another reference with the page it leads to; a mention that leads
 * nowhere has none.
 */
export type QitsCommitMessageRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'ref'; readonly text: string; readonly project: string }
  | { readonly kind: 'release-request'; readonly text: string; readonly link: RefLink }
  | {
      readonly kind: 'workspace';
      readonly text: string;
      readonly slotId: number;
      readonly link: RefLink;
    }
  | {
      readonly kind: 'agent';
      readonly text: string;
      readonly agentId: string;
      readonly link: RefLink;
    }
  | { readonly kind: 'text-ref'; readonly text: string; readonly link?: RefLink };

/**
 * `message`, a text of `project` (a slug), split into text and the references it makes: the words
 * `find` knows (`RefKinds`, which holds the rule) and the mentions; the rest stays text, as `UTF-8`
 * must. Without a project it is all text.
 *
 * `rendered` is for a text node of rendered Markdown, which has no code marks left: `'prose'`, or
 * `'code'` inside a code span or block, where only work ids are references (qits-1898).
 */
export function qitsCommitMessageRuns(
  message: string,
  project: string | undefined,
  find: RefKinds['find'],
  rendered?: 'prose' | 'code',
): QitsCommitMessageRun[] {
  if (!message) return [];
  if (!project) return [{ kind: 'text', text: message }];
  const inText = { project, text: message, code: rendered === 'code' };
  const runs: QitsCommitMessageRun[] = [];
  let from = 0;
  for (const word of refWords(message, { rendered: !!rendered })) {
    // A package's scope (`@angular/core`) names nobody.
    if (word.kind === 'mention' && message[word.end] === '/') continue;
    const found = find(word, inText);
    if (!found && (word.kind !== 'mention' || inText.code)) continue;
    if (word.start > from) runs.push({ kind: 'text', text: message.slice(from, word.start) });
    if (found?.kind === 'work-item') {
      runs.push({ kind: 'ref', text: word.text, project: found.project });
    } else if (found?.kind === 'release-request') {
      runs.push({ kind: 'release-request', text: found.qualifiedId, link: found.link });
    } else if (found?.kind === 'workspace') {
      runs.push({ kind: 'workspace', text: word.text, slotId: found.slotId, link: found.link });
    } else if (found?.kind === 'agent') {
      runs.push({ kind: 'agent', text: word.text, agentId: found.agentId, link: found.link });
    } else {
      runs.push({ kind: 'text-ref', text: word.text, link: found?.link });
    }
    from = word.end;
  }
  if (from < message.length) runs.push({ kind: 'text', text: message.slice(from) });
  return runs;
}

/**
 * A commit message (usually its subject), or any other plain text such as a work item's title, with
 * every work id in it drawn as a `<qits-work-ref>` and every other reference as a `<qits-text-ref>`
 * (`RefKinds` says what is one). Not for use inside a link: it
 * draws links.
 */
@Component({
  selector: 'qits-commit-message',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgentName, QitsReleaseRequestRef, QitsTextRef, QitsWorkRef, WorkspaceRef],
  template: `@for (run of runs(); track $index) {
    @if (run.kind === 'ref') {
      <qits-work-ref [project]="run.project" [qualifiedId]="run.text" />
    } @else if (run.kind === 'release-request') {
      <qits-rr-ref [qualifiedId]="run.text" [link]="run.link" />
    } @else if (run.kind === 'workspace') {
      <app-workspace-ref [slotId]="run.slotId" [label]="run.text" [link]="run.link" />
    } @else if (run.kind === 'agent') {
      <app-agent-name [name]="run.text" [agentId]="run.agentId" [lazy]="true" [link]="run.link" />
    } @else if (run.kind === 'text-ref') {
      <qits-text-ref [text]="run.text" [link]="run.link" />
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
  private readonly refs = inject(RefKinds);

  protected readonly runs = computed(() => {
    const runs = qitsCommitMessageRuns(this.message() ?? '', this.project(), (word, text) =>
      this.refs.find(word, text),
    );
    for (const run of runs) {
      if (run.kind === 'ref') this.briefs.request(run.project, run.text);
    }
    return runs;
  });
}
