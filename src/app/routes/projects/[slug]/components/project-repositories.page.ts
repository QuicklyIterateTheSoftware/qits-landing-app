import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntityList,
  qitsMutation,
  qitsResource,
  sourceMark,
  type QitsDomainEvent,
} from '@qits/angular';
import { SelectedProject } from '$core/projects/selected-project';
import { ComponentFacts, type RepositoryFacts } from '$core/repositories/component-facts';
import { needsBackupSignIn, signInRepositoryId } from '$core/repositories/remote-login';
import {
  backupOrganisation,
  backupSecretCommand,
  backupTokenNeeded,
  backupTokenUrl,
} from '$core/repositories/backup-token';
import { BACKUP_SYNC } from '$core/repositories/repositories.operations';
import { PROJECT_REPOSITORIES } from '$core/repositories/repository-records.operations';
import { movesWrapper } from '$core/repositories/wrapper-commits';
import { loadState } from '$core/resources/load-state';
import type { RepositoryEntry } from '$core/repositories/repository-records.consumes';
import { repositoryTree } from '$core/repositories/repository-tree';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { TreeFolder } from '$ui/components/tree-folder/tree-folder';
import { RemoteLoginPanel } from '$patterns/repositories/remote-login-panel/remote-login-panel';
import { RepositoryCard } from '$patterns/repositories/repository-card/repository-card';
import { rereadAfterFollowLag } from '$core/events/reread-after-follow-lag';

/**
 * A project's repositories, at `/projects/<slug>/repositories`, laid out like the wrapper's
 * checkout: the wrapper repository on top, then its directories (`components/<component>/…`) with
 * a card per repository, and a repository the wrapper does not mount under "Not in the wrapper".
 * The tree is `repositoryTree` in `core/repositories`; this page only draws it.
 *
 * New repository in the header opens the form that adds one (`open-components-repository-create`,
 * qits-3054). Above the tree, the backup remote's sign-in (qits-1268, ported from qits-projects-frontend's
 * backup panel): when any repository's last backup is `AUTH_REQUIRED`, an alert says so and offers
 * the sign-in terminal; otherwise it is a quieter action in the header. One sign-in fills the
 * shared credential store and so clears every repository's (`signInRepositoryId`: the wrapper's
 * backup remote first). The terminal is `app-remote-login-panel`; when its session ends the page
 * does what the old panel did: reads the repositories again and nudges every backup
 * (`BACKUP_SYNC`, a `qitsMutation`). A refused sync is a quiet note: the backups still
 * run on their own schedule. When a backup says the GitHub token itself is missing or refused
 * (`backupTokenNeeded`, qits-3838), the alert also links GitHub's fine-grained token form prefilled
 * for the backup organisation and names the `qits deployments settings set` that stores it as the
 * project's qits-egress-goservice secret (`core/repositories/backup-token.ts`). The old panel also read the list again 3 s after an accepted sync; that
 * was a refresh timer, which qits-1270 forbids, and the githost emits no event for a backup's
 * outcome, so an "Auth needed" turns back into an outcome on the next read.
 *
 * It reads the open project's repositories through its own `qitsResource` over
 * `PROJECT_REPOSITORIES` (qits-2146), in the browser only (the server render has no session), and
 * marks them (qits-2141): the tree lists that read, each card marks its repository. What each tile
 * shows beside its repository's row (tech stack, lines of code, artifacts, deployment, last
 * release; qits-3653) is `ComponentFacts`, read once for the page and joined per tile; its doc
 * comment holds those reads' staleness.
 *
 * Staleness (qits-1270): `SCMPublishCommit` to the open project's wrapper on its main branch → the
 * project's repositories (the resource's `refreshOn`, narrowed by `movesWrapper`; see
 * `wrapper-commits.ts` for the gaps: no event for a repository created,
 * renamed or deleted, nor for a backup's outcome). The cards show no branch,
 * commit or version, so `SCMPublishCommit` on other repositories, `SCMPublishTag`,
 * `SCMDeleteBranch` and `SCMRelease` change nothing here.
 */
