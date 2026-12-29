import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  QitsApiError,
  type QitsDomainEvent,
  QitsEntity,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { BUMP_EVENTS } from '$core/maintenance/bump-events';
import type { RepositoryDetail } from '$core/maintenance/maintenance.consumes';
import { MAINTENANCE_REPOSITORY } from '$core/maintenance/maintenance.operations';
import { namesRepository, repositoryStatusTone } from '$core/maintenance/repository-maintenance';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { isMissing } from '$core/resources/resource-family';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import {
  PinTableComponent,
  pinTables,
  type PinTables,
} from '$patterns/maintenance/pin-table/pin-table';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** No repository answer (yet). */
const NO_PINS: PinTables = {
  internal: { pins: [], transitives: 0, behind: [] },
  external: { pins: [], transitives: 0, behind: [] },
  other: { pins: [], transitives: 0, behind: [] },
};

/** Whether the read was refused for the viewer's roles. */
function refused(read: { status(): string; error(): unknown }): boolean {
  if (read.status() !== 'error') return false;
  const error = read.error();
  return error instanceof QitsApiError && error.status === 403;
}

/**
 * What one repository depends on, at `/projects/<slug>/components/<repo>/depends-on` (qits-2489,
 * the top half of qits-2334's maintenance repository page, which replaced
 * qits-maintenance-frontend's `repositories/:name`): the repository sidebar's Depends on entry.
 * Reached from the sidebar, and from a repository name on the adoption and Dependents pages
 * (`MaintenanceRepositoryLinks`).
 *
 * Reads one operation, in the browser only (the server has no session), through `qitsResource`,
 * keyed by the repository's name (no project filter: the name is the whole address): the
 * repository (`MAINTENANCE_REPOSITORY`, `getRepository`). The Recent bumps panel is gone
 * (qits-4336): its source, qits-maintenance's bump table, is no longer written.
 *
 * - Heading: the name, the status as a chip (`OK`, `ABSENT`, `UNDECLARED` or any other word), the
 *   last scan as a relative time, and the scan's `message` as plain text. No Groups panel: every
 *   group is NONE or RETIRED since qits-1133.
 * - Pins: Internal and External tables, pending pins first (the service's `pending`), each with
 *   its dependency (name, ecosystem), version, latest and manifest; under each, only its behind
 *   transitives, captioned with the total ("817 transitives, 11 behind"). REACTOR and UNRESOLVED
 *   pins sit in a collapsed disclosure with their count. None at all: "No pins were read for
 *   <name>."
 *
 * States: loading; a 404 on the repository is "No repository <name> in the inventory." and nothing
 * else; a 403 a refusal (only qits:admin, admin-agent, desk-admin, desk, system and agent may read
 * it); any other failure offers Retry. Marks (qits-2141): the repository is an entity by its `name`, each pin by
 * manifest, ecosystem and name, and each behind transitive by what it is and its `via`.
 *
 * Staleness (qits-1270): `BUMP_EVENTS` naming this repository (`namesRepository`) → the repository,
 * debounced; never a timer. Refresh reads it again.
 */
