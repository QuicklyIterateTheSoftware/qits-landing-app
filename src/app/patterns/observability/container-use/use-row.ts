import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import { containerFigures } from '$core/observability/container-use';
import type { UsageContainer } from '$core/observability/observability.consumes';
import { formatInstant } from '$core/release-requests/release-request-model';

/** A version that is a commit is shown by its first ten characters. */
const COMMIT = /^([0-9a-f]{10})[0-9a-f]{30}$/;

/** One container of `app-use-figures`: where it is and what it uses itself (nodes-146). */
@Component({
  selector: 'li[app-use-row]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsField],
  template: `
    <div class="flex flex-col gap-1 px-3 py-2" [qitsEntity]="container()" entityKey="id">
      <span class="flex flex-wrap items-baseline gap-x-3">
        <span
          class="font-mono text-xs wrap-anywhere text-fg"
          [fieldOf]="container()"
          qitsField="name"
          >{{ container().name }}</span
        >
        <span
          class="text-fg-muted"
          [fieldOf]="container()"
          [qitsField]="{ derived: ['node', 'version'] }"
          >{{ place(container()) }}</span
        >
      </span>
      <span
        class="flex flex-wrap gap-x-3 text-fg tabular-nums"
        [fieldOf]="container()"
        [qitsField]="{ derived: ['state', 'seenAt', 'use'] }"
      >
        @if (container().state === 'silent') {
          <span class="text-warning-strong"
            >not heard of since {{ instant(container().seenAt) }}, then</span
          >
        }
        @for (figure of figures(container()); track $index) {
          <span>{{ figure }}</span>
        }
        @if (container().use?.oomKills) {
          <span [class]="calm() ? '' : 'font-semibold text-danger-strong'">killed for memory</span>
        }
      </span>
    </div>
  `,
})
export class UseRow {
  readonly container = input.required<UsageContainer>();
  /** Without red, as in `app-use-figures`. */
  readonly calm = input(false);

  protected readonly instant = formatInstant;
  protected readonly figures = containerFigures;
  protected readonly place = (container: UsageContainer) =>
    [container.node, container.version?.replace(COMMIT, '$1')].filter(Boolean).join(' · ');
}
