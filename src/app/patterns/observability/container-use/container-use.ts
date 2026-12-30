import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { memoryLine, useLines, type OwnerKind } from '$core/observability/container-use';
import { memoryBytes } from '$core/observability/memory';
import type { UsageContainer } from '$core/observability/observability.consumes';
import { CONTAINER_USAGE } from '$core/observability/observability.operations';
import { isMissing } from '$core/resources/resource-family';

/**
 * What the containers of one thing use now: memory against the limit, processors, disk, the highest
 * memory and the kills (nodes-146). The one piece for every page of something that runs in
 * containers: a deployment, a workspace, and an agent, whose container is that of its workspace.
 * nodes-control measures, qits-observability keeps the last reading of each.
 *
 * `agents` is how many agents work in the container. With several, it says that the figures are of
 * all of them: nothing tells their parts apart.
 *
 * It shows nothing until there is an answer, and nothing when qits-observability does not know the
 * read yet (404).
 *
 * Staleness: read once when it opens, and again on Read again. No event announces a measurement, and it
 * does not poll: nodes-153 brings a live stream of the same rows.
 */
@Component({
  selector: 'app-container-use',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsEntityList, QitsField],
  // Hidden while it shows nothing: an empty element would still take a gap of the page's.
  host: { '[class]': "failed() || read.hasValue() ? 'block' : 'hidden'" },
  template: `
    @if (failed()) {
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
    } @else if (read.hasValue()) {
      <section aria-labelledby="container-use" [qitsEntityList]="read">
        <h2
          id="container-use"
          class="m-0 mb-2 flex flex-wrap items-baseline gap-3 text-base font-semibold text-fg"
        >
          What it uses now
          <button
            type="button"
            class="cursor-pointer border-0 bg-transparent p-0 text-sm font-normal text-accent hover:underline"
            (click)="read.reload()"
          >
            Read again
          </button>
        </h2>
        @if (owner(); as owner) {
          <div class="flex flex-col gap-3" [qitsEntity]="owner" entityKey="id">
            @if (agents() > 1) {
              <p class="m-0 text-sm text-fg-soft" data-shared>
                {{ agents() }} agents share this container. The figures are of all of them together.
              </p>
            }
            @if (!owner.use?.running) {
              <p class="m-0 text-sm text-fg-soft" data-idle>
                None of its containers runs. These are the figures of the last 24 hours.
              </p>
            }
            <dl class="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              @for (line of lines(); track line.name) {
                <dt class="text-fg-muted" [fieldOf]="owner" [qitsField]="{ derived: line.from }">
                  {{ line.name }}
                </dt>
                <dd
                  class="m-0 tabular-nums"
                  [class]="line.alarming ? 'font-semibold text-danger-strong' : 'text-fg'"
                  [fieldOf]="owner"
                  [qitsField]="{ derived: line.from }"
                >
                  {{ line.text }}
                </dd>
              }
            </dl>
            @if (containers().length > 1) {
              <ul
                class="m-0 flex list-none flex-col divide-y divide-line rounded-md border border-line p-0 text-sm"
                aria-label="Its containers"
              >
                @for (container of containers(); track container.id) {
                  <li
                    class="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2"
                    [qitsEntity]="container"
                    entityKey="id"
                  >
                    <span
                      class="min-w-40 flex-1 font-mono text-xs wrap-anywhere text-fg"
                      [fieldOf]="container"
                      qitsField="name"
                      >{{ container.name }}</span
                    >
                    <span
                      class="text-fg-muted"
                      [fieldOf]="container"
                      [qitsField]="{ derived: ['node', 'version'] }"
                      >{{ place(container) }}</span
                    >
                    <span
                      class="text-fg tabular-nums"
                      [fieldOf]="container"
                      [qitsField]="{
                        derived: [
                          'running',
                          'use.workingSetBytes',
                          'use.limitBytes',
                          'use.workingSetPeakBytes',
                        ],
                      }"
                      >{{ use(container) }}</span
                    >
                    @if (container.use?.oomKills) {
                      <span
                        class="font-semibold text-danger-strong"
                        [fieldOf]="container"
                        [qitsField]="{ derived: ['use.oomKills'] }"
                        >killed for memory</span
                      >
                    }
                  </li>
                }
              </ul>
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
  /** How many agents work in it. */
  readonly agents = input(0);

  protected readonly read = qitsResource(CONTAINER_USAGE, () => {
    const id = this.owned();
    return this.browser && id ? { query: { kind: this.kind(), id } } : undefined;
  });

  protected readonly failed = computed(
    () => this.read.status() === 'error' && !isMissing(this.read),
  );
  protected readonly owner = computed(() =>
    this.read.hasValue() ? this.read.value()?.owners?.[0] : undefined,
  );
  protected readonly lines = computed(() => {
    const owner = this.owner();
    return owner ? useLines(owner) : [];
  });
  protected readonly containers = computed(() => this.owner()?.containers ?? []);

  protected readonly place = (container: UsageContainer) =>
    [container.node, container.version].filter(Boolean).join(' · ');
  protected readonly use = (container: UsageContainer) =>
    container.running
      ? memoryLine(container.use)
      : `ended, highest ${memoryBytes(container.use?.workingSetPeakBytes)}`;
}
