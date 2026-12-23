import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  QitsTriggers,
  stay,
  type QitsResourceRef,
} from '@qits/angular';
import type { ReleaseDependencyChanges } from '$core/release-requests/changes.consumes';
import {
  manifestDependencies,
  type DependencyChange,
} from '$core/release-requests/release-changes';

/** The read of what the fold's dependency bumps moved (`RELEASE_DEPENDENCY_CHANGES`). */
export type ReleaseDependencyChangesRead = QitsResourceRef<ReleaseDependencyChanges>;

/**
 * What the dependency bumps in a release request's fold moved in one manifest (qits-2913), shown
 * on the Changes tab when that manifest (`path`) is chosen, instead of its text diff: per moved
 * dependency its name, `from → to` and the upstream repository, and per upstream release in
 * between its version, the release request that made it and the tickets that request's changelog
 * names, each with its title.
 *
 * The release request and each ticket are declared exits (`open-dependency-release-request`,
 * `open-dependency-ticket`) into the project qits-projects names for them; without one (an
 * upstream no repository of the estate answers to, a ticket of a retired project) they are plain
 * text. A release whose tickets could not be read says so. An external dependency (no upstream
 * repository) shows only its two versions. "Show the text diff" asks the tab for the manifest's
 * ordinary diff (`showDiff`).
 *
 * The read is the tab's (`read`); this marks what it shows of it (qits-2141): the section is the
 * fold's dependency changes (`qitsEntityList`, by `mergedSha`), each dependency by `name`, each
 * release by `version`, each ticket by `qualifiedId`.
 */
