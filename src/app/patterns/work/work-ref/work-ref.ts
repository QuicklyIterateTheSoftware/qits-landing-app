import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { SelectedProject } from '$core/projects/selected-project';
import { SelectedWork } from '$core/work/selected-work';
import { projectOfItem } from '$core/work/work-ids';
import { WORK_MARKS } from '$core/work/work-marks';
import { Popover } from '$ui/components/popover/popover';
import { Tag } from '$ui/components/tag/tag';
import { TagLink } from '$ui/components/tag-link/tag-link';

/**
 * A reference to a work item by its qualified id: a tag "<Archetype>: <id>" (e.g. "Ticket:
 * qits-622"; just the id while the item is not known) that links to the item's page,
 * `/projects/<slug>/work/detail/<id>`, in the item's own project (qits-5428). An id rather than a title, because titles are often too
 * long for a tag.
 *
 * While the pointer or the focus is on it, a popover previews the item: its id, archetype and
 * status, and its title. The item comes from `SelectedWork`, which the work pages load already, so
 * the preview costs no request; an item of another project is not in it and shows its id alone. The popover is always rendered and switched by CSS, so the
 * server and the browser render the same markup.
 *
 * On a finger or a pen (`tapToOpen`, as `@qits/ui-components`' `<qits-work-ref>` in a commit
 * subject): a tap opens the preview without following the tag's link; a second tap, or a press
 * outside, closes it. The id in the preview is the link to the item's page.
 *
 * Both links are declared exits (epic qits-2000): `open-work-ref-tag` `open` (the tag) and
 * `openFromPreview` (the preview's id).
 *
 * `display: contents`, so the tag is itself the item of the row it is put in (`[lane-tags]`, say).
 */
@Component({
  selector: 'app-work-ref',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Popover, QitsExit, Tag, TagLink],
  host: { class: 'contents' },
  template: `
    <ui-popover #popover tapToOpen>
      <ui-tag-link
        [attr.data-qits-source]="marks.source"
        [attr.data-qits-item]="itemMark()"
        data-qits-derived="archetype qualifiedId"
        [label]="label()"
        [exit]="opening.open"
        [exitParams]="params()"
        [describedBy]="popover.panelId()"
      />
      <div
        popover-content
        class="flex w-72 flex-col gap-1"
        [attr.data-qits-source]="marks.source"
        [attr.data-qits-item]="itemMark()"
      >
        <div class="flex items-center gap-2 text-xs text-fg-muted">
          <a
            class="font-mono hover:underline"
            data-qits-field="qualifiedId"
            [qitsExit]="opening.openFromPreview"
            [exitParams]="params()"
            >{{ qualifiedId() }}</a
          >
          <span data-qits-derived="archetype" [class.hidden]="!archetype()">{{ archetype() }}</span>
          <ui-tag data-qits-derived="status" [label]="status()" [class.hidden]="!status()" />
        </div>
        <p class="m-0 font-semibold" data-qits-field="title" [class.hidden]="!entry()?.title">
          {{ entry()?.title }}
        </p>
      </div>
    </ui-popover>
  `,
})
export class WorkRef {
  /** The item's qualified id, e.g. `qits-622`. */
  readonly qualifiedId = input.required<string>();

  private readonly work = inject(SelectedWork);
  private readonly selected = inject(SelectedProject);

  protected readonly entry = computed(() =>
    this.work.entries().find((e) => e.qualifiedId === this.qualifiedId()),
  );

  /** The archetype as a word: `TICKET` is "Ticket". */
  protected readonly archetype = computed(() => {
    const archetype = this.entry()?.archetype ?? '';
    return archetype.charAt(0) + archetype.slice(1).toLowerCase();
  });

  protected readonly label = computed(() =>
    this.archetype() ? `${this.archetype()}: ${this.qualifiedId()}` : this.qualifiedId(),
  );

  protected readonly opening = outcomes('open-work-ref-tag', {
    open: exit('projects/:slug/work/detail/:id'),
    openFromPreview: exit('projects/:slug/work/detail/:id'),
  });

  /** The item's page's params: its id names its project. */
  protected readonly params = computed(() => ({
    slug: projectOfItem(this.qualifiedId()) ?? this.selected.slug() ?? '',
    id: this.qualifiedId(),
  }));

  /** The data marks of the item it shows (`work-marks.ts`): none while the work does not hold it. */
  protected readonly marks = WORK_MARKS;
  protected readonly itemMark = computed(() => {
    const entry = this.entry();
    return entry ? WORK_MARKS.item(entry) : null;
  });

  protected readonly status = computed(() => this.entry()?.status?.toLowerCase() ?? '');
}
