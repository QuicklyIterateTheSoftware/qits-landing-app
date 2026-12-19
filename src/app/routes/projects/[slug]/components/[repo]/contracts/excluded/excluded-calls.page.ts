import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { ContractsBundles } from '$core/contracts/contracts-bundles';
import { CONTRACTS_MARKS } from '$core/contracts/contracts-marks';
import { bundleOf } from '$core/contracts/contracts-view';
import {
  excludedCount,
  excludedRows,
  guardLabel,
  mirrorGroups,
  type ExcludedRow,
  type MirrorGroup,
} from '$core/contracts/excluded-calls';
import { ContractsCatalog } from '$core/ui-builder/contracts-catalog';
import { ContractsFrame } from '$patterns/contracts/contracts-frame/contracts-frame';

/** What the page shows of the bundle's excluded calls. */
type ExcludedView =
  | { readonly status: 'loading' }
  | {
      readonly status: 'loaded';
      /** The report's rows; null when the report could not be read. */
      readonly rows: readonly ExcludedRow[] | null;
      /** Whether the version publishes a report at all. */
      readonly reported: boolean;
      readonly guard: string | null;
      /** The call sites `contracts.json` counts; null when it could not be read. */
      readonly callSites: number | null;
      /** The mirror's exclusions by provider; null when `contracts.json` could not be read. */
      readonly mirror: readonly MirrorGroup[] | null;
      /** Nothing excluded anywhere, and both files read (or not published). */
      readonly empty: boolean;
    };

/**
 * The outbound API calls a repository's contracts guard excludes (qits-3877), at
 * `/projects/<slug>/components/<repo>/contracts/excluded`, the contracts frame's Excluded calls tab:
 *
 * - every call site, library or exempt library the guard's report (`excluded-calls.json`) lists,
 *   one row each: its name and each place it is called from, its kind, why it is excluded and how
 *   many calls the guard found; an exclusion that no longer matches any call is marked stale and
 *   listed last (`excludedRows`);
 * - the providers' operations the contract mirror leaves out (`contracts.json`'s `excluded.mirror`),
 *   by provider, `*` read as "all operations" (`mirrorGroups`).
 *
 * The bundle is the repository's `@contracts/` site (`ContractsCatalog`, as the contracts list);
 * both files are read through `ContractsBundles` (`readExcluded`, `readSummary`). A version without
 * either file (a 404, a release from before the report) excludes nothing it says; when neither
 * lists anything the page says the repository excludes no outbound call. The tab's count is the
 * one `contracts.json` gives (`excludedCount`), as on the contracts list.
 *
 * Staleness (qits-1270): a release of the repository → the catalog (`ContractsCatalog.follow`); the
 * files are keyed by their version, which never changes, so they never go stale.
 */
@Component({
  selector: 'app-excluded-calls-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ContractsFrame],
  host: { class: 'block' },
  template: `
    <app-contracts-frame
      heading="Excluded calls"
      section="excluded"
      [slug]="slug()"
      [repo]="repo()"
      [lookup]="lookup()"
      [excludedCount]="count()"
    >
      @if (loaded(); as v) {
        <div class="flex flex-col gap-8 text-sm">
          @if (v.empty) {
            <p class="empty m-0 text-fg-soft">{{ repo() }} excludes no outbound API calls.</p>
          } @else {
            <section class="call-sites flex flex-col gap-2" aria-labelledby="excluded-call-sites">
              <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id="excluded-call-sites" class="m-0 text-base font-semibold">Call sites</h2>
                @if (v.callSites !== null) {
                  <span
                    class="call-site-count text-xs text-fg-soft"
                    [attr.data-qits-source]="marks.source"
                    data-qits-derived="excluded.callSites"
                    >{{ v.callSites }} excluded {{ v.callSites === 1 ? 'call site' : 'call sites' }}
                  </span>
                }
                @if (v.guard) {
                  <span
                    class="guard text-xs text-fg-soft"
                    [attr.data-qits-source]="marks.source"
                    data-qits-derived="guard"
                    >{{ v.guard }}</span
                  >
                }
              </div>
              @if (v.rows === null) {
                <p class="report-error m-0 text-danger">
                  Could not read the excluded calls of {{ siteLabel() }}.
                </p>
              } @else if (!v.reported) {
                <p class="no-report m-0 text-fg-soft">
                  {{ siteLabel() }} publishes no report of its excluded call sites.
                </p>
              } @else {
                <table
                  class="excluded w-full border-collapse text-left"
                  [attr.data-qits-source]="marks.source"
                >
                  <thead>
                    <tr class="border-b border-line text-xs text-fg-soft">
                      <th class="py-1 pr-3 font-semibold">Call site</th>
                      <th class="py-1 pr-3 font-semibold">Kind</th>
                      <th class="py-1 pr-3 font-semibold">Reason</th>
                      <th class="py-1 text-right font-semibold">Calls</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of v.rows; track row.key) {
                      <tr
                        class="entry border-b border-line-subtle align-top"
                        [class.text-fg-soft]="row.stale"
                        [attr.data-qits-item]="marks.excluded(row)"
                      >
                        <td class="py-1 pr-3">
                          <span
                            class="name font-mono font-semibold break-all"
                            data-qits-field="name"
                            >{{ row.name }}</span
                          >
                          @if (row.stale) {
                            <span
                              class="stale ml-2 rounded bg-surface-muted px-1.5 text-xs font-semibold text-fg-soft"
                              data-qits-field="stale"
                              title="The exclusion matches no call any more"
                              >stale</span
                            >
                          }
                          @if (row.where.length) {
                            <ul class="where m-0 mt-0.5 list-none p-0" data-qits-field="where">
                              @for (at of row.where; track at) {
                                <li class="font-mono text-xs break-all text-fg-soft">{{ at }}</li>
                              }
                            </ul>
                          }
                        </td>
                        <td class="kind py-1 pr-3 whitespace-nowrap" data-qits-derived="kind">
                          {{ row.kindLabel }}
                        </td>
                        <td class="reason py-1 pr-3" data-qits-field="reason">{{ row.reason }}</td>
                        <td class="count py-1 text-right tabular-nums" data-qits-field="count">
                          {{ row.count }}
                        </td>
                      </tr>
                    } @empty {
                      <tr>
                        <td colspan="4" class="py-2 text-fg-soft">
                          The report lists no call site.
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            </section>

            <section class="mirror flex flex-col gap-2" aria-labelledby="excluded-mirror">
              <h2 id="excluded-mirror" class="m-0 text-base font-semibold">
                Provider operations left out of the mirror
              </h2>
              @if (v.mirror === null) {
                <p class="summary-error m-0 text-danger">
                  Could not read the contracts summary of {{ siteLabel() }}.
                </p>
              } @else {
                <ul
                  class="m-0 flex list-none flex-col gap-3 p-0"
                  [attr.data-qits-source]="marks.source"
                >
                  @for (group of v.mirror; track group.provider) {
                    <li class="provider" [attr.data-qits-item]="marks.provider(group)">
                      <span class="font-mono font-semibold" data-qits-field="provider">{{
                        group.provider
                      }}</span>
                      <ul class="m-0 mt-1 list-none p-0">
                        @for (op of group.rows; track op.operation) {
                          <li class="operation flex flex-wrap gap-x-2">
                            <span
                              class="font-mono text-xs"
                              [class.font-semibold]="op.all"
                              data-qits-derived="operation"
                              >{{ op.label }}</span
                            >
                            <span class="text-xs text-fg-soft" data-qits-derived="reason">{{
                              op.reason
                            }}</span>
                          </li>
                        }
                      </ul>
                    </li>
                  } @empty {
                    <li class="text-fg-soft">The mirror leaves no provider operation out.</li>
                  }
                </ul>
              }
            </section>
          }
        </div>
      } @else {
        <p class="m-0 text-sm text-fg-soft">Reading the excluded calls…</p>
      }
    </app-contracts-frame>
  `,
})
export class ExcludedCallsPage {
  private readonly catalog = inject(ContractsCatalog);
  private readonly bundles = inject(ContractsBundles);
  private readonly route = inject(ActivatedRoute);