@Component({
  selector: 'app-release-dependency-changes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsEntityList, QitsExit, QitsField, QitsTriggers],
  host: { class: 'block' },
  template: `
    @let set = answer();
    <section
      [attr.aria-label]="'Dependencies ' + path() + ' moves'"
      [qitsEntityList]="read()"
      [qitsEntity]="set"
      entityKey="mergedSha"
    >
      <div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="m-0 font-mono text-sm font-semibold break-all">{{ path() }}</h3>
        <button
          type="button"
          class="cursor-pointer border-0 bg-transparent p-0 text-sm text-accent hover:underline"
          (click)="askDiff()"
          [qitsTriggers]="[showing.shown]"
        >
          Show the text diff
        </button>
      </div>
      <ul class="m-0 flex list-none flex-col gap-3 p-0">
        @for (dependency of dependencies(); track $index) {
          <li
            class="rounded-md border border-line bg-surface px-3 py-2"
            data-dependency
            [qitsEntity]="dependency"
            entityKey="name"
          >
            <p class="m-0 flex flex-wrap items-baseline gap-x-2 text-sm">
              <span
                class="font-mono font-semibold break-all"
                [fieldOf]="dependency"
                qitsField="name"
                >{{ dependency.name }}</span
              >
              <span
                class="font-mono"
                [fieldOf]="dependency"
                [qitsField]="{ derived: ['from', 'to'] }"
                >{{ dependency.from }}<span class="text-fg-faint" aria-hidden="true"> → </span
                >{{ dependency.to }}</span
              >
              @if (dependency.upstreamRepository) {
                <span
                  class="text-xs text-fg-muted"
                  [fieldOf]="dependency"
                  qitsField="upstreamRepository"
                  >from {{ dependency.upstreamRepository }}</span
                >
              }
            </p>
            @if (dependency.upstreamRepository && dependency.versions?.length) {
              <ul class="m-0 mt-1 flex list-none flex-col gap-1 p-0">
                @for (release of dependency.versions ?? []; track release.version) {
                  <li
                    class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm"
                    data-release
                    [qitsEntity]="release"
                    entityKey="version"
                  >
                    <span class="font-mono" [fieldOf]="release" qitsField="version">{{
                      release.version
                    }}</span>
                    @if (release.releaseRequestQualifiedId) {
                      @if (release.releaseRequestProjectSlug) {
                        <a
                          class="font-mono text-accent no-underline hover:underline"
                          [qitsExit]="openRequest.request"
                          [exitParams]="{
                            slug: release.releaseRequestProjectSlug,
                            requestId: release.releaseRequestQualifiedId,
                          }"
                          [fieldOf]="release"
                          [qitsField]="{
                            derived: ['releaseRequestQualifiedId', 'releaseRequestProjectSlug'],
                          }"
                          >{{ release.releaseRequestQualifiedId }}</a
                        >
                      } @else {
                        <span
                          class="font-mono text-fg-soft"
                          [fieldOf]="release"
                          [qitsField]="{
                            derived: ['releaseRequestQualifiedId', 'releaseRequestProjectSlug'],
                          }"
                          >{{ release.releaseRequestQualifiedId }}</span
                        >
                      }
                    }
                    @if (!release.ticketsRead) {
                      <span
                        class="text-xs text-fg-muted"
                        [fieldOf]="release"
                        [qitsField]="{ derived: ['ticketsRead'] }"
                        >tickets could not be read</span
                      >
                    } @else {
                      @for (ticket of release.tickets ?? []; track ticket.qualifiedId) {
                        <span
                          class="inline-flex min-w-0 items-baseline gap-1"
                          data-ticket
                          [qitsEntity]="ticket"
                          entityKey="qualifiedId"
                        >
                          @if (ticket.projectSlug) {
                            <a
                              class="font-mono whitespace-nowrap text-accent no-underline hover:underline"
                              [qitsExit]="openTicket.ticket"
                              [exitParams]="{
                                slug: ticket.projectSlug,
                                id: ticket.qualifiedId ?? '',
                              }"
                              [fieldOf]="ticket"
                              [qitsField]="{ derived: ['qualifiedId', 'projectSlug'] }"
                              >{{ ticket.qualifiedId }}</a
                            >
                          } @else {
                            <span
                              class="font-mono whitespace-nowrap text-fg-soft"
                              [fieldOf]="ticket"
                              [qitsField]="{ derived: ['qualifiedId', 'projectSlug'] }"
                              >{{ ticket.qualifiedId }}</span
                            >
                          }
                          @if (ticket.title) {
                            <span class="text-fg-soft" [fieldOf]="ticket" qitsField="title">{{
                              ticket.title
                            }}</span>
                          }
                        </span>
                      }
                    }
                  </li>
                }
              </ul>
            }
          </li>
        }
      </ul>
    </section>
  `,
})
export class ReleaseDependencyChangesView {
  /** The tab's read of what the fold's dependency bumps moved. */
  readonly read = input.required<ReleaseDependencyChangesRead>();

  /** The chosen manifest: the dependencies whose `manifestPath` it is are shown. */
  readonly path = input.required<string>();

  /** "Show the text diff": the tab shows the manifest's ordinary diff instead. */
  readonly showDiff = output<void>();

  /** "Show the text diff" leaves this view, so its open state is an outcome. */
  protected readonly showing = outcomes('show-dependency-text-diff', { shown: stay() });

  protected readonly openRequest = outcomes('open-dependency-release-request', {
    request: exit('projects/:slug/releases/requests/:requestId'),
  });

  protected readonly openTicket = outcomes('open-dependency-ticket', {
    ticket: exit('projects/:slug/work/detail/:id'),
  });

  /** The read's answer; none until it answered. */
  protected readonly answer = computed(
    (): ReleaseDependencyChanges =>
      (this.read().hasValue() ? this.read().value() : undefined) ?? {},
  );

  /** The dependencies moved in the chosen manifest, in the answer's order. */
  protected readonly dependencies = computed<readonly DependencyChange[]>(() =>
    manifestDependencies(this.answer(), this.path()),
  );

  protected askDiff(): void {
    this.showDiff.emit();
    this.showing.shown.reach();
  }
}
