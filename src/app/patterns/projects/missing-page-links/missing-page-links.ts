import { ChangeDetectionStrategy, Component } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';

/**
 * Where the page of an address that does not exist leads to (qits-5892): the work and the releases
 * of all projects. Any unknown address below a project shows it, so it belongs to no route of its
 * own and its outcomes are declared here, app-wide, not in the page's directory: that one names
 * `projects/:slug`, which is another page.
 */
@Component({
  selector: 'app-missing-page-links',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsExit],
  host: { class: 'block' },
  template: `
    <ul class="m-0 flex list-none gap-6 p-0 text-sm">
      <li><a class="text-accent" [qitsExit]="opening.work">Work</a></li>
      <li><a class="text-accent" [qitsExit]="opening.releases">Releases</a></li>
    </ul>
  `,
})
export class MissingPageLinks {
  protected readonly opening = outcomes('leave-missing-page', {
    work: exit('work'),
    releases: exit('releases'),
  });
}
