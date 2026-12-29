import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { ProjectScope } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { Dropdown } from '$ui/components/dropdown/dropdown';

/**
 * "New work item" in the head of the Work section (qits-5892). An item is always of one project: with
 * exactly one chosen in the filter it is a link to that project's create form; otherwise a menu of
 * the projects, the chosen ones first, each a link to its own.
 */
@Component({
  selector: 'app-new-work-item',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown, QitsExit],
  host: { class: 'block shrink-0 text-sm' },
  template: `
    @if (only(); as slug) {
      <a
        class="flex h-7 items-center rounded-md border border-line-strong bg-surface px-2 font-semibold text-fg no-underline hover:bg-surface-muted"
        [qitsExit]="creating.create"
        [exitParams]="{ slug }"
        >New work item</a
      >
    } @else {
      <ui-dropdown
        #menu
        align="end"
        panelLabel="Project of the new work item"
        panelClass="w-64 max-w-[calc(100vw-4rem)] rounded-xl border border-line bg-surface shadow-lg"
        triggerClass="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-line-strong bg-surface px-2 text-sm font-semibold text-fg hover:bg-surface-muted"
      >
        <span dropdown-trigger>New work item</span>
        <span dropdown-trigger aria-hidden="true" class="text-xs text-fg-muted">▾</span>
        <div dropdown-panel class="p-2">
          <p class="m-0 px-2 py-1 text-xs text-fg-muted">In which project?</p>
          <ul class="m-0 max-h-72 list-none overflow-y-auto p-0">
            @for (project of offered(); track project.slug) {
              <li>
                <a
                  class="block truncate rounded px-2 py-1 text-fg no-underline hover:bg-surface-muted"
                  [class.font-semibold]="project.chosen"
                  [title]="project.slug"
                  [qitsExit]="creating.create"
                  [exitParams]="{ slug: project.slug }"
                  (click)="menu.close()"
                  >{{ project.name }}</a
                >
              </li>
            }
          </ul>
        </div>
      </ui-dropdown>
    }
  `,
})
export class NewWorkItem {
  private readonly scope = inject(ProjectScope);
  private readonly selected = inject(SelectedProject);

  protected readonly creating = outcomes('open-work-create', {
    create: exit('projects/:slug/work/create'),
  });

  /** The one project chosen, when there is such a project. */
  protected readonly only = computed(() => {
    const chosen = this.scope.chosen();
    return chosen.length === 1 && !this.scope.unknown().length ? chosen[0] : undefined;
  });

  /** The projects, the chosen ones first, each part by name. */
  protected readonly offered = computed(() => {
    const chosen = new Set(this.scope.chosen());
    return this.selected
      .listed()
      .flatMap(({ slug, name }) =>
        slug ? [{ slug, name: name || slug, chosen: chosen.has(slug) }] : [],
      )
      .sort((a, b) => Number(b.chosen) - Number(a.chosen) || a.name.localeCompare(b.name));
  });
}
