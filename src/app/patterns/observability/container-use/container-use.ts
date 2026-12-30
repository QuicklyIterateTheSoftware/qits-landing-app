import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  PLATFORM_ID,
  type Signal,
  untracked,
  viewChild,
} from '@angular/core';
import { QitsApiError, QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { rereadForStream } from '$core/events/reread-for-stream';
import { followUse } from '$core/nodes/use-live';
import type { OwnerKind, Use } from '$core/observability/container-use';
import {
  missingIn,
  withHighs,
  withLive,
  type Highs,
  type LiveUse,
} from '$core/observability/live-use';
import type { UsageContainer } from '$core/observability/observability.consumes';
import { CONTAINER_USAGE } from '$core/observability/observability.operations';
import { isMissing } from '$core/resources/resource-family';
import { UseFigures } from './use-figures';

/** The containers that the page is about, and their sum. */
interface Part {
  readonly use: Use | undefined;
  readonly containers: readonly UsageContainer[];
  readonly from: readonly 'versions'[] | undefined;
}

/**
 * What the containers of one thing use now, summed and one by one: memory against the limit,
 * processors, disk, the highest memory and the kills (nodes-146). The one piece for every page of something that runs in
 * containers: a deployment, a workspace, and an agent, whose container is that of its workspace.
 * nodes-control measures, qits-observability keeps the last reading of each.
 *
 * `agents` is how many agents work in the container. With several, it says that the figures are of
 * all of them: nothing tells their parts apart.
 *
 * `version` narrows a deployment to the containers of one version. Those of its other versions are
 * summed beside them, without red: the kills of a version before are none of this one.
 *
 * It shows nothing until there is an answer, nothing when qits-observability does not know the read
 * yet (404), and nothing while no node measures at all (`measuredAt` is null). To a caller who may
 * not see it (403, or one bound to a project, who is told of deployments only) it says that.
 *
 * Staleness: read once when it opens. From then on nodes-control's stream tells what runs now
 * (`followUse`, nodes-153), about every 5 s, and the read keeps what the stream does not have: what
 * ended, and the highest of the day. It is read again when the stream tells of other containers or of
 * a kill, and when the stream is lost. Without the stream there is Read again. It does not poll.
 */
@Component({
  selector: 'app-container-use',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsEntityList, QitsField, UseFigures],
  // Hidden while it shows nothing: an empty element would still take a gap of the page's.
  host: { '[class]': "failed() || refused() || known() ? 'block' : 'hidden'" },
  template: `
    @if (refused()) {
      <p class="m-0 text-sm text-fg-soft" data-refused>You may not see what it uses.</p>
    } @else if (failed()) {
      <p class="m-0 text-sm text-fg-soft" data-failed>
        What it uses could not be read.
        <button
          type="button"
          class="cursor-pointer border-0 bg-transparent p-0 text-accent hover:underline"
          (click)="read.reload()"
        >
          Try again
        </button>
      </p>
    } @else if (known()) {
      <section aria-labelledby="container-use" [qitsEntityList]="read">
        <div class="mb-2 flex flex-wrap items-baseline gap-3 text-base">
          <h2 #heading id="container-use" tabindex="-1" class="m-0 text-base font-semibold text-fg">
            What it uses now
          </h2>
          @if (live()) {
            <span class="text-sm font-normal text-fg-muted" data-live>live</span>
          } @else {
            <button
              #again
              type="button"
              class="cursor-pointer border-0 bg-transparent p-0 text-sm font-normal text-accent hover:underline"
              (click)="read.reload()"
            >
              Read again
            </button>
          }
        </div>
        @if (owner(); as owner) {
          <div class="flex flex-col gap-3">
            @if (agents() > 1) {
              <p class="m-0 text-sm text-fg-soft" data-shared>
                {{ agents() }} agents share this container. The figures are of all of them together.
              </p>
            }
            @if (part(); as part) {
              @if (part.use; as use) {
                <app-use-figures
                  [owner]="owner"
                  [use]="use"
                  [containers]="part.containers"
                  [from]="part.from"
                  [idle]="
                    !version()
                      ? 'None of its containers runs. These are their last figures.'
                      : expected()
                        ? 'None of its containers runs at the moment. These are its last figures.'
                        : 'This version no longer runs. These are its last figures.'
                  "
                />
              } @else {
                <p
                  class="m-0 text-sm text-fg-soft"
                  data-gone
                  [fieldOf]="owner"
                  [qitsField]="{ derived: ['containers'] }"
                >
                  {{ gone() }}
                </p>
              }
            }
            @if (whole(); as use) {
              <section class="flex flex-col gap-3" aria-labelledby="container-use-whole" data-whole>
                <h3
                  id="container-use-whole"
                  class="m-0 text-sm font-semibold text-fg"
                  [qitsEntity]="owner"
                  entityKey="id"
                >
                  All versions of <span [fieldOf]="owner" qitsField="id">{{ owner.id }}</span>
                </h3>
                <app-use-figures
                  [owner]="owner"
                  [use]="use"
                  [containers]="containers()"
                  [calm]="true"
                  [named]="true"
                  idle="None of its containers runs. These are their last figures."
                />
              </section>
            }
          </div>
        } @else {
          <p class="m-0 text-sm text-fg-soft" data-none>
            Not known: nothing of it was measured in the last 24 hours.
          </p>
        }
      </section>
    }
  `,
})
export class ContainerUse {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** What the containers belong to. Without an id nothing is read. */
  readonly kind = input.required<OwnerKind>();
  readonly owned = input.required<string | undefined>();
  /**
   * Only the containers of this version of a deployment, with the sum of all beside them. A container
   * names what it was built from, which is the deployment's commit and not its release version. Null when
   * the commit is not known.
   */
  readonly version = input<string | null>();
  /**
   * `version` is the one that is deployed now. Without containers of its own it runs on those of the version
   * before, when nothing changed that they run, or was not measured yet.
   */
  readonly expected = input(false);
  /** How many agents work in it. */
  readonly agents = input(0);

