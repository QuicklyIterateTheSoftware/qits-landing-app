import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  stay,
} from '@qits/angular';
import { openProjectDetail } from '$core/projects/project-detail';
import { PROJECT_DETAIL } from '$core/projects/projects.operations';
import { SelectedProject } from '$core/projects/selected-project';
import type { BackupSync, ReconcileReport } from '$core/repositories/repositories.consumes';
import type { DeclaredEntry } from '$core/repositories/repository-records.consumes';
import {
  BACKUP_SYNC,
  DELETE_REPOSITORY,
  RECONCILE_REPOSITORIES,
} from '$core/repositories/repositories.operations';
import { SETUP_REPOSITORIES } from '$core/repositories/repository-records.operations';
import { loadState } from '$core/resources/load-state';
import { BackupAddressPanel } from '$patterns/repositories/backup-address/backup-address';
import { ThemeChoices } from '$patterns/appearance/theme-choices/theme-choices';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';
import { githostAddress, repositoryRef } from '$core/repositories/repository-ref';

/**
 * A project's settings, at `/projects/<slug>/setup`, reached by Settings at the sidebar's foot. It
 * names the project, and holds the theme (qits-2792, the top bar's theme menu until then): System,
 * Light or Dark, under Appearance (`app-theme-choices`). The theme is the browser's, not the
 * project's, so it is shown whether or not the project could be read; with no project open, the
 * same radios sit in the sidebar below Agent configuration. Under Git host, Orphaned repositories opens
 * the repositories the git host stores and no project names (qits-3051); under Repositories, New
 * repository opens the form that adds one to the project, and Reconcile from the wrapper
 * (`RECONCILE_REPOSITORIES`) matches the project's repositories to its `.gitmodules` and reports
 * each entry (qits-3054, from qits-projects-frontend). Below it, the repositories the wrapper does
 * not name (`SETUP_REPOSITORIES`, `declared` false), each with Delete (`DELETE_REPOSITORY`,
 * qits-3087): the first press says the delete also removes its bare repository on the git host and
 * asks again; the second deletes, and the list is read again. Under Backups, Sync backups
 * (`BACKUP_SYNC`, qits-3087) pushes every repository with a backup remote, and says how many it
 * scheduled. Below it, where the project is copied to, set and removed (`app-backup-address`,
 * qits-5776).
 *
 * It reads the project through its own `qitsResource` over `PROJECT_DETAIL` (qits-2146), by its slug
 * once `SelectedProject`'s list holds it, and marks its name (qits-2141).
 *
 * Staleness (qits-1270): no event; qits-projects emits none for a project renamed, so the name is
 * read once per visit. The repositories the wrapper does not name follow a commit to the wrapper's
 * main branch no more than the Components page does: they are read once per visit, after a
 * reconcile and after a delete.
 */
