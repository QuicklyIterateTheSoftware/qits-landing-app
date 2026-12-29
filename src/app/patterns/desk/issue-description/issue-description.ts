import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, PLATFORM_ID } from '@angular/core';
import { QitsEntity, QitsField, qitsResource } from '@qits/angular';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';
import { WORK_ITEM } from '$core/work/work.operations';

/** One piece of an issue's description: plain text (with work/text references) or a bare URL. */
export type IssueDescriptionPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'url'; readonly text: string };

const URL_IN_TEXT = /https?:\/\/[^\s<>()"'`]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

/**
 * Splits `text` into text runs and bare `http(s)://` URLs (qits-5777), stripping trailing sentence
 * punctuation from a URL so links like `https://qits.<domain>/system/egress/secrets#<SECRET>` stay
 * clickable on the Desk as well as in the Work Detail Markdown view.
 */
export function issueDescriptionParts(text: string): readonly IssueDescriptionPart[] {
  if (!text) return [];
  const parts: IssueDescriptionPart[] = [];
  let from = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const start = match.index;
    const raw = match[0];
    const url = raw.replace(TRAILING_PUNCTUATION, '');
    if (!url || url === 'https://' || url === 'http://') continue;
    if (start > from) parts.push({ kind: 'text', text: text.slice(from, start) });
    parts.push({ kind: 'url', text: url });
    from = start + url.length;
  }
  if (from < text.length) parts.push({ kind: 'text', text: text.slice(from) });
  return parts;
}

/**
 * An open issue's description on the Desk (qits-1819), read on its own (`WORK_ITEM`, the issue's
 * `getWork`, through a `qitsResource` in the browser only, qits-2146): the list row has none. The
 * work ids in it are drawn as work references with their briefs (`<qits-commit-message>`,
 * qits-1898), and bare `https://` URLs (such as `/system/egress/secrets#<SECRET>`, qits-5777) are
 * drawn as clickable links. Nothing shows until it is read, nor when the read fails.
 *
 * Marks (qits-2141): the issue, by its id, from that read, and its `description`.
 *
 * Staleness (qits-1270): read once per issue shown; no event marks an item's description edited
 * (see `WorkDetailStore`).
 */
@Component({
  selector: 'app-issue-description',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsCommitMessage, QitsEntity, QitsField],
  template: `
    @if (read.hasValue() ? read.value() : undefined; as issue) {
      <span
        [qitsEntity]="issue"
        entityKey="qualifiedId"
        [entitySource]="read"
        [fieldOf]="issue"
        [qitsField]="marks.description"
      >
        @for (part of parts(issue.description ?? ''); track $index) {
          @if (part.kind === 'url') {
            <a
              class="break-all text-accent underline"
              [href]="part.text"
              target="_blank"
              rel="noopener noreferrer"
              (click)="$event.stopPropagation()"
              >{{ part.text }}</a
            >
          } @else {
            <qits-commit-message [message]="part.text" [project]="slug()" />
          }
        }
      </span>
    } @else {
      <qits-commit-message message="" [project]="slug()" />
    }
  `,
})
export class IssueDescription {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The issue's qualified id. */
  readonly qualifiedId = input.required<string>();
  /** The project's slug, for the work references. */
  readonly slug = input.required<string>();

  /** The issue, in the browser only. */
  protected readonly read = qitsResource(WORK_ITEM, () => {
    const qualifiedId = this.qualifiedId();
    return this.browser && qualifiedId ? { path: { qualifiedId } } : undefined;
  });

  protected readonly parts = issueDescriptionParts;
  protected readonly marks = MARKS;
}

const MARKS = {
  description: { derived: ['description'] },
} as const;