  protected readonly read = qitsResource(CONTAINER_USAGE, () => {
    const id = this.owned();
    return this.browser && id ? { query: { kind: this.kind(), id } } : undefined;
  });

  private readonly answer = computed(() => (this.read.hasValue() ? this.read.value() : undefined));
  private readonly stream = followUse(() => {
    const id = this.owned();
    return this.browser && id && !this.refused() ? { kind: this.kind(), id } : undefined;
  }) as Signal<LiveUse | null | undefined>;
  /** Its newest row, with the highest memory of all its rows since the page was opened. */
  private readonly told = linkedSignal<
    LiveUse | null | undefined,
    { row: LiveUse | null | undefined; highs: Highs }
  >({
    source: this.stream,
    computation: (row, before) => {
      const highs: Highs = before?.value.highs ?? new Map();
      return row ? withHighs(row, highs) : { row, highs };
    },
  });
  private readonly measured = computed(() => this.answer()?.owners?.[0]);
  /** The read with what the stream tells, while the two are of the same containers. */
  private readonly now = computed(() => {
    const { row } = this.told();
    return row && this.answer() ? withLive(this.measured(), row) : undefined;
  });
  protected readonly live = computed(() => !!this.now());
  protected readonly owner = computed(() => this.now() ?? this.measured());
  protected readonly containers = computed(() => this.owner()?.containers ?? []);

  /** They may not see it: by the answer, or since they are told of deployments only. */
  protected readonly refused = computed(() => {
    const error = this.read.status() === 'error' ? this.read.error() : undefined;
    return (
      (error instanceof QitsApiError && error.status === 403) ||
      (!this.measured() &&
        !!this.answer()?.measuredAt &&
        !!this.answer()?.deploymentsOnly &&
        this.kind() !== 'deployment')
    );
  });
  protected readonly failed = computed(
    () => this.read.status() === 'error' && !isMissing(this.read),
  );
  /** There is something to say: it was measured, or others were while this was not. */
  protected readonly known = computed(() => !!this.owner() || !!this.answer()?.measuredAt);

  protected readonly part = computed<Part | undefined>(() => {
    const owner = this.owner();
    const version = this.version();
    if (!owner) return undefined;
    if (version === null) return { use: undefined, containers: [], from: undefined };
    if (!version) return { use: owner.use, containers: this.containers(), from: undefined };
    return {
      use: owner.versions?.find((each) => each.version === version)?.use,
      containers: this.containers().filter((each) => each.version === version),
      from: ['versions'],
    };
  });

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly again = viewChild<ElementRef<HTMLElement>>('again');

  constructor() {
    // Read again goes when the stream comes. Who has the focus on it keeps their place.
    effect(() => {
      const button = this.live() && untracked(this.again)?.nativeElement;
      if (button && button.ownerDocument.activeElement === button)
        untracked(this.heading)?.nativeElement.focus();
    });
    rereadForStream(
      this.read,
      () => this.stream() !== undefined,
      () => (this.answer() ? missingIn(this.measured(), this.stream() ?? null) : ''),
    );
  }

  /** The sum of all versions, when there are others than the one shown. */
  protected readonly whole = computed(() => {
    const version = this.version();
    return version !== undefined && this.containers().some((each) => each.version !== version)
      ? this.owner()?.use
      : undefined;
  });
  /** Why there are no figures of `version`. */
  protected readonly gone = computed(() => {
    if (this.version() === null)
      return 'The commit of this version is not known, and so not which of the containers are its own.';
    if (!this.expected()) return 'This version no longer runs.';
    return this.containers().some((each) => each.state === 'running')
      ? 'It runs on the containers of an earlier version. After a new start its own can take a minute to show here.'
      : 'Not known yet: a node reports once a minute.';
  });
}
