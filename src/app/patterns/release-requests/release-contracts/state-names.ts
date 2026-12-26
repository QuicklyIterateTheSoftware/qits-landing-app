import { NgTemplateOutlet } from '@angular/common';
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

/** More names than this are folded behind their count. */
const SHOWN = 8;

/**
 * Names of provider states that are new or gone, under what became of them; folded when many. The
 * names are the repository's own text. `total` may be more than the names there are.
 */
@Component({
  selector: 'app-state-names',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet],
  host: { class: 'block' },
  template: `
    @if (many()) {
      <details class="rounded-md border border-line px-3 py-1.5" [attr.data-qits-state]="label()">
        <summary class="cursor-pointer" [class]="colour()">{{ heading() }}</summary>
        <ng-container [ngTemplateOutlet]="list" />
      </details>
    } @else {
      <p class="m-0" [class]="colour()">{{ heading() }}</p>
      <ng-container [ngTemplateOutlet]="list" />
    }
    <ng-template #list>
      <ul class="m-0 list-disc py-0.5 pl-5" [attr.aria-label]="label()">
        @for (name of names(); track $index) {
          <li class="break-words">
            <bdi>{{ name }}</bdi>
          </li>
        }
        @if (unnamed()) {
          <li class="text-fg-muted">and {{ unnamed() }} more, not named here</li>
        }
      </ul>
    </ng-template>
  `,
})
export class StateNames {
  /** What became of them: `Removed`, `Provider states now asked for`, … */
  readonly label = input.required<string>();
  readonly names = input.required<readonly string[]>();
  readonly total = input.required<number>();
  /** Drawn as gone: others may still ask for them. */
  readonly gone = input(false, { transform: booleanAttribute });

  protected readonly many = computed(() => this.names().length > SHOWN);
  protected readonly heading = computed(() => `${this.label()} (${this.total()})`);
  protected readonly unnamed = computed(() => Math.max(0, this.total() - this.names().length));
  protected readonly colour = computed(() =>
    this.gone() ? 'font-semibold text-danger-strong' : 'font-semibold text-fg',
  );
}