  private readonly params = toSignal(
    this.route.paramMap.pipe(
      map((params) => ({ slug: params.get('slug') ?? '', repo: params.get('repo') ?? '' })),
    ),
    { initialValue: { slug: '', repo: '' } },
  );
  protected readonly slug = computed(() => this.params().slug);
  protected readonly repo = computed(() => this.params().repo);

  protected readonly lookup = computed(() => bundleOf(this.catalog.catalog(), this.repo()));

  private readonly site = computed(() => {
    const lookup = this.lookup();
    return lookup.status === 'loaded' ? lookup.site : null;
  });

  protected readonly siteLabel = computed(() => {
    const site = this.site();
    return site ? `${site.site} ${site.version}` : '';
  });

  /** The data marks of the bundle's files (qits-2146; `contracts-marks.ts`). */
  protected readonly marks = CONTRACTS_MARKS;

  private readonly summaryRead = computed(() => {
    const site = this.site();
    return site ? this.bundles.summaryRead(site) : undefined;
  });

  private readonly reportRead = computed(() => {
    const site = this.site();
    return site ? this.bundles.excludedRead(site) : undefined;
  });

  /** The tab's count, as `contracts.json` gives it. */
  protected readonly count = computed(() => {
    const read = this.summaryRead();
    return read?.status === 'loaded' ? excludedCount(read.summary) : undefined;
  });

  protected readonly view = computed((): ExcludedView => {
    const summary = this.summaryRead();
    const report = this.reportRead();
    if (!summary || !report || summary.status === 'loading' || report.status === 'loading') {
      return { status: 'loading' };
    }
    const rows = report.status === 'loaded' ? excludedRows(report.report) : null;
    const callSites =
      summary.status === 'loaded'
        ? summary.summary.callSites
        : summary.status === 'none'
          ? 0
          : null;
    const mirror =
      summary.status === 'loaded'
        ? mirrorGroups(summary.summary.mirror)
        : summary.status === 'none'
          ? []
          : null;
    return {
      status: 'loaded',
      rows: report.status === 'none' ? [] : rows,
      reported: report.status !== 'none',
      guard: report.status === 'loaded' ? guardLabel(report.report.guard) : null,
      callSites,
      mirror,
      empty:
        report.status !== 'error' &&
        summary.status !== 'error' &&
        !rows?.length &&
        !callSites &&
        !mirror?.length,
    };
  });

  /**
   * The view once both files are read; null while they are. An alias of an `@if`, never a `@let`:
   * the frame projects this content conditionally (qits-2504, see `ContractsFrame`).
   */
  protected readonly loaded = computed(() => {
    const view = this.view();
    return view.status === 'loaded' ? view : null;
  });

  constructor() {
    const browser = isPlatformBrowser(inject(PLATFORM_ID));
    if (browser) this.catalog.load();
    effect(() => {
      const site = this.site();
      if (browser && site) {
        untracked(() => {
          this.bundles.readSummary(site);
          this.bundles.readExcluded(site);
        });
      }
    });
    this.catalog.follow(() => this.repo() || undefined, inject(DestroyRef));
  }
}
