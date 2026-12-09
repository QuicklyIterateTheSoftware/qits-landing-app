import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { loadState } from '$core/resources/load-state';
import {
  comparisonLine,
  foldSteps,
  gateLines,
  mirrorAddress,
  mirrorVerdict,
  pairOf,
  stepLines,
  volumeLine,
  worktreeLines,
  type StepLine,
  type TargetName,
} from '$core/release/shadow-release';
import {
  aboutMirror,
  aboutPair,
  MIRROR_EVENTS,
  SHADOW_PAIR_EVENTS,
} from '$core/release/shadow-release-events';
import type { ShadowPair } from '$core/release/shadow-release.consumes';
import {
  MIRROR_REQUEST,
  MIRROR_STEP_LOG,
  SHADOW_PAIRS,
} from '$core/release/shadow-release.operations';
import { TARGET_EVENTS } from '$core/system/target-events';
import { TARGET_NAMES } from '$core/system/targets.operations';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** One step's opened log: its text so far, where the next page starts, and how it stands. */
interface OpenedLog {
  readonly text: string;
  readonly next: string | null;
  readonly more: boolean;
  readonly stored: boolean;
  readonly state: 'loading' | 'loaded' | 'error';
}

/**
 * What the new release service (qits-release-service, epic qits-3367) does for one Java release
 * request while it runs in shadow (feature qits-3380): the panel "New release service (shadow)"
 * on the release request's overview.
 *
 * It reads the repository's shadow pairs (`SHADOW_PAIRS`, `listShadowPairs?repoId=`) and finds the
 * pair of the Java request (`javaId`). With no pair, a quiet "Not mirrored" line, with the
 * service's reason when the pair says one (`detail`). With one, it reads the mirror request with
 * its standing checkout (`MIRROR_REQUEST`, `getReleaseRequest`) and qits-system's targets
 * (`TARGET_NAMES`) to name them, and shows: the mirror's id and state; the build verdict of its
 * fold (green, red, blocked or pending, with the reason the steps give); how the two flows compare;
 * the volume (state, target and whether its runner is connected, upgrading or not connected); the worktrees (source or
 * automation, commit, state); the fold's steps in order (state, memory leased, target, duration),
 * each opening its log (`MIRROR_STEP_LOG`, page by page; a failed step's is the tail the service
 * kept); and the fold's gates. A read that fails says so in the panel, with Retry; the Java
 * request's page around it keeps rendering.
 *
 * The service's document does not declare the request's own `buildVerdict` yet, so the verdict's
 * state comes from the pair (`release.buildState`) and its reason from the fold's steps.
 *
 * The verdict's reason, a worktree's detail, a step's note and a gate's detail show two lines;
 * the whole text is their tooltip, and a failed step's log is one click away.
 *
 * Marks (qits-2141): the mirror's content is the mirror request (`qitsEntity` by `id`, its source
 * `MIRROR_REQUEST`); each line the panel works out of it names the fields it is derived from.
 *
 * Staleness (qits-1270), each resource's `refreshOn`: the new service's events carry the prefix
 * `shadow.` (`MIRROR_EVENTS`). The pair → an event of either flow naming the Java request or the
 * mirror, or a new mirror's state move in the repository (`aboutPair`); the mirror request → the
 * new service's events naming it (`aboutMirror`: its state, fold, checkout, steps, automations and
 * approval requirements); the targets → `TARGET_EVENTS`. An opened log is read again only when a
 * person asks for more.
 */