@Component({
  selector: 'app-project-repositories-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    ActionButton,
    PageLayoutComponent,
    QitsEntityList,
    RemoteLoginPanel,
    Spinner,
    TreeFolder,
    RepositoryCard,
  ],
  host: { class: 'block' },
  providers: [ComponentFacts],
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Components" [actions]="headerActions()">
        @if ((needsSignIn() || tokenNeeded()) && !terminalRepoId()) {
          <div
            class="mb-4 flex flex-col items-start gap-2 rounded-md border border-warning-line bg-warning-soft px-3 py-2.5 text-sm"
            role="alert"
          >
            @if (needsSignIn()) {
              <p class="m-0 text-warning-strong">
                The backup remote refused the platform’s credentials.
              </p>
              <p class="m-0 text-warning-strong">
                Sign in once and every repository’s backup works again: the credentials go to the
                platform’s shared store.
              </p>
              @if (signInRepoId()) {
                <ui-action-button [action]="alertSignIn" />
              } @else {
                <p class="m-0 text-warning-strong">
                  No repository of this project has a backup remote to sign in through.
                </p>
              }
            }
            @if (tokenNeeded()) {
              <div
                class="backup-token flex flex-col items-start gap-1.5 text-warning-strong"
                data-qits-source="qits-githost-goservice#listProjectRepositoryRecords"
                data-qits-derived="entries.repository.backupUrl entries.repository.lastBackup wrapper.repositoryId"
              >
                <p class="m-0">
                  The project’s GitHub backup token is missing or was rejected. Create a new
                  fine-grained token, select <strong>All repositories</strong>, then store it and
                  redeploy qits-egress-goservice.
                </p>
                @if (tokenUrl(); as url) {
                  <a
                    class="font-medium underline"
                    [href]="url"
                    [attr.title]="'A fine-grained token owned by ' + backupOrg()"
                    target="_blank"
                    rel="noopener noreferrer"
                    >Create the prefilled token on GitHub</a
                  >
                } @else {
                  <p class="m-0">
                    No backup url names a GitHub organisation to prefill the token for.
                  </p>
                }
                <code class="block max-w-full font-mono text-xs break-all">{{
                  secretCommand()
                }}</code>
              </div>
            }
          </div>
        }
        @if (terminalRepoId(); as repositoryId) {
          <app-remote-login-panel
            class="mb-6"
            [repositoryId]="repositoryId"
            (ended)="signInEnded()"
            (closed)="terminalRepoId.set(null)"
          />
        }
        @if (syncNote(); as note) {
          <p
            class="m-0 mb-4 text-sm text-fg-soft"
            role="status"
            data-qits-source="qits-githost-goservice#backupSyncProjectRepositories"
            data-qits-derived="scheduled"
          >
            {{ note }}
          </p>
        }
        <ui-spinner [state]="state()" class="min-h-48">
          <div class="flex flex-col gap-6" [qitsEntityList]="repositories">
            <section aria-label="Wrapper" [class]="tree().wrapper ? 'block' : 'hidden'">
              @if (tree().wrapper; as wrapper) {
                <app-repository-card
                  class="max-w-[24rem]"
                  [entry]="wrapper"
                  [slug]="slug()"
                  [facts]="factsOf(wrapper)"
                />
              }
            </section>

            <ng-template #branch let-nodes let-level="level">
              <div
                class="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-4 gap-y-6 py-2"
              >
                @for (node of nodes; track $index) {
                  @if (node.kind === 'repository') {
                    <app-repository-card
                      [entry]="node.entry"
                      [slug]="slug()"
                      [facts]="factsOf(node.entry)"
                    />
                  }
                }
              </div>
              @for (node of nodes; track $index) {
                @if (node.kind === 'folder') {
                  <ui-tree-folder [name]="node.name" [nameMarks]="folderMarks" [level]="level">
                    <ng-container
                      *ngTemplateOutlet="
                        branch;
                        context: { $implicit: node.children, level: level + 1 }
                      "
                    />
                  </ui-tree-folder>
                }
              }
            </ng-template>

            <section aria-label="Directories">
              <ng-container
                *ngTemplateOutlet="branch; context: { $implicit: tree().nodes, level: 2 }"
              />
            </section>

            <section
              aria-labelledby="repositories-other"
              [class]="tree().other.length ? 'block' : 'hidden'"
            >
              <h2 id="repositories-other" class="mt-0 mb-2 text-sm font-semibold text-fg-soft">
                Not in the wrapper
              </h2>
              <div class="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-4 gap-y-6">
                @for (entry of tree().other; track entry.repository?.id) {
                  <app-repository-card [entry]="entry" [slug]="slug()" [facts]="factsOf(entry)" />
                }
              </div>
            </section>
          </div>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class ProjectRepositoriesPage {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The open project's id, in the browser only: the read waits for it. */
  private readonly projectId = computed(() =>
    this.browser ? this.selected.project()?.id : undefined,
  );

  /** The open project's repositories, read again after a commit to its wrapper's main branch. */
  protected readonly repositories = qitsResource(
    PROJECT_REPOSITORIES,
    () => {
      const projectId = this.projectId();
      return projectId ? { path: { project: projectId } } : undefined;
    },
    { refreshOn: { names: ['SCMPublishCommit'], when: (event) => this.commitsToWrapper(event) } },
  );

  /** Staleness: repositories once more after the githost's follow lag (qits-3387). */
  private readonly repositoriesFollowLag = rereadAfterFollowLag(this.repositories, {
    names: ['SCMPublishCommit'],
    when: (event) => this.commitsToWrapper(event),
  });

  /** What the tiles show beside each repository's row (qits-3653), read once for the page. */
  private readonly facts = inject(ComponentFacts);

  /** Nudges every backup after the sign-in. */
  private readonly sync = qitsMutation(BACKUP_SYNC);

  /** The repositories read, once answered. */
  private readonly answer = computed(() =>
    this.repositories.hasValue() ? this.repositories.value() : undefined,
  );

  /** The open project's slug, for the cards' links. */
  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /**
   * A folder's name is a segment of the wrapper's mount paths (qits-2146): marked derived from the
   * read's `wrapper.entries`, as `repositoryTree` makes the folders of them.
   */
  protected readonly folderMarks = {
    source: sourceMark(PROJECT_REPOSITORIES),
    item: null,
    derived: 'wrapper.entries',
  } as const;

  /** The page's repositories' ids, which the facts' release events are narrowed to. */
  private readonly repositoryIds = computed(
    (): ReadonlySet<string> =>
      new Set((this.answer()?.entries ?? []).flatMap((entry) => entry.repository?.id ?? [])),
  );

  /** The page's repositories' ids and names: a deployment's `repoId` among them names one. */
  private readonly repositoryKeys = computed(
    (): ReadonlySet<string> =>
      new Set(
        (this.answer()?.entries ?? []).flatMap((entry) =>
          [entry.repository?.id, entry.repository?.name].filter((key): key is string => !!key),
        ),
      ),
  );

  /** Each repository's facts, by its id. */
  private readonly factsById = computed((): ReadonlyMap<string, RepositoryFacts> => {
    const entries = this.answer()?.entries ?? [];
    return new Map(
      entries.flatMap((entry) =>
        entry.repository?.id ? [[entry.repository.id, this.facts.of(entry.repository)]] : [],
      ),
    );
  });

  /** A tile's facts: its repository's, by id. */
  protected factsOf(entry: RepositoryEntry): RepositoryFacts | undefined {
    return this.factsById().get(entry.repository?.id ?? '');
  }

  protected readonly tree = computed(() => {
    const repositories = this.answer();
    return repositoryTree(repositories?.entries ?? [], repositories?.wrapper ?? undefined);
  });

  /** Whether any repository's last backup asked for a sign-in. */
  protected readonly needsSignIn = computed(() => needsBackupSignIn(this.answer()?.entries ?? []));

  /** Whether a backup says the project's GitHub backup token is missing or refused (qits-3838). */
  protected readonly tokenNeeded = computed(() => backupTokenNeeded(this.answer()?.entries ?? []));

  /** The project's backup organisation on GitHub, off the backup urls; null when none names one. */
  protected readonly backupOrg = computed(() => {
    const repositories = this.answer();
    return backupOrganisation(repositories?.entries ?? [], repositories?.wrapper?.repositoryId);
  });

  /** GitHub's fine-grained token form, prefilled for the backup organisation and this project. */
  protected readonly tokenUrl = computed(() => {
    const org = this.backupOrg();
    return org && this.slug() ? backupTokenUrl(org, this.slug()) : null;
  });

  /** The command that stores the token as the project's backup secret of qits-egress-goservice. */
  protected readonly secretCommand = computed(() => backupSecretCommand(this.slug()));

  /** The repository the sign-in terminal pushes through; null when none has a backup remote. */
  protected readonly signInRepoId = computed(() => {
    const repositories = this.answer();
    return signInRepositoryId(repositories?.entries ?? [], repositories?.wrapper?.repositoryId);
  });

  /**
   * The repository the open terminal pushes through, or null while it is closed. Fixed when it
   * opens: the re-reads after the session ends can change `signInRepoId`, and a new id would be a
   * new socket, so a new `git push`.
   */
  protected readonly terminalRepoId = signal<string | null>(null);

  /** Opens the sign-in terminal through `signInRepoId`'s repository. */
  private openSignIn(): void {
    this.syncNote.set('');
    this.terminalRepoId.set(this.signInRepoId());
  }

  /** The sign-in in the alert, which shows while a backup asks for it. */
  protected readonly alertSignIn: Action = {
    label: 'Sign in to backup remote',
    variant: 'success',
    callback: () => this.openSignIn(),
  };

  /** The sign-in in the header, while no backup asks for it (the alert offers it otherwise). */
  private readonly headerSignIn: Action = {
    label: 'Sign in to backup remote',
    variant: 'muted',
    callback: () => this.openSignIn(),
  };

  /** New repository: the form that adds one to the project (qits-3054). */
  protected readonly creating = outcomes('open-components-repository-create', {
    create: exit('projects/:slug/setup/create-repository'),
  });

  /** New repository, in the header. */
  private readonly newRepository: Action = {
    label: 'New repository',
    variant: 'muted',
    callback: () => void this.creating.create.go({ slug: this.slug() }),
    outcomes: [this.creating.create],
  };

  /**
   * The header: New repository, and the sign-in when a repository has a backup remote to sign in
   * through.
   */
  protected readonly headerActions = computed((): Action[] => [
    this.newRepository,
    ...(this.signInRepoId() && !this.needsSignIn() && !this.terminalRepoId()
      ? [this.headerSignIn]
      : []),
  ]);

  /** What the nudge after the sign-in came to, for a person; empty before one. */
  protected readonly syncNote = signal('');

  protected readonly state = computed((): LoadState => loadState(this.repositories));

  constructor() {
    this.facts.follow(this.repositoryIds, this.repositoryKeys);
  }

  /** Whether a commit is to the wrapper's main branch, as the repositories read names them. */
  private commitsToWrapper(event: QitsDomainEvent): boolean {
    return movesWrapper(event, this.answer());
  }

  /**
   * The sign-in ended, which says the terminal is gone, not that the sign-in worked. So the list is
   * read again and a sync is nudged: if the credentials landed, the sync is what turns every "Auth
   * needed" back into an outcome; if not, the badges come back unchanged.
   */
  protected async signInEnded(): Promise<void> {
    const projectId = this.selected.project()?.id;
    if (!projectId) return;
    this.repositories.reload();
    const scheduled = await this.sync
      .run({ path: { project: projectId } })
      .then((answer) => (answer ? (answer.scheduled ?? 0) : null))
      .catch(() => null);
    if (scheduled === null) {
      this.syncNote.set(
        'Could not schedule the backups now; they run again on their own schedule.',
      );
      return;
    }
    this.syncNote.set(`Scheduled ${scheduled} backup${scheduled === 1 ? '' : 's'}.`);
  }
}
