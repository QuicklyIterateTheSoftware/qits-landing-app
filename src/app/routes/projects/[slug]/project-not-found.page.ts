import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SelectedProject } from '$core/projects/selected-project';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { MissingPageLinks } from '$patterns/projects/missing-page-links/missing-page-links';

/**
 * Any address below a project that no page has (qits-5892), as the old `/projects/<slug>/work` and
 * `/projects/<slug>/releases`: it says that the page does not exist, names the address, and links to
 * the two sections that moved to the root (`app-missing-page-links`). It redirects nothing, and guesses no new address.
 */
@Component({
  selector: 'app-project-not-found-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MissingPageLinks, PageLayoutComponent],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-6 pb-12">
      <app-page-layout title="This page does not exist">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          Nothing is at <code class="text-fg wrap-anywhere">{{ address() }}</code
          >. The work and the releases of all projects are at:
        </p>
        <app-missing-page-links />
      </app-page-layout>
    </div>
  `,
})
export class ProjectNotFoundPage {
  private readonly selected = inject(SelectedProject);

  /** The address without its query and fragment. */
  protected readonly address = computed(() => this.selected.url().split(/[?#]/)[0]);
}
