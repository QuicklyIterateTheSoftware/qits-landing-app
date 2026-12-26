import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import type { PactChange } from '$core/release-requests/changes.consumes';
import { CONTRACT_CHANGES } from '$core/release-requests/changes.operations';
import {
  contractsText,
  interactionsText,
  leftOutReason,
  pactsInOrder,
} from '$core/release-requests/contract-changes';
import { comparedWithMain } from '$core/release-requests/release-changes';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { readAddressOf, sameAddress } from '$core/release-requests/release-request-writes';
import { loadState } from '$core/resources/load-state';
import { StateNames } from '$patterns/release-requests/release-contracts/state-names';
import { ReleasedVersion } from '$patterns/release-requests/released-version/released-version';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

/** How a pact's change is labelled; what is gone stands out. */
const CHANGES: Readonly<
  Record<PactChange['change'], { readonly label: string; readonly tone: ChipTone }>
> = {
  REMOVED: { label: 'REMOVED', tone: 'failed' },
  CHANGED: { label: 'CHANGED', tone: 'neutral' },
  ADDED: { label: 'NEW', tone: 'ok' },
};

/**
 * The contracts a release request changes, on its Reports tab (qits-5227): the provider states its
 * repository declares, which the pacts of others may ask for, and the pacts it writes as consumer.
 * What is removed comes first. Information only, never a gate.
 *
 * Read once per fold, as every answer about one is; what a file could not tell is named with its
 * reason. Names are the repository's own text, of any length.
 *
 * Marks (qits-2141): the section is the read, each pact an entity by its file.
 */
