import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import { readAt, useLines, type Use } from '$core/observability/container-use';
import type { UsageContainer, UsageOwner } from '$core/observability/observability.consumes';
import { formatInstant } from '$core/release-requests/release-request-model';
import { UseRow } from './use-row';

/**
 * The figures of some containers of an owner, summed and one by one, with the time they were read
 * (nodes-146): of all of them, or of one version. A part of `app-container-use`.
 *
 * A container that was not heard of, as its node was not either, is in no sum, and that is said.
 * Those that ended are folded.
 */
@Component({
  selector: 'app-use-figures',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField, UseRow],
  template: `
    <div class="flex flex-col gap-3" [qitsEntity]="owner()" entityKey="id">
      @if (at(); as at) {
        <p
          class="m-0 text-xs text-fg-muted"
          data-read-at
          [fieldOf]="owner()"
          [qitsField]="{ derived: ['containers'] }"
        >
          Read {{ instant(at) }}{{ on() }}
        </p>
      } @else if (!silent().length) {
        <p class="m-0 text-sm text-fg-soft" data-idle>{{ idle() }}</p>
      }
      @if (silent().length) {
        <p
          class="m-0 text-sm text-warning-strong"
          data-silent
          [fieldOf]="owner()"
          [qitsField]="{ derived: ['containers'] }"
        >
          {{ silence() }}
        </p>
      }
      <dl class="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        @for (line of lines(); track line.name) {
          <dt
            class="text-fg-muted"
            [fieldOf]="owner()"
            [qitsField]="{ derived: from() ?? line.from }"
          >
            {{ line.name }}
          </dt>
          <dd
            class="m-0 tabular-nums"
            [class]="line.alarming && !calm() ? 'font-semibold text-danger-strong' : 'text-fg'"
            [fieldOf]="owner()"
            [qitsField]="{ derived: from() ?? line.from }"
          >
            {{ line.text }}
          </dd>
        }
      </dl>
      @if (named() || containers().length > 1 || silent().length) {
        @if (present().length) {
          <ul [class]="list" aria-label="Its containers">
            @for (container of present(); track container.id) {
              <li app-use-row [container]="container" [calm]="calm()"></li>
            }
          </ul>
        }
        @if (ended().length) {
          <details data-ended>
            <summary
              class="cursor-pointer text-sm text-fg-soft"
              [fieldOf]="owner()"
              [qitsField]="{ derived: ['containers'] }"
            >
              {{ ended().length }} that ended
            </summary>
            <ul [class]="list + ' mt-2'" aria-label="Its containers that ended">
              @for (container of ended(); track container.id) {
                <li app-use-row [container]="container" [calm]="calm()"></li>
              }
            </ul>
          </details>
        }
      }
    </div>
  `,
})
export class UseFigures {
  readonly owner = input.required<UsageOwner>();
  readonly use = input.required<Use>();
  readonly containers = input.required<readonly UsageContainer[]>();
  /** What to say when none of the containers runs. */
  readonly idle = input.required<string>();
  /** The field that all figures come from, when they are not the owner's own `use`. */
  readonly from = input<readonly 'versions'[]>();
  /** Name also the only container: it is another one than the page is about. */
  readonly named = input(false);
  /** Without red: a kill in here is no news of what the page shows. */
  readonly calm = input(false);

  protected readonly list =
    'm-0 flex list-none flex-col divide-y divide-line rounded-md border border-line p-0 text-sm';
  protected readonly instant = formatInstant;
  protected readonly lines = computed(() => useLines(this.use(), this.containers()));
  protected readonly at = computed(() => readAt(this.containers()));
  protected readonly ended = computed(() => this.containers().filter((c) => c.state === 'ended'));
  protected readonly present = computed(() => this.containers().filter((c) => c.state !== 'ended'));
  protected readonly silent = computed(() => this.containers().filter((c) => c.state === 'silent'));

  /** The node, when it is one container that is shown by its sum only. */
  protected readonly on = computed(() => {
    const [only, more] = this.containers();
    return only?.node && !more && !this.named() ? ` on ${only.node}` : '';
  });
  protected readonly silence = computed(() => {
    const silent = this.silent();
    const since = silent
      .map((c) => c.seenAt ?? '')
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
    const nodes = [...new Set(silent.map((c) => c.node))].join(', ');
    const who = silent.length === 1 ? '1 container was' : `${silent.length} containers were`;
    const rest = this.at() ? 'The sums are without it.' : 'It may still run.';
    return `${who} not heard of since ${formatInstant(since)}, and neither was ${nodes}. ${
      silent.length === 1
        ? rest
        : rest.replace('without it', 'without them').replace('It may', 'They may')
    }`;
  });
}