@Component({
  selector: 'app-project-setup-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    BackupAddressPanel,
    EmptyText,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
    ThemeChoices,
  ],
  template: `
    <div class="mx-auto max-w-[60rem] px-6 pt-16 pb-12">
      <ui-spinner [state]="state()" class="min-h-12">
        <h1 class="m-0 text-3xl leading-[1.1] font-bold">Setup</h1>
        @let project = shown();
        <p
          class="mt-2 mb-0 text-fg-muted"
          [qitsEntity]="project"
          entityKey="slug"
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
        <!-- Once the project is read: before then there are no repositories to ask for. -->
        @if (repositoriesAsked()) {
          <h3 id="setup-undeclared" class="mt-6 mb-0 text-base font-semibold">
            Not in the wrapper
          </h3>
          <p class="mt-1 mb-3 text-sm text-fg-muted">
            Repositories of this project that the wrapper does not name. Put the entry back in
            <code>.gitmodules</code> and reconcile, or delete the repository.
          </p>
          <ui-spinner [state]="repositoriesState()" class="min-h-8">
            <ul
              class="m-0 list-none p-0 text-sm"
              aria-labelledby="setup-undeclared"
              [qitsEntityList]="repositories"
            >
              @for (entry of undeclared(); track entry.repository?.id) {
                @if (entry.repository; as repository) {
                  <li
                    class="flex flex-wrap items-center gap-2 border-t border-line-subtle py-1.5"
                    [qitsEntity]="repository"
                    entityKey="id"
                  >
                    <code
                      class="min-w-0 flex-1 break-all"
                      [fieldOf]="repository"
                      qitsField="name"
                      >{{ repository.name }}</code
                    >
                    @if (confirming() === repository.id) {
                      <span
                        class="text-danger"
                        data-delete-warning
                        [fieldOf]="repository"
                        [qitsField]="{ derived: ['name'] }"
                        >Deletes {{ repository.name }} for good, with its bare repository on the git
                        host.</span
                      >
                    }
                    <ui-action-button
                      [action]="deleteAction(repository)"
                      [fieldOf]="repository"
                      [qitsField]="{ derived: ['id'] }"
                    />
                    @if (deleteFailure(); as failure) {
                      @if (failure.id === repository.id) {
                        <p class="m-0 w-full text-danger" role="alert">{{ failure.message }}</p>
                      }
                    }
                  </li>
                }
              }
            </ul>
            <p
              uiEmptyText
              class="m-0 text-sm text-fg-muted"
              [class.hidden]="undeclared().length > 0"
              data-all-declared
            >
              The wrapper names every repository of this project.
            </p>
          </ui-spinner>
        }
      </section>
      <section class="mt-10" aria-labelledby="setup-backups">
        <h2 id="setup-backups" class="m-0 text-lg font-semibold">Backups</h2>
        <p class="mt-1 mb-3 text-sm text-fg-muted">
          Push every repository that has a backup remote to it now.
        </p>
        <ui-action-button [action]="syncAction()" />
        @if (synced(); as synced) {
          <p class="mt-2 mb-0 text-sm text-fg-soft" role="status" data-backups-scheduled>
            {{ synced }}
          </p>
        }
        @if (syncFailure(); as failure) {
          <p class="mt-2 mb-0 text-sm text-danger" role="alert">{{ failure }}</p>
        }
        @if (projectSlug(); as project) {
          <h3 class="mt-6 mb-1 text-base font-semibold">Copy outside of the platform</h3>
          <app-backup-address [project]="project" />
        }
      </section>
    </div>
  `,
})
export class ProjectSetupPage {
  private readonly open = openProjectDetail();

  /** The open project, by its slug. */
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

  /** The project's slug, once the project is read: what the githost is asked by (qits-4946). */
  protected readonly projectSlug = computed(() => this.shown().slug);

  /** The project's repositories, for the ones the wrapper does not name (qits-3087). */
  protected readonly repositories = qitsResource(SETUP_REPOSITORIES, () => {
    const project = this.projectSlug();
    return project ? { path: { project } } : undefined;
  });

  protected readonly repositoriesState = computed(() => loadState(this.repositories));
  /** Whether the repositories are asked for: once the project is read. */
  protected readonly repositoriesAsked = computed(() => !!this.projectSlug());

  /** The repositories the wrapper does not name, as qits-projects says (`declared` false). */
  private readonly declaredAnswer = computed(() =>
    this.repositories.hasValue() ? this.repositories.value() : undefined,
  );
  protected readonly undeclared = computed((): readonly DeclaredEntry[] =>
    undeclaredOf(this.declaredAnswer()?.entries ?? []),
  );

  private readonly deleting = qitsMutation(DELETE_REPOSITORY);
  /** The repository whose Delete was pressed once and waits for the second press. */
  protected readonly confirming = signal<string | null>(null);
  /** The repository whose delete is in flight: one at a time. */
  protected readonly inFlight = signal<string | null>(null);
  /** The last delete that failed, on the row it is about. */
  protected readonly deleteFailure = signal<{ id: string; message: string } | null>(null);

  protected deleteAction(repository: UndeclaredRepository): Action {
    const id = repository.id ?? '';
    return {
      label:
        this.inFlight() === id
          ? 'Deleting…'
          : this.confirming() === id
            ? 'Confirm delete?'
            : 'Delete',
      variant: 'danger',
      disabled: this.inFlight() !== null,
      callback: () => void this.remove(repository),
    };
  }

