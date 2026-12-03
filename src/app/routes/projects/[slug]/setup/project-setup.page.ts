import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField, qitsResource } from '@qits/angular';
import { openProjectDetail } from '$core/projects/project-detail';
import { PROJECT_DETAIL } from '$core/projects/projects.operations';
import { SelectedProject } from '$core/projects/selected-project';
import { ThemeChoices } from '$patterns/appearance/theme-choices/theme-choices';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * A project's settings, at `/projects/<slug>/setup`, reached by Settings at the sidebar's foot. It
 * names the project, and holds the theme (qits-2792, the top bar's theme menu until then): System,
 * Light or Dark, under Appearance (`app-theme-choices`). The theme is the browser's, not the
 * project's, so it is shown whether or not the project could be read; with no project open, the
 * same radios sit in the sidebar below Network access. Under Git host, Orphaned repositories opens
 * the repositories the git host stores and no project names (qits-3051).
 *
 * It reads the project through its own `qitsResource` over `PROJECT_DETAIL` (qits-2146), by the id
 * `SelectedProject`'s list gives the slug, and marks its name (qits-2141).
 *
 * Staleness (qits-1270): no event; qits-projects emits none for a project renamed, so the name is
 * read once per visit.
 */
@Component({
  selector: 'app-project-setup-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsExit, QitsField, Spinner, ThemeChoices],
  template: `
    <div class="mx-auto max-w-[60rem] px-6 pt-16 pb-12">
      <ui-spinner [state]="state()" class="min-h-12">
        <h1 class="m-0 text-3xl leading-[1.1] font-bold">Setup</h1>
        @let project = shown();
        <p
          class="mt-2 mb-0 text-fg-muted"
          [qitsEntity]="project"
          entityKey="id"
          [entitySource]="detail"
          [fieldOf]="project"
          qitsField="name"
        >
          {{ project.name ?? '' }}
        </p>
      </ui-spinner>
      <section class="mt-10" aria-labelledby="setup-appearance">
        <h2 id="setup-appearance" class="m-0 text-lg font-semibold">Appearance</h2>
        <p class="mt-1 mb-3 text-sm text-fg-muted">
          How qits looks in this browser, for every project.
        </p>
        <app-theme-choices name="theme-setup" />
      </section>
      <section class="mt-10" aria-labelledby="setup-githost">
        <h2 id="setup-githost" class="m-0 text-lg font-semibold">Git host</h2>
        <p class="mt-1 mb-3 text-sm text-fg-muted">What the git host stores, for every project.</p>
        <a
          class="rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg no-underline hover:bg-surface-muted"
          [qitsExit]="opening.orphans"
          [exitParams]="{ slug: slug() ?? '' }"
          >Orphaned repositories →</a
        >
      </section>
    </div>
  `,
})
export class ProjectSetupPage {
  private readonly open = openProjectDetail();

  /** The open project, by its id. */
  protected readonly detail = qitsResource(PROJECT_DETAIL, this.open.params);

  /** The project read; an empty one until it answered. */
  protected readonly shown = computed(
    () => (this.detail.hasValue() ? this.detail.value()?.project : undefined) ?? NO_PROJECT,
  );

  protected readonly state = this.open.state(this.detail);

  /** The open project's slug. */
  protected readonly slug = inject(SelectedProject).slug;

  /** Orphaned repositories, under Setup (qits-3051). */
  protected readonly opening = outcomes('open-orphaned-repositories', {
    orphans: exit('projects/:slug/setup/orphaned-repositories'),
  });
}

/** What the page shows before the project is read: nothing. */
const NO_PROJECT: { readonly id?: string; readonly name?: string } = {};
