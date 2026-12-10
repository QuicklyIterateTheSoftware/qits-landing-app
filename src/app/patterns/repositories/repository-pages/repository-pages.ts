import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';

/**
 * A repository's own pages, as buttons (epic qits-2000): Contracts and Entities for a service,
 * UI builder for a frontend or an app (judged by its declared `archetype`, never by its name), and
 * Docs for every repository (qits-2336). Each link is a declared exit of the open project
 * (`slug`): `open-repository-pages` `contracts`, `entities` and `uiBuilder`, and
 * `open-repository-docs` `repository`. The repository's page shows it; the Components tiles link
 * none of these pages (qits-3653).
 */
@Component({
  selector: 'app-repository-pages',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsExit],
  host: { class: 'contents' },
  template: `
    @if (service()) {
      <a [class]="button" [qitsExit]="pages.contracts" [exitParams]="params()">Contracts →</a>
      <a [class]="button" [qitsExit]="pages.entities" [exitParams]="params()">Entities →</a>
    }
    @if (frontend()) {
      <a [class]="button" [qitsExit]="pages.uiBuilder" [exitParams]="params()">UI builder →</a>
    }
    <a [class]="button" [qitsExit]="docs.repository" [exitParams]="params()">Docs →</a>
  `,
})
export class RepositoryPages {
  /** The open project's slug. */
  readonly slug = input.required<string>();
  /** The repository's name. */
  readonly repo = input.required<string>();
  /** Its declared archetype (`SERVICE`, `FRONTEND`, `APP`, …); undefined while unknown. */
  readonly archetype = input<string | null>();

  protected readonly button =
    'rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg no-underline hover:bg-surface-muted';

  protected readonly pages = outcomes('open-repository-pages', {
    uiBuilder: exit('projects/:slug/components/:repo/ui-builder'),
    contracts: exit('projects/:slug/components/:repo/contracts'),
    entities: exit('projects/:slug/components/:repo/entities'),
  });

  protected readonly docs = outcomes('open-repository-docs', {
    repository: exit('projects/:slug/components/:repo/docs'),
  });

  protected readonly params = computed(() => ({ slug: this.slug(), repo: this.repo() }));

  /** A frontend or an app, whose routes the UI builder shows. */
  protected readonly frontend = computed(
    () => this.archetype() === 'FRONTEND' || this.archetype() === 'APP',
  );

  /** A service, whose contracts and entities have pages. */
  protected readonly service = computed(() => this.archetype() === 'SERVICE');
}