@Component({
  selector: 'app-release-contracts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsField,
    ReleasedVersion,
    RouterLink,
    Spinner,
    StateNames,
  ],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2 text-sm"
      aria-labelledby="release-contracts"
      [qitsEntityList]="contracts"
    >
      <h2 id="release-contracts" class="m-0 mb-1 text-base font-semibold">Contracts</h2>
      <ui-load-failure
        message="The contract changes of this request could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="contracts.reload()"
      />
      <ui-spinner [state]="state()" class="min-h-8" [class.hidden]="state() === 'error'">
        @if (answer(); as answer) {
          <p class="m-0 font-semibold" [fieldOf]="answer" [qitsField]="marks.text" data-contracts>
            {{ text(answer) }}
          </p>
          @if (answer.baseTag; as version) {
            <p class="m-0 text-fg-soft" [fieldOf]="answer" [qitsField]="marks.base">
              Compared with
              <app-released-version
                [version]="version"
                [repoName]="request().repoName"
                [slug]="slug()"
                [repo]="repo()"
              />.
            </p>
          } @else if (answer.base) {
            <p class="m-0 text-fg-soft" [fieldOf]="answer" [qitsField]="marks.base">
              {{ withMain(answer.base) }}
            </p>
          }

          @if (answer.leftOut.length) {
            <details
              class="mt-2 rounded-md border border-warning-line px-3 py-2"
              [open]="answer.leftOutTotal <= 5"
              data-left-out
            >
              <summary
                class="cursor-pointer font-semibold text-warning-strong"
                [fieldOf]="answer"
                [qitsField]="marks.leftOut"
              >
                Not compared, or not in full ({{ answer.leftOutTotal }})
              </summary>
              <ul class="m-0 mt-1 list-none p-0">
                @for (file of answer.leftOut; track $index) {
                  <li class="py-0.5 break-words" [fieldOf]="answer" [qitsField]="marks.leftOut">
                    @if (file.path) {
                      <span class="font-mono text-xs break-all">{{ file.path }}</span
                      >:
                    }
                    {{ reason(file) }}
                  </li>
                }
                @if (answer.leftOutTotal > answer.leftOut.length) {
                  <li class="py-0.5 text-fg-muted" [fieldOf]="answer" [qitsField]="marks.leftOut">
                    and {{ answer.leftOutTotal - answer.leftOut.length }} more, not named here
                  </li>
                }
              </ul>
            </details>
          }

          @let states = answer.providerStates;
          @if (states.addedTotal || states.removedTotal) {
            <h3 class="mt-3 mb-0 text-sm font-semibold">Provider states of this repository</h3>
            <p class="m-0 mb-1 text-xs text-fg-muted">
              A provider state is a situation this repository can be tested in, such as “a project
              exists”. The pacts of other repositories ask for it by its name, so one that still
              asks for a removed state no longer finds it.
            </p>
            <div class="flex flex-col gap-1">
              @if (states.removedTotal) {
                <app-state-names
                  label="Removed"
                  gone
                  [names]="states.removed"
                  [total]="states.removedTotal"
                  [fieldOf]="answer"
                  [qitsField]="marks.states"
                  data-removed-states
                />
              }
              @if (states.addedTotal) {
                <app-state-names
                  label="New"
                  [names]="states.added"
                  [total]="states.addedTotal"
                  [fieldOf]="answer"
                  [qitsField]="marks.states"
                  data-new-states
                />
              }
            </div>
          }

          @if (pacts().length) {
            <h3 class="mt-3 mb-0 text-sm font-semibold">Pacts of this repository</h3>
            <p class="m-0 mb-1 text-xs text-fg-muted">
              A pact is a file that says what this repository asks of another one, the provider, in
              single interactions: a call and the answer to it. The pacts others have with this
              repository are not in this list.
            </p>
            <ul
              class="m-0 flex list-none flex-col divide-y divide-line-subtle rounded border border-line-subtle p-0"
              aria-label="Pacts"
            >
              @for (pact of pacts(); track pact.path + pact.change) {
                <li
                  class="px-2 py-1.5"
                  [qitsEntity]="pact"
                  entityKey="path"
                  [attr.data-pact]="pact.change"
                >
                  <div class="flex flex-wrap items-baseline gap-x-2">
                    <ui-chip
                      [label]="kinds[pact.change].label"
                      [tone]="kinds[pact.change].tone"
                      [fieldOf]="pact"
                      [qitsField]="marks.change"
                    />
                    <span class="min-w-0 break-words" [fieldOf]="pact" [qitsField]="marks.parties"
                      >with <bdi class="font-semibold">{{ pact.provider }}</bdi>
                      @if (pact.consumer !== request().repoName) {
                        , as <bdi>{{ pact.consumer }}</bdi>
                      }
                    </span>
                    <span class="text-fg-soft" [fieldOf]="pact" [qitsField]="marks.interactions">{{
                      interactions(pact)
                    }}</span>
                  </div>
                  <a
                    class="font-mono text-xs break-all text-accent no-underline hover:underline"
                    [routerLink]="[]"
                    [queryParams]="{ tab: 'changes', path: pact.path, files: null, lines: null }"
                    queryParamsHandling="merge"
                    [fieldOf]="pact"
                    qitsField="path"
                    >{{ pact.path }}</a
                  >
                  @if (pact.providerStates.removedTotal) {
                    <app-state-names
                      class="mt-1"
                      label="Provider states no longer asked for"
                      [names]="pact.providerStates.removed"
                      [total]="pact.providerStates.removedTotal"
                      [fieldOf]="pact"
                      [qitsField]="marks.states"
                    />
                  }
                  @if (pact.providerStates.addedTotal) {
                    <app-state-names
                      class="mt-1"
                      label="Provider states now asked for"
                      [names]="pact.providerStates.added"
                      [total]="pact.providerStates.addedTotal"
                      [fieldOf]="pact"
                      [qitsField]="marks.states"
                    />
                  }
                </li>
              }
            </ul>
          }
        }
      </ui-spinner>
    </section>
  `,
})
export class ReleaseContracts {
  /** The request on show. */
  readonly request = input.required<ReleaseRequest>();
  /** The open project's slug. */
  readonly slug = input.required<string>();
  /** The repository the page is opened under; undefined under the project. */
  readonly repo = input<string | undefined>(undefined);

  private readonly address = computed(() => readAddressOf(this.request()), { equal: sameAddress });
  private readonly fold = computed(() => this.request().mergedSha ?? '');

  /** Read once per fold: the same params object would count as a reload. */
  protected readonly contracts = qitsResource(CONTRACT_CHANGES, () => {
    const address = this.address();
    this.fold();
    return address && { ...address };
  });
  protected readonly state = computed(() => loadState(this.contracts));
  protected readonly answer = computed(() =>
    this.contracts.hasValue() ? this.contracts.value() : undefined,
  );
  protected readonly pacts = computed(() => pactsInOrder(this.answer()?.pacts ?? []));

  protected readonly marks = MARKS;
  protected readonly kinds = CHANGES;
  protected readonly text = contractsText;
  protected readonly interactions = interactionsText;
  protected readonly reason = leftOutReason;
  protected readonly withMain = comparedWithMain;
}

const MARKS = {
  text: { derived: ['state', 'pacts', 'providerStates'] },
  base: { derived: ['base', 'baseTag'] },
  leftOut: { derived: ['leftOut', 'leftOutTotal'] },
  states: { derived: ['providerStates'] },
  change: { derived: ['change'] },
  parties: { derived: ['provider', 'consumer'] },
  interactions: {
    derived: [
      'interactionsBefore',
      'interactionsAfter',
      'interactionsAdded',
      'interactionsRemoved',
      'interactionsChanged',
    ],
  },
} as const;
