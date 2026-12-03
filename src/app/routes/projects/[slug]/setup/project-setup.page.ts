import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  stay,
} from '@qits/angular';
import { openProjectDetail } from '$core/projects/project-detail';
import { PROJECT_DETAIL } from '$core/projects/projects.operations';
import { SelectedProject } from '$core/projects/selected-project';
import type { ReconcileReport } from '$core/repositories/repositories.consumes';
import { RECONCILE_REPOSITORIES } from '$core/repositories/repositories.operations';
import { ThemeChoices } from '$patterns/appearance/theme-choices/theme-choices';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * A project's settings, at `/projects/<slug>/setup`, reached by Settings at the sidebar's foot. It
 * names the project, and holds the theme (qits-2792, the top bar's theme menu until then): System,
 * Light or Dark, under Appearance (`app-theme-choices`). The theme is the browser's, not the
 * project's, so it is shown whether or not the project could be read; with no project open, the
 * same radios sit in the sidebar below Network access. Under Git host, Orphaned repositories opens
 * the repositories the git host stores and no project names (qits-3051); under Repositories, New
 * repository opens the form that adds one to the project, and Reconcile from the wrapper
 * (`RECONCILE_REPOSITORIES`) matches the project's repositories to its `.gitmodules` and reports
 * each entry (qits-3054, from qits-projects-frontend).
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
  imports: [ActionButton, QitsEntity, QitsExit, QitsField, Spinner, ThemeChoices],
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
      <section class="mt-10" aria-labelledby="setup-repositories">
        <h2 id="setup-repositories" class="m-0 text-lg font-semibold">Repositories</h2>
        <p class="mt-1 mb-3 text-sm text-fg-muted">
          Add a repository to this project: created blank on the git host, or attached from a clone
          url.
        </p>
        <a
          class="rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg no-underline hover:bg-surface-muted"
          [qitsExit]="creating.create"
          [exitParams]="{ slug: slug() ?? '' }"
          >New repository →</a
        >
        <p class="mt-6 mb-3 text-sm text-fg-muted">
          The wrapper’s <code>.gitmodules</code> says which repositories are part of the project.
          Reconcile adopts, creates and re-classifies repositories to match it, and reports each
          entry. It deletes nothing: a repository the wrapper does not name is reported as
          UNDECLARED.
        </p>
        <ui-action-button [action]="reconcileAction()" />
        @if (reconcileFailure(); as failure) {
          <p class="mt-2 mb-0 text-sm text-danger" role="alert" data-reconcile-failure>
            {{ failure }}
          </p>
        }
        @if (report(); as lines) {
          <ul class="mt-3 mb-0 list-none p-0 text-sm" aria-label="Reconcile report" data-reconcile>
            @for (line of lines; track $index) {
              <li class="border-t border-line-subtle py-1.5">
                <code>{{ line.subject }}</code>
                <span class="ml-2 font-semibold">{{ line.outcome }}</span>
                @if (line.detail) {
                  <span class="ml-2 text-fg-muted">{{ line.detail }}</span>
                }
                @if (line.warning) {
                  <span class="ml-2 text-danger">{{ line.warning }}</span>
                }
              </li>
            } @empty {
              <li class="text-fg-muted">
                Nothing to do: every entry already matched a repository.
              </li>
            }
          </ul>
        }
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

  /** New repository, under Setup (qits-3054). */
  protected readonly creating = outcomes('open-repository-create', {
    create: exit('projects/:slug/setup/create-repository'),
  });

  /** Reconcile from the wrapper: the report, or the refusal, on this page. */
  protected readonly reconciling = outcomes('reconcile-repositories', {
    reported: stay(),
    refused: stay(),
  });

  private readonly reconcile = qitsMutation(RECONCILE_REPOSITORIES);

  protected readonly reconcileBusy = signal(false);
  /** The last reconcile's report, one line per entry; null before one. */
  protected readonly report = signal<readonly ReportLine[] | null>(null);
  protected readonly reconcileFailure = signal<string | null>(null);

  protected readonly reconcileAction = computed((): Action => ({
    label: this.reconcileBusy() ? 'Reconciling…' : 'Reconcile from the wrapper',
    variant: 'muted',
    disabled: this.reconcileBusy(),
    callback: () => void this.runReconcile(),
    outcomes: [this.reconciling.reported, this.reconciling.refused],
  }));

  private readonly projectId = computed(() => this.shown().id);

  /** Reconciles, then shows the report or why it failed. */
  protected async runReconcile(): Promise<void> {
    const projectId = this.projectId();
    if (!projectId || this.reconcileBusy()) return;
    this.reconcileBusy.set(true);
    this.reconcileFailure.set(null);
    this.report.set(null);
    try {
      this.report.set(reportLines(await this.reconcile.run({ path: { projectId } })));
      this.reconciling.reported.reach();
    } catch {
      this.reconcileFailure.set('The reconcile failed. Nothing was changed by this page.');
      this.reconciling.refused.reach();
    } finally {
      this.reconcileBusy.set(false);
    }
  }

  /** Orphaned repositories, under Setup (qits-3051). */
  protected readonly opening = outcomes('open-orphaned-repositories', {
    orphans: exit('projects/:slug/setup/orphaned-repositories'),
  });
}

/** One line of a reconcile's report, as Setup shows it until the next reconcile. */
export interface ReportLine {
  /** The wrapper path, else the name of a repository the wrapper does not name. */
  readonly subject: string;
  readonly outcome: string;
  /** Its component and archetype. */
  readonly detail: string;
  readonly warning: string;
}

/** A reconcile's answer as the report's lines. */
export function reportLines(report: ReconcileReport | undefined): readonly ReportLine[] {
  return (report?.entries ?? []).map((entry) => ({
    subject: entry.path ?? entry.name ?? 'the wrapper',
    outcome: entry.outcome ?? '',
    detail: [entry.component, entry.archetype].filter(Boolean).join(' · '),
    warning: entry.warning ?? '',
  }));
}

/** What the page shows before the project is read: nothing. */
const NO_PROJECT: { readonly id?: string; readonly name?: string } = {};
