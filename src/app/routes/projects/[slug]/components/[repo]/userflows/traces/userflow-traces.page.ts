import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { QitsApiError, QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import type { UserflowTrace, UserflowTraces } from '$core/maintenance/maintenance.consumes';
import { MAINTENANCE_USERFLOW_TRACES } from '$core/maintenance/maintenance.operations';
import { interactionTitle, traceSummary } from '$core/maintenance/userflow-traces';
import { SelectedProject } from '$core/projects/selected-project';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { UserflowCall } from '$patterns/maintenance/userflow-call/userflow-call';
import type { Action } from '$ui/components/action-button/action';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** No traces yet. */
const NO_TRACES: UserflowTraces = { traces: [], unresolved: [] };

/**
 * A component's userflow traces, at `/projects/<slug>/components/<repo>/userflows/traces`
 * (qits-3318): what each of its UI interactions sets off, read from qits-maintenance
 * (`MAINTENANCE_USERFLOW_TRACES`, `listUserflowTraces?consumer=<repo>`, in the browser only: the
 * server render has no session), which joins the deployed pacts and the providers' golden masters.
 *
 * One row per interaction: its title (from `INTERACTIONS` when the component is this app,
 * `interactionTitle`, its slug beside it; else the slug alone), the routes it happens on and what it
 * reaches (`traceSummary`). A row opens its trace in place, and `?interaction=<slug>` is the one
 * open (written with `replaceUrl`; nothing is read again): the calls, each drawn with what it
 * sets off by `li[app-userflow-call]` (`patterns/maintenance/userflow-call/`): states linking the
 * provider's contract state pages, the events it publishes linking the project's Events page
 * filtered by name, the calls reacting to each, the calls it makes, and the `cycle`,
 * `events not recorded` and `unresolved` marks. What the service could not read at all (a pact
 * jar it could not find) is listed under "Not read", in the service's words.
 *
 * States: loading; a refusal (a 403: staff roles and `qits:agent` only); a failed read with
 * Retry; a component with no UI-triggered interaction in a deployed pact (no traces); a
 * `?interaction=` naming none of them. The repository sidebar keeps Docs current here (the page
 * is linked from its Userflows section).
 *
 * Staleness (qits-1270): no domain event announces a deployment's pacts or a provider's golden
 * masters to this app, so nothing follows live and nothing polls; Refresh reads again.
 */
@Component({
  selector: 'app-userflow-traces-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsField,
    Spinner,
    UserflowCall,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Userflow traces" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          What each UI interaction of {{ repo() }} sets off: the calls it makes, the events they
          publish, who reacts, and what each provider calls in turn.
        </p>
        <p
          class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alert"
          [class.hidden]="!refusal()"
        >
          Reading userflow traces needs a staff role: qits:admin, qits:admin-agent, qits:desk-admin,
          qits:desk, qits:system, qits:agent or qits:ci-run.
        </p>
        <ui-load-failure
          message="This component’s userflow traces could not be read."
          [class.hidden]="state() !== 'error' || refusal()"
          (retry)="traces.reload()"
        />
        <ui-spinner
          [state]="state()"
          class="min-h-48"
          [class.hidden]="state() === 'error'"
          [qitsEntityList]="traces"
        >
          @if (missing(); as slug) {
            <p
              class="mt-0 mb-4 text-sm text-fg-muted"
              [fieldOf]="answer()"
              [qitsField]="marks.traces"
              data-no-interaction
            >
              {{ repo() }} has no traced interaction {{ slug }}.
            </p>
          }
          @if (rows().length) {
            <ul
              class="m-0 flex list-none flex-col divide-y divide-line rounded-md border border-line bg-surface p-0"
              aria-label="Interactions"
            >
              @for (trace of rows(); track trace.interaction) {
                @let open = trace.interaction === opened();
                <li [qitsEntity]="trace" entityKey="interaction" data-trace>
                  <button
                    type="button"
                    class="flex w-full cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-0.5 border-0 bg-transparent px-3 py-2 text-left hover:bg-surface-muted"
                    [attr.aria-expanded]="open"
                    [attr.aria-controls]="'trace-' + trace.interaction"
                    (click)="toggle(trace)"
                  >
                    <span
                      class="font-semibold text-fg"
                      [fieldOf]="trace"
                      [qitsField]="marks.title"
                      >{{ titleOf(trace) }}</span
                    >
                    @if (titleOf(trace) !== trace.interaction) {
                      <span
                        class="font-mono text-xs text-fg-muted"
                        [fieldOf]="trace"
                        qitsField="interaction"
                        >{{ trace.interaction }}</span
                      >
                    }
                    <span
                      class="font-mono text-xs text-fg-soft"
                      [fieldOf]="trace"
                      [qitsField]="marks.routes"
                      >{{ routesOf(trace) }}</span
                    >
                    <span
                      class="ml-auto text-xs text-fg-muted tabular-nums"
                      [fieldOf]="trace"
                      [qitsField]="marks.summary"
                      >{{ summary(trace) }}</span
                    >
                  </button>
                  @if (open) {
                    <ul
                      class="m-0 flex list-none flex-col gap-3 border-t border-line-subtle px-3 py-3"
                      [attr.id]="'trace-' + trace.interaction"
                      [attr.aria-label]="'Trace of ' + trace.interaction"
                    >
                      @for (call of trace.calls; track $index) {
                        <li app-userflow-call [call]="call" [slug]="slug()"></li>
                      } @empty {
                        <li class="text-sm text-fg-muted">This interaction makes no call.</li>
                      }
                    </ul>
                  }
                </li>
              }
            </ul>
          } @else {
            <p uiEmptyText class="m-0 px-3 py-8 text-center text-sm text-fg-muted" data-empty>
              {{ repo() }} has no UI interaction in a deployed pact, so there is nothing to trace.
            </p>
          }
          @if (unresolved().length) {
            <section aria-labelledby="traces-not-read" class="mt-6" data-not-read>
              <h2 id="traces-not-read" class="mt-0 mb-2 text-base font-semibold">Not read</h2>
              <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                @for (reason of unresolved(); track reason) {
                  <li
                    class="wrap-anywhere text-danger"
                    [fieldOf]="answer()"
                    [qitsField]="marks.unresolved"
                  >
                    {{ reason }}
                  </li>
                }
              </ul>
            </section>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class UserflowTracesPage {
  private readonly selected = inject(SelectedProject);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /** The component the address names: the consumer traced. */
  protected readonly repo = computed(() => this.params().get('repo') ?? '');
  protected readonly slug = computed(() => this.selected.slug() ?? this.params().get('slug') ?? '');

  /** The interaction the URL opens (`?interaction=`), or none. */
  protected readonly opened = computed(() => this.query().get('interaction') ?? '');

  /** Every interaction of the component with its trace; read once, and on Refresh. */
  protected readonly traces = qitsResource(MAINTENANCE_USERFLOW_TRACES, () => {
    const consumer = this.repo();
    return this.browser && consumer ? { query: { consumer } } : undefined;
  });

  /** The answer, once read; no traces until then. */
  protected readonly answer = computed(
    (): UserflowTraces => (this.traces.hasValue() ? this.traces.value() : undefined) ?? NO_TRACES,
  );

  protected readonly rows = computed(() => this.answer().traces ?? []);
  protected readonly unresolved = computed(() => this.answer().unresolved ?? []);

  /** The `?interaction=` the answer has no trace of, once read; `''` when it has one or none is asked. */
  protected readonly missing = computed(() => {
    const slug = this.opened();
    if (!slug || !this.traces.hasValue()) return '';
    return this.rows().some((trace) => trace.interaction === slug) ? '' : slug;
  });

  /** Whether the read was refused for the viewer's roles. */
  protected readonly refusal = computed(() => {
    if (this.traces.status() !== 'error') return false;
    const error = this.traces.error();
    return error instanceof QitsApiError && error.status === 403;
  });

  protected readonly state = computed(() => loadState(this.traces));

  /** Refresh: reads the traces again. */
  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.traces.reload() },
  ];

  protected readonly marks = MARKS;

  /** Opens `trace` in place (`?interaction=`), or closes it when it is the open one. */
  protected toggle(trace: UserflowTrace): void {
    const interaction = trace.interaction === this.opened() ? null : (trace.interaction ?? null);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { interaction },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** The interaction's title, else its slug. */
  protected titleOf(trace: UserflowTrace): string {
    const slug = trace.interaction ?? '';
    return interactionTitle(this.repo(), slug) ?? slug;
  }

  protected routesOf(trace: UserflowTrace): string {
    return (trace.routes ?? []).map((route) => `/${route}`).join(', ');
  }

  protected summary(trace: UserflowTrace): string {
    return traceSummary(trace);
  }
}

/** The data marks of what the page derives from its read (each a class constant, as the rule reads). */
const MARKS = {
  title: { derived: ['interaction'] },
  traces: { derived: ['traces'] },
  routes: { derived: ['routes'] },
  summary: { derived: ['calls'] },
  unresolved: { derived: ['unresolved'] },
} as const;
