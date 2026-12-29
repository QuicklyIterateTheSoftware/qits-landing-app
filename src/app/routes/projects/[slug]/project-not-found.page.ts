import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { SelectedProject } from '$core/projects/selected-project';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';

/**
 * Any address below a project that no page has (qits-5892), as the old `/projects/<slug>/work` and
 * `/projects/<slug>/releases`: it says that the page does not exist, names the address, and links to
 * the two sections that moved to the root. It redirects nothing, and guesses no new address.
 */
@Component({
  selector: 'app-project-not-found-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageLayoutComponent, QitsExit],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-6 pb-12">
      <app-page-layout title="This page does not exist">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          Nothing is at <code class="text-fg wrap-anywhere">{{ address() }}</code
          >. The work and the releases of all projects are at:
        </p>
        <ul class="m-0 flex list-none gap-6 p-0 text-sm">
          <li><a class="text-accent" [qitsExit]="opening.work">Work</a></li>
          <li><a class="text-accent" [qitsExit]="opening.releases">Releases</a></li>
        </ul>
      </app-page-layout>
    </div>
  `,
})
export class ProjectNotFoundPage {
  private readonly selected = inject(SelectedProject);

  protected readonly opening = outcomes('leave-missing-page', {
    work: exit('work'),
    releases: exit('releases'),
  });

  /** The address without its query and fragment. */
  protected readonly address = computed(() => this.selected.url().split(/[?#]/)[0]);
}
