import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, PLATFORM_ID } from '@angular/core';
import { QitsEntity, QitsField, qitsResource } from '@qits/angular';
import { Markdown } from '$ui/components/markdown/markdown';
import { WORK_ITEM } from '$core/work/work.operations';

/**
 * An open issue's description on the Desk (qits-1819), read on its own (`WORK_ITEM`, the issue's
 * `getWork`, through a `qitsResource` in the browser only, qits-2146): the list row has none.
 * Rendered as Markdown through `<ui-markdown>` matching Work Detail (qits-6042), so Markdown
 * links, inline code, lists, GFM autolinks for bare `https://` URLs (qits-5777), and work/text
 * references with their briefs (`[workProject]`, qits-1898) all work identically. Nothing shows
 * until it is read, nor when the read fails.
 *
 * Marks (qits-2141): the issue, by its id, from that read, and its `description`.
 *
 * Staleness (qits-1270): read once per issue shown; no event marks an item's description edited
 * (see `WorkDetailStore`).
 */
@Component({
  selector: 'app-issue-description',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Markdown, QitsEntity, QitsField],
  template: `
    @if (read.hasValue() ? read.value() : undefined; as issue) {
      <ui-markdown
        [qitsEntity]="issue"
        entityKey="qualifiedId"
        [entitySource]="read"
        [fieldOf]="issue"
        qitsField="description"
        [text]="issue.description ?? ''"
        [workProject]="slug()"
      />
    } @else {
      <ui-markdown text="" [workProject]="slug()" />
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
}