@Component({
  selector: 'app-repository-depends-on-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    LoadFailure,
    PinTableComponent,
    PageLayoutComponent,
    QitsEntity,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Depends on" [actions]="actions">
        <p
          class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alert"
          [class.hidden]="!refusal()"
        >
          Reading a repository needs a staff role: qits:admin, qits:admin-agent, qits:desk-admin,
          qits:desk, qits:system or qits:agent.
        </p>
        <ui-load-failure
          message="This repository could not be read."
          [class.hidden]="state() !== 'error' || refusal()"
          (retry)="refresh()"
        />
        @if (missing()) {
          <p class="m-0 px-3 py-8 text-center text-sm text-fg-muted" data-missing>
            No repository {{ name() }} in the inventory.
          </p>
        }
        <ui-spinner
          [state]="state()"
          class="min-h-48"
          [class.hidden]="state() === 'error' || missing()"
        >
          @if (shown(); as repo) {
            <article
              [qitsEntity]="repo"
              entityKey="name"
              [entitySource]="repository"
              data-repository
            >
              <header class="mb-6">
                <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2
                    class="m-0 font-mono text-lg font-semibold break-all text-fg"
                    [fieldOf]="repo"
                    qitsField="name"
                  >
                    {{ repo.name }}
                  </h2>
                  <ui-chip
                    [label]="repo.status ?? 'unknown'"
                    [tone]="statusTone(repo.status)"
                    [fieldOf]="repo"
                    [qitsField]="marks.status"
                    data-status
                  />
                  <span
                    class="text-sm text-fg-muted"
                    [title]="instant(repo.lastScanAt)"
                    [fieldOf]="repo"
                    [qitsField]="marks.lastScanAt"
                    data-scanned
                    >scanned {{ ago(repo.lastScanAt) }}</span
                  >
                </div>
                @if (repo.message) {
                  <p
                    class="mt-2 mb-0 text-sm wrap-anywhere text-fg-soft"
                    [fieldOf]="repo"
                    qitsField="message"
                    data-message
                  >
                    {{ repo.message }}
                  </p>
                }
              </header>

              <section aria-labelledby="repository-pins" class="mb-8" data-pins>
                <h3 id="repository-pins" class="mt-0 mb-3 text-base font-semibold">Pins</h3>
                @if (noPins()) {
                  <p
                    class="m-0 text-sm text-fg-muted"
                    [fieldOf]="repo"
                    [qitsField]="marks.pins"
                    data-no-pins
                  >
                    No pins were read for
                    <span [fieldOf]="repo" qitsField="name">{{ repo.name }}</span
                    >.
                  </p>
                } @else {
                  <div class="mb-6" data-pin-table="internal">
                    <h4 class="mt-0 mb-2 text-sm font-semibold text-fg">
                      Internal
                      <span
                        class="font-normal text-fg-muted"
                        [fieldOf]="repo"
                        [qitsField]="marks.pins"
                        >· {{ tables().internal.pins.length }}</span
                      >
                    </h4>
                    <app-pin-table
                      title="Internal"
                      noun="internal"
                      [pins]="tables().internal.pins"
                      [transitives]="tables().internal.transitives"
                      [behind]="tables().internal.behind"
                      [repository]="repo"
                    />
                  </div>
                  <div class="mb-6" data-pin-table="external">
                    <h4 class="mt-0 mb-2 text-sm font-semibold text-fg">
                      External
                      <span
                        class="font-normal text-fg-muted"
                        [fieldOf]="repo"
                        [qitsField]="marks.pins"
                        >· {{ tables().external.pins.length }}</span
                      >
                    </h4>
                    <app-pin-table
                      title="External"
                      noun="external"
                      [pins]="tables().external.pins"
                      [transitives]="tables().external.transitives"
                      [behind]="tables().external.behind"
                      [repository]="repo"
                    />
                  </div>
                  @if (tables().other.pins.length) {
                    <details class="mt-2" data-other-pins>
                      <summary
                        class="cursor-pointer text-sm text-fg-muted"
                        [fieldOf]="repo"
                        [qitsField]="marks.pins"
                      >
                        Reactor and unresolved pins ({{ tables().other.pins.length }})
                      </summary>
                      <app-pin-table
                        class="mt-2"
                        title="Reactor and unresolved"
                        noun="reactor or unresolved"
                        [pins]="tables().other.pins"
                        [transitives]="tables().other.transitives"
                        [behind]="tables().other.behind"
                        [repository]="repo"
                      />
                    </details>
                  }
                }
              </section>
            </article>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class RepositoryDependsOnPage {
  private readonly route = inject(ActivatedRoute);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  /** The repository the address names. */
  protected readonly name = computed(() => this.params().get('repo') ?? '');

  /** The bump events that concern this repository: the repository read again. */
  private readonly refreshOn = {
    names: BUMP_EVENTS,
    when: (event: QitsDomainEvent) => namesRepository(event, this.name()),
  };

  /** The repository's name, in the browser only: the read waits for it. */
  private readonly path = computed(() => {
    const name = this.name();
    return this.browser && name ? { path: { name } } : undefined;
  });

  /** The repository, read again after the bump events naming it. */
  protected readonly repository = qitsResource(MAINTENANCE_REPOSITORY, () => this.path(), {
    refreshOn: this.refreshOn,
  });

  /** The repository as the page shows it: read, and the one the address names. */
  protected readonly shown = computed((): RepositoryDetail | undefined => {
    const repository = this.repository.hasValue() ? this.repository.value() : undefined;
    return repository && repository.name === this.name() ? repository : undefined;
  });

  protected readonly tables = computed(() => {
    const repository = this.shown();
    return repository ? pinTables(repository) : NO_PINS;
  });

  /** Whether the repository has no pin of any kind. */
  protected readonly noPins = computed(() => (this.shown()?.pins ?? []).length === 0);

  /** No such repository: a 404 on the repository read. */
  protected readonly missing = computed(() => isMissing(this.repository));

  /** Whether the read was refused for the viewer's roles. */
  protected readonly refusal = computed(() => refused(this.repository));

  /** The repository read: failed (but for a 404, which is {@link missing}), loaded once read. */
  protected readonly state = computed((): LoadState => {
    return this.missing() ? 'loading' : loadState(this.repository);
  });

  /** Refresh: reads the repository again. */
  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.refresh() },
  ];

  protected refresh(): void {
    this.repository.reload();
  }

  protected readonly marks = MARKS;
  protected readonly statusTone = repositoryStatusTone;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string | null | undefined) => formatRelativeTime(iso);
}

/** The data marks of what the page derives from its reads (each a class constant, as the rule reads). */
const MARKS = {
  status: { derived: ['status'] },
  lastScanAt: { derived: ['lastScanAt'] },
  pins: { derived: ['pins'] },
} as const;
