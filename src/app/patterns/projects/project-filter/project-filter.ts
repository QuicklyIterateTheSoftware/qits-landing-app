import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { PROJECT_PARAM, ProjectScope } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { Dropdown } from '$ui/components/dropdown/dropdown';

/** One project the filter offers. */
interface Offered {
  readonly slug: string;
  readonly name: string;
}

/**
 * "Project" above the lists of the Work and Releases sections (qits-5892): which projects they show,
 * any number of them, "All projects" with none chosen. What it chooses is the address's repeated
 * `project` parameter and nothing else (`ProjectScope` reads it back), so it survives a reload, can
 * be bookmarked, and Back undoes a choice. The page's other parameters stay.
 *
 * The panel lists the platform's projects by name, a checkbox each, applied at once. A slug in the
 * address that no project has shows below, with a button that takes it out: the lists show nothing
 * then, never all projects in its place.
 */
@Component({
  selector: 'app-project-filter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown],
  host: { class: 'block min-w-0 text-sm' },
  template: `
    <div class="flex min-w-0 items-center gap-3">
      <span class="shrink-0 text-fg-soft">Project</span>
      <ui-dropdown
        class="min-w-0"
        align="start"
        [label]="'Project: ' + summary()"
        panelLabel="Projects"
        triggerClass="flex h-7 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg hover:bg-surface-muted"
      >
        <span dropdown-trigger class="truncate" data-chosen-projects>{{ summary() }}</span>
        <span dropdown-trigger aria-hidden="true" class="text-xs text-fg-muted">▾</span>
        <div dropdown-panel class="p-2 text-sm">
          <button
            type="button"
            class="mb-1 w-full cursor-pointer rounded border-0 bg-transparent px-2 py-1 text-left text-fg-soft hover:bg-surface-muted hover:text-fg aria-pressed:font-semibold aria-pressed:text-fg"
            [attr.aria-pressed]="!scope.chosen().length"
            (click)="choose([])"
          >
            All projects
          </button>
          <ul class="m-0 max-h-72 list-none overflow-y-auto p-0" aria-label="Projects">
            @for (project of offered(); track project.slug) {
              <li>
                <label
                  class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-fg hover:bg-surface-muted"
                >
                  <input
                    type="checkbox"
                    class="m-0"
                    [value]="project.slug"
                    [checked]="chosen().has(project.slug)"
                    (change)="toggle(project.slug)"
                  />
                  <span class="min-w-0 truncate" [title]="project.slug">{{ project.name }}</span>
                </label>
              </li>
            }
          </ul>
        </div>
      </ui-dropdown>
    </div>
    @for (slug of scope.unknown(); track slug) {
      <p class="mt-3 mb-0 flex flex-wrap items-center gap-2 text-fg" role="status">
        <span class="wrap-anywhere">There is no project “{{ slug }}”.</span>
        <button
          type="button"
          class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
          (click)="toggle(slug)"
        >
          Remove it from the filter
        </button>
      </p>
    }
  `,
})
export class ProjectFilter {
  protected readonly scope = inject(ProjectScope);
  private readonly selected = inject(SelectedProject);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly chosen = computed(() => new Set(this.scope.chosen()));

  /** The platform's projects, by name. */
  protected readonly offered = computed((): readonly Offered[] =>
    this.selected
      .listed()
      .flatMap(({ slug, name }) => (slug ? [{ slug, name: name || slug }] : []))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  /** What is chosen, by name; an unread or unknown project by its slug. */
  protected readonly summary = computed(() => {
    const names = new Map(this.offered().map(({ slug, name }) => [slug, name]));
    const chosen = this.scope.chosen();
    return chosen.length
      ? chosen.map((slug) => names.get(slug) ?? slug).join(', ')
      : 'All projects';
  });

  protected toggle(slug: string): void {
    const chosen = this.scope.chosen();
    this.choose(chosen.includes(slug) ? chosen.filter((one) => one !== slug) : [...chosen, slug]);
  }

  /** Writes `slugs` to the address, in slug order; none takes the parameter out. */
  protected choose(slugs: readonly string[]): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [PROJECT_PARAM]: slugs.length ? [...slugs].sort() : null },
      queryParamsHandling: 'merge',
    });
  }
}