  /** The first press asks again; the second deletes, then reads the repositories again. */
  protected async remove(repository: UndeclaredRepository): Promise<void> {
    const repoId = repository.id;
    if (!repoId || this.inFlight()) return;
    this.deleteFailure.set(null);
    if (this.confirming() !== repoId) {
      this.confirming.set(repoId);
      return;
    }
    this.confirming.set(null);
    this.inFlight.set(repoId);
    try {
      await this.deleting.run(this.addressOf(repository));
      this.repositories.reload();
    } catch (error) {
      this.deleteFailure.set({ id: repoId, message: refusalOf('delete this repository', error) });
    } finally {
      this.inFlight.set(null);
    }
  }

  /**
   * What the githost is asked to delete: the repository by its name and the project's slug
   * (qits-4946). One without a name has only its id.
   */
  private addressOf(repository: UndeclaredRepository) {
    const ref = repositoryRef(this.projectSlug(), repository.name);
    return ref ? githostAddress(ref) : { path: { repoId: repository.id } };
  }

  private readonly syncing = qitsMutation(BACKUP_SYNC);
  protected readonly syncBusy = signal(false);
  /** How many backups the last Sync scheduled, as a sentence; null before one. */
  protected readonly synced = signal<string | null>(null);
  protected readonly syncFailure = signal<string | null>(null);

  protected readonly syncAction = computed((): Action => ({
    label: this.syncBusy() ? 'Syncing…' : 'Sync backups',
    variant: 'muted',
    disabled: this.syncBusy(),
    callback: () => void this.runSync(),
  }));

  /** Schedules every repository's backup, then says how many. */
  protected async runSync(): Promise<void> {
    const project = this.projectSlug();
    if (!project || this.syncBusy()) return;
    this.syncBusy.set(true);
    this.synced.set(null);
    this.syncFailure.set(null);
    try {
      this.synced.set(scheduledSentence(await this.syncing.run({ path: { project } })));
    } catch (error) {
      this.syncFailure.set(refusalOf('schedule the backups', error));
    } finally {
      this.syncBusy.set(false);
    }
  }

  /** Reconciles, then shows the report or why it failed. */
  protected async runReconcile(): Promise<void> {
    const project = this.projectSlug();
    if (!project || this.reconcileBusy()) return;
    this.reconcileBusy.set(true);
    this.reconcileFailure.set(null);
    this.report.set(null);
    try {
      this.report.set(reportLines(await this.reconcile.run({ path: { project } })));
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

/** A repository the wrapper does not name. */
type UndeclaredRepository = NonNullable<DeclaredEntry['repository']>;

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

/** The entries the wrapper does not name. */
export function undeclaredOf(entries: readonly DeclaredEntry[]): readonly DeclaredEntry[] {
  return entries.filter((entry) => entry.declared === false && !!entry.repository?.id);
}

/** "Scheduled 3 backups." for a Sync's answer. */
export function scheduledSentence(answer: BackupSync | undefined): string {
  const count = answer?.scheduled ?? 0;
  if (count === 0) return 'No repository of this project has a backup remote: nothing to push.';
  return `Scheduled ${count} backup${count === 1 ? '' : 's'}.`;
}

/** "Could not <doing> — 409 <detail>." from a write's refusal (the githost's `detail`). */
export function refusalOf(doing: string, error: unknown): string {
  if (error instanceof QitsApiError) {
    const body = error.error as { detail?: unknown } | null | undefined;
    const message = typeof body?.detail === 'string' && body.detail.trim() ? body.detail : '';
    return `Could not ${doing} — ${[error.status ?? 0, message].filter(Boolean).join(' ')}.`;
  }
  return `Could not ${doing} — the service is unreachable.`;
}

/** What the page shows before the project is read: nothing. */
const NO_PROJECT: { readonly id?: string; readonly name?: string; readonly slug?: string } = {};
