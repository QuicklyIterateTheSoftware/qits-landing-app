import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { hasEpicBoard } from '$core/work/epic-board';
import { SelectedWork } from '$core/work/selected-work';
import { SelectedProject } from '$core/projects/selected-project';
import { QitsEntity, QitsField, type QitsResourceRef } from '@qits/angular';
import type { DossierPages, EntityDetail, WorkThread } from '$core/work/work-detail.consumes';
import type { WorkEntry } from '$core/work/work.consumes';
import { Markdown } from '$ui/components/markdown/markdown';
import { ReorderList } from '$ui/components/reorder/reorder';
import { EpicBoard } from '$patterns/work/epic-board/epic-board';
import { FeatureListRow } from '$patterns/work/feature-list-row/feature-list-row';
import { WorkComments } from '$patterns/work/detail/work-comments/work-comments';
import { WorkDossier } from '$patterns/work/detail/work-dossier/work-dossier';

/**
 * An epic's page body: its description (Markdown), its features, its dossier with its figures
 * inline, and its comments. While the epic is on the board (READY_FOR_DEV to VERIFYING), its features are
 * its own board (`app-epic-board`, without the epic's bar: the page names it); otherwise each is a
 * row with its tasks as the lists draw them (`app-feature-list-row`). Picked with `@if`: the body
 * exists only in the browser (the server loads no work, see the work item page).
 */
@Component({
  selector: 'app-epic-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EpicBoard,
    FeatureListRow,
    Markdown,
    QitsEntity,
    QitsField,
    ReorderList,
    WorkComments,
    WorkDossier,
  ],
  host: { class: 'flex flex-col gap-8' },
  template: `
    @if (entity(); as entity) {
      <ui-markdown
        class="max-w-[48rem]"
        [qitsEntity]="entity"
        entityKey="qualifiedId"
        [entitySource]="item()"
        [fieldOf]="entity"
        qitsField="description"
        [text]="entity.description ?? ''"
        [workProject]="slug()"
      />
    } @else {
      <ui-markdown class="max-w-[48rem]" text="" [workProject]="slug()" />
    }
    <section class="flex flex-col gap-4" aria-label="Features">
      <h2 class="m-0 text-base font-semibold text-fg">Features</h2>
      @if (boarded()) {
        <app-epic-board [node]="node()" [header]="false" />
      } @else {
        <!-- A disabled reorder list: a row is an item of one wherever it is drawn (qits-753). -->
        <div
          class="flex-col gap-4 pr-6 [--lane-chin:--spacing(4)]"
          [class]="features().length ? 'flex' : 'hidden'"
          uiReorderList
          reorderDisabled
        >
          @for (feature of features(); track feature.entry.qualifiedId) {
            <app-feature-list-row [node]="feature" />
          }
        </div>
        <p class="m-0 text-sm text-fg-muted" [class.hidden]="features().length">Nothing here</p>
      }
    </section>
    <app-work-dossier [pages]="pages()" [figures]="figures()" />
    <app-work-comments [comments]="comments()" [entry]="entry()" [project]="slug()" />
  `,
})
export class EpicDetail {
  readonly entry = input.required<WorkEntry>();
  /** The item's own read (`WORK_DETAIL`) and its thread (`WORK_COMMENTS`): the page's. */
  readonly item = input.required<QitsResourceRef<EntityDetail>>();
  readonly comments = input.required<QitsResourceRef<WorkThread>>();

  /** The item as read; none until it is in, and after a failed read. */
  protected readonly entity = computed(() => {
    const read = this.item();
    return read.hasValue() ? read.value() : undefined;
  });
  /** Its dossier's pages (`WORK_DOSSIER`): the page's read. */
  readonly pages = input.required<QitsResourceRef<DossierPages>>();
  /** Where each of its figures loads from, by the figure's id (`figuresOf`). */
  readonly figures = input<Readonly<Record<string, string>>>({});

  /** The project's slug: the work ids the text names link with their briefs (qits-1898). */
  protected readonly slug = inject(SelectedProject).slug;

  private readonly work = inject(SelectedWork);

  protected readonly node = computed(() => this.work.graph().nodeOf(this.entry()));
  protected readonly features = computed(() => this.node().children);
  protected readonly boarded = computed(() => hasEpicBoard(this.entry()));
}