@Component({
  selector: 'app-shadow-release',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, LoadFailure, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2"
      aria-labelledby="shadow-release-title"
      data-testid="shadow-release"
    >
      <h2 id="shadow-release-title" class="m-0 mb-1 text-base font-semibold">
        New release service (shadow)
      </h2>
      <ui-load-failure
        message="The new release service could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="retry()"
      />
      <ui-spinner
        [state]="state()"
        class="min-h-8"
        [class.hidden]="state() === 'error'"
        [qitsEntityList]="pairsRead"
      >
        @if (pair()) {
          @if (mirrorRequest(); as request) {
            <div class="contents" [qitsEntity]="request" entityKey="id" [entitySource]="mirrorRead">
              <div class="flex flex-wrap items-center gap-2 text-sm">
                <span class="font-mono" [fieldOf]="request" qitsField="qualifiedId">{{
                  request.qualifiedId
                }}</span>
                <ui-chip
                  [label]="lower(request.state)"
                  [fieldOf]="request"
                  [qitsField]="marks.state"
                />
                <span class="text-fg-soft">Build:</span>
                <ui-chip
                  data-testid="shadow-verdict"
                  [label]="verdict().badge.label"
                  [tone]="verdict().badge.tone"
                  [fieldOf]="request"
                  [qitsField]="marks.verdict"
                />
                @if (verdict().reason; as reason) {
                  <span
                    class="line-clamp-2 basis-full text-fg-soft"
                    [title]="reason"
                    [fieldOf]="request"
                    [qitsField]="marks.verdict"
                    >{{ reason }}</span
                  >
                }
              </div>
              <p
                class="m-0 mt-1 text-sm text-fg-soft"
                data-testid="shadow-comparison"
                [fieldOf]="request"
                [qitsField]="marks.comparison"
              >
                {{ comparison() }}
              </p>

              <h3 class="m-0 mt-2 text-sm font-semibold">Volume</h3>
              @if (volume(); as line) {
                <p
                  class="m-0 flex flex-wrap items-center gap-2 text-sm"
                  data-testid="shadow-volume"
                  [fieldOf]="request"
                  [qitsField]="marks.volume"
                >
                  <ui-chip [label]="line.badge.label" [tone]="line.badge.tone" />
                  <span>on {{ line.target }}</span>
                  @switch (line.connection) {
                    @case ('CONNECTED') {
                      <ui-chip label="connected" tone="ok" />
                    }
                    @case ('UPGRADING') {
                      <ui-chip label="upgrading" tone="waiting" />
                    }
                    @case ('DISCONNECTED') {
                      <ui-chip label="not connected" tone="failed" />
                    }
                  }
                  @if (line.detail) {
                    <span class="text-fg-soft">{{ line.detail }}</span>
                  }
                </p>
              } @else {
                <p class="m-0 text-sm text-fg-soft" [fieldOf]="request" [qitsField]="marks.volume">
                  No volume yet.
                </p>
              }

              <h3 class="m-0 mt-2 text-sm font-semibold">Worktrees</h3>
              @if (worktrees().length) {
                <ul
                  class="m-0 list-none p-0 text-sm"
                  data-testid="shadow-worktrees"
                  [fieldOf]="request"
                  [qitsField]="marks.worktrees"
                >
                  @for (line of worktrees(); track line.id) {
                    <li class="flex flex-wrap items-center gap-2">
                      <span class="text-fg-soft">{{ line.kind }}</span>
                      <span class="font-mono">{{ line.name }}</span>
                      <span class="font-mono text-fg-soft">{{ line.commit }}</span>
                      <ui-chip [label]="line.badge.label" [tone]="line.badge.tone" />
                      @if (line.detail) {
                        <span class="line-clamp-2 basis-full text-fg-soft" [title]="line.detail">{{
                          line.detail
                        }}</span>
                      }
                    </li>
                  }
                </ul>
              } @else {
                <p
                  class="m-0 text-sm text-fg-soft"
                  [fieldOf]="request"
                  [qitsField]="marks.worktrees"
                >
                  No worktree yet.
                </p>
              }

              <h3 class="m-0 mt-2 text-sm font-semibold">Steps of the fold</h3>
              @if (steps().length) {
                <table
                  class="w-full border-collapse text-left text-sm"
                  data-testid="shadow-steps"
                  [fieldOf]="request"
                  [qitsField]="marks.steps"
                >
                  <thead class="text-fg-soft">
                    <tr>
                      <th class="pr-2 font-normal">Step</th>
                      <th class="pr-2 font-normal">State</th>
                      <th class="pr-2 font-normal">Memory</th>
                      <th class="pr-2 font-normal">Target</th>
                      <th class="pr-2 font-normal">Duration</th>
                      <th class="font-normal"><span class="sr-only">Log</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (line of steps(); track line.id) {
                      <tr [attr.data-step]="line.name">
                        <td class="pr-2 font-mono">{{ line.name }}</td>
                        <td class="pr-2">
                          <ui-chip [label]="line.badge.label" [tone]="line.badge.tone" />
                        </td>
                        <td class="pr-2">{{ line.memory }}</td>
                        <td class="pr-2">{{ line.target }}</td>
                        <td class="pr-2">{{ line.duration }}</td>
                        <td>
                          <button
                            type="button"
                            class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
                            [attr.aria-expanded]="openStep() === line.id"
                            (click)="toggleLog(line)"
                          >
                            {{ openStep() === line.id ? 'Hide log' : 'Show log' }}
                          </button>
                        </td>
                      </tr>
                      @if (line.note) {
                        <tr>
                          <td colspan="6" class="pb-1 text-fg-soft">
                            <span class="line-clamp-2" [title]="line.note">{{ line.note }}</span>
                          </td>
                        </tr>
                      }
                      @if (openStep() === line.id) {
                        <tr>
                          <td colspan="6" data-testid="shadow-step-log">
                            @switch (log().state) {
                              @case ('error') {
                                <p class="m-0 text-danger">The step’s log could not be read.</p>
                              }
                              @case ('loading') {
                                <p class="m-0 text-fg-soft">Reading the log…</p>
                              }
                              @default {
                                @if (log().stored) {
                                  <p class="m-0 text-fg-soft">
                                    The last lines the service kept when the step failed.
                                  </p>
                                }
                                <pre
                                  class="m-0 max-h-64 overflow-auto rounded bg-surface-muted p-2 text-xs whitespace-pre-wrap"
                                  >{{ log().text || 'The log is empty.' }}</pre>
                                @if (log().more) {
                                  <button
                                    type="button"
                                    class="mt-1 cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
                                    (click)="readMore(line)"
                                  >
                                    Show more
                                  </button>
                                }
                              }
                            }
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              } @else {
                <p class="m-0 text-sm text-fg-soft" [fieldOf]="request" [qitsField]="marks.steps">
                  No step has run on the fold yet.
                </p>
              }

              @if (gates().length) {
                <h3 class="m-0 mt-2 text-sm font-semibold">Gates</h3>
                <ul
                  class="m-0 list-none p-0 text-sm"
                  data-testid="shadow-gates"
                  [fieldOf]="request"
                  [qitsField]="marks.gates"
                >
                  @for (gate of gates(); track gate.key) {
                    <li class="flex flex-wrap items-center gap-2">
                      <span>{{ gate.label }}</span>
                      <ui-chip [label]="gate.badge.label" [tone]="gate.badge.tone" />
                      @if (gate.detail) {
                        <span class="line-clamp-2 basis-full text-fg-soft" [title]="gate.detail">{{
                          gate.detail
                        }}</span>
                      }
                    </li>
                  }
                </ul>
              }
            </div>
          }
        } @else {
          <p class="m-0 text-sm text-fg-soft" data-testid="shadow-not-mirrored">
            Not mirrored.
            @if (found(); as missing) {
              <span [qitsEntity]="missing" entityKey="repoId">
                <span [fieldOf]="missing" qitsField="detail">{{ missing.detail }}</span>
              </span>
            }
          </p>
        }
      </ui-spinner>
    </section>
  `,
})
export class ShadowRelease {
  /** The Java request this panel mirrors, by its id. */
  readonly javaId = input.required<string>();
  /** Its repository, by id: the pairs are read per repository. */
  readonly repoId = input.required<string>();

  protected readonly marks = MARKS;

  /** The repository's pairs; read again after an event that can change this request's pair. */
  protected readonly pairsRead = qitsResource(
    SHADOW_PAIRS,
    () => {
      const repoId = this.repoId();
      return repoId ? { query: { repoId } } : undefined;
    },
    {
      refreshOn: {
        names: SHADOW_PAIR_EVENTS,
        when: (event): boolean =>
          aboutPair(event, {
            javaId: this.javaId(),
            mirrorId: this.address()?.requestId,
            repoId: this.repoId(),
          }),
      },
    },
  );

  /** The pair of the Java request, once read; undefined while there is none. */
  protected readonly found = computed((): ShadowPair | undefined =>
    this.pairsRead.hasValue() ? pairOf(this.pairsRead.value()?.pairs, this.javaId()) : undefined,
  );

  /** The address of the mirror request, while the pair names one. */
  private readonly address = computed(
    (): { readonly repoId: string; readonly requestId: string } | undefined =>
      mirrorAddress(this.found()),
    // A pair read again names the same mirror: its reads are not made again for that.
    { equal: (a, b) => a?.repoId === b?.repoId && a?.requestId === b?.requestId },
  );

  /** Whether the pair names a mirror request: the targets are read only then. */
  private readonly mirrored = computed(() => !!this.address());

  /** The pair, shown only once it names a mirror request. */
  protected readonly pair = computed(() => (this.address() ? this.found() : undefined));

  /** The mirror request with its checkout; read again after the new service's events about it. */
  protected readonly mirrorRead = qitsResource(
    MIRROR_REQUEST,
    () => {
      const address = this.address();
      return address ? { path: address } : undefined;
    },
    {
      refreshOn: {
        names: MIRROR_EVENTS,
        when: (event) => aboutMirror(event, this.address()?.requestId),
      },
    },
  );

  protected readonly mirrorAnswer = computed(() =>
    this.mirrorRead.hasValue() ? this.mirrorRead.value() : undefined,
  );

  /** The mirror request itself, once read. */
  protected readonly mirrorRequest = computed(() => this.mirrorAnswer()?.request);

  protected readonly lower = (value: string | null | undefined): string =>
    (value ?? '').toLowerCase();

  /** qits-system's targets, to name them; a refusal leaves their ids. */
  private readonly targetsRead = qitsResource(
    TARGET_NAMES,
    () => (this.mirrored() ? {} : undefined),
    { refreshOn: { names: TARGET_EVENTS } },
  );

  private readonly targets = computed(
    (): readonly TargetName[] | undefined =>
      (this.targetsRead.hasValue() ? this.targetsRead.value() : undefined) ?? undefined,
  );

  /** How the panel stands: the pairs' read, then the mirror's. */
  protected readonly state = computed((): LoadState => {
    const pairs = loadState(this.pairsRead);
    if (pairs !== 'loaded' || this.mirrorRead.status() === 'idle') return pairs;
    return loadState(this.mirrorRead);
  });

  private readonly foldSteps = computed(() => foldSteps(this.mirrorAnswer()));
  protected readonly verdict = computed(() => mirrorVerdict(this.found(), this.foldSteps()));
  protected readonly comparison = computed(() => {
    const pair = this.found();
    return pair ? comparisonLine(pair) : '';
  });
  protected readonly volume = computed(() => volumeLine(this.mirrorAnswer(), this.targets()));
  protected readonly worktrees = computed(() => worktreeLines(this.mirrorAnswer()));
  protected readonly steps = computed(() => stepLines(this.foldSteps(), this.targets()));
  protected readonly gates = computed(() => gateLines(this.mirrorAnswer()));

  /** The step whose log is open, by its run id. */
  protected readonly openStep = signal<number | null>(null);
  protected readonly log = signal<OpenedLog>({
    text: '',
    next: null,
    more: false,
    stored: false,
    state: 'loading',
  });

  /** Reads the pairs again, and the mirror with them, after a failed read. */
  protected retry(): void {
    this.pairsRead.reload();
    this.mirrorRead.reload();
  }

  /** Opens `line`'s log at its first page, or closes it. */
  protected async toggleLog(line: StepLine): Promise<void> {
    if (this.openStep() === line.id) {
      this.openStep.set(null);
      return;
    }
    this.openStep.set(line.id);
    this.log.set({ text: '', next: null, more: false, stored: false, state: 'loading' });
    await this.readPage(line, undefined);
  }

  /** Reads the next page of `line`'s log. */
  protected async readMore(line: StepLine): Promise<void> {
    await this.readPage(line, this.log().next ?? undefined);
  }

  private async readPage(line: StepLine, after: string | undefined): Promise<void> {
    const address = this.address();
    if (!address) return;
    const { data, error } = await MIRROR_STEP_LOG.fetch({
      path: { ...address, stepRunId: line.id },
      query: after ? { after } : undefined,
    });
    if (this.openStep() !== line.id) return;
    if (error !== undefined || !data) {
      this.log.update((log) => ({ ...log, state: 'error' }));
      return;
    }
    const stored = data.source === 'STORED';
    this.log.update((log) => ({
      text: log.text + (data.text ?? ''),
      next: data.next || null,
      // A stored tail is whole; a live log may grow while the step runs.
      more: !stored && (data.truncated || !line.failed),
      stored,
      state: 'loaded',
    }));
  }
}

/**
 * The data marks (qits-2141) of what the panel works out of the mirror request: the fields each
 * line is derived from.
 */
const MARKS = {
  state: { derived: ['state'] },
  /** The verdict of the fold, from the pair and the fold's steps. */
  verdict: { derived: ['mergedSha'] },
  comparison: { derived: ['id', 'mergedSha'] },
  /** The standing checkout comes in the same answer, beside the request it belongs to (`id`). */
  volume: { derived: ['id'] },
  worktrees: { derived: ['id'] },
  steps: { derived: ['id', 'mergedSha'] },
  gates: { derived: ['qualityGates'] },
} as const;
