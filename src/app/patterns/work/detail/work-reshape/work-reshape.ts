import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import type { ArchetypeEntry } from '$core/work/archetypes.consumes';
import {
  legalParents,
  reshapeBody,
  reshapeParams,
  reshapeTargets,
  type Reshape,
  type WorkRow,
} from '$core/work/work-edits';
import { RESHAPE_SOURCE, RESHAPE_WORK } from '$core/work/work-edits.operations';
import { assigneeRefusal, workWriteRefusal, workWriteRunRefusal } from '$core/work/work-writes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/** An archetype as a sentence names it: `TICKET` → `ticket`. */
const word = (archetype: string | undefined) => (archetype ?? '').toLowerCase();

/**
 * Reshape's own form (qits-3087, ported from qits-projects-frontend's reshape panel): the item as
 * another archetype (every one but an issue, from the registry) and under another parent (an open
 * item of a strictly shallower archetype, `legalParents`; none, a root, where the archetype may
 * be one). Check reads the item whole (`RESHAPE_SOURCE`, `getWork`) and says what the reshape
 * leaves behind: what the item holds that the new archetype does not permit. Confirm reshape then
 * restates it whole (`qitsMutation(RESHAPE_WORK)`, `putWork`): `PUT` clears what it does not name,
 * so everything kept is carried as read. A ticket the item becomes is a bug until edited. What the
 * new archetype requires and the item lacks, and a refusal, show below the buttons. `reshaped`
 * fires once it went through (the page then reads the item and the project's work again).
 */
@Component({
  selector: 'app-work-reshape',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    <div
      class="flex flex-col gap-3 rounded-md border border-line-strong bg-surface-subtle p-4 text-sm"
      role="group"
      [attr.aria-label]="'Reshape ' + qualifiedId()"
    >
      <p class="m-0 font-semibold text-fg">Reshape {{ qualifiedId() }}</p>
      <label class="flex flex-col gap-1 text-fg">
        Make it a
        <select
          class="h-8 w-full max-w-xs rounded-md border border-line-strong px-2 text-sm"
          aria-label="Archetype"
          (change)="pickTarget($event)"
        >
          @for (option of targets(); track option.archetype) {
            <option
              [qitsEntity]="option"
              entityKey="archetype"
              [fieldOf]="option"
              [qitsField]="{ derived: ['archetype'] }"
              [value]="option.archetype"
              [selected]="option.archetype === target()"
            >
              {{ word(option.archetype) }}
            </option>
          }
        </select>
      </label>
      <label class="flex flex-col gap-1 text-fg">
        Under
        <select
          class="h-8 w-full rounded-md border border-line-strong px-2 text-sm"
          aria-label="Parent"
          (change)="pickParent($event)"
        >
          @if (mayBeRoot()) {
            <option value="" [selected]="!parent()">No parent: a root</option>
          }
          @for (option of parents(); track option.qualifiedId) {
            <option
              [qitsEntity]="option"
              entityKey="qualifiedId"
              [fieldOf]="option"
              [qitsField]="{ derived: ['qualifiedId', 'title'] }"
              [value]="option.qualifiedId"
              [selected]="option.qualifiedId === parent()"
            >
              {{ option.qualifiedId }} {{ option.title }}
            </option>
          }
        </select>
      </label>
      @if (!mayBeRoot() && parents().length === 0) {
        <p class="m-0 text-fg-soft">No open item can hold a {{ word(target()) }}.</p>
      }
      @if (checked(); as checked) {
        <p class="m-0 text-fg" data-reshape-loses>
          @if (checked.lost.length) {
            It loses its {{ checked.lost.join(', ') }}.
          } @else {
            It loses nothing.
          }
        </p>
      }
      <div class="flex justify-end gap-2">
        <ui-action-button [action]="cancelAction()" />
        <ui-action-button [action]="confirmAction()" />
      </div>
      @if (failure(); as failure) {
        <p class="m-0 text-danger" role="alert">{{ failure }}</p>
      }
    </div>
  `,
})
export class WorkReshape {
  private readonly reshaping = qitsMutation(RESHAPE_WORK);

  /** The item, which no parent may be (nor any item under it). */
  readonly qualifiedId = input.required<string>();
  readonly archetype = input.required<string>();
  /** The item's parent's qualified id now; null for a root. */
  readonly currentParent = input<string | null>(null);
  /** The archetype registry, every archetype. */
  readonly registry = input.required<readonly ArchetypeEntry[]>();
  /** The project's work, for the parents. */
  readonly rows = input.required<readonly WorkRow[]>();
  readonly reshaped = output<void>();
  readonly cancelled = output<void>();

  protected readonly word = word;

  protected readonly targets = computed(() => reshapeTargets(this.registry()));

  protected readonly target = linkedSignal(() => this.archetype());
  private readonly targetEntry = computed(() =>
    this.targets().find((entry) => entry.archetype === this.target()),
  );
  protected readonly mayBeRoot = computed(() => !!this.targetEntry()?.mayBeRoot);

  protected readonly parents = computed(() => {
    const entry = this.targetEntry();
    return entry ? legalParents(this.rows(), this.registry(), entry, this.qualifiedId()) : [];
  });

  /** The parent picked: the current one while it may hold the target, else the first that may. */
  protected readonly parent = linkedSignal((): string | null => {
    const parents = this.parents();
    const current = this.currentParent();
    if (current && parents.some((p) => p.qualifiedId === current)) return current;
    return this.mayBeRoot() ? null : (parents[0]?.qualifiedId ?? null);
  });

  /** The restatement Check built; cleared by any change of the form. */
  protected readonly checked = signal<Reshape | null>(null);
  protected readonly writing = signal(false);
  protected readonly failure = signal<string | null>(null);

  private readonly placeable = computed(() => this.mayBeRoot() || !!this.parent());

  protected readonly confirmAction = computed((): Action => {
    const checked = this.checked();
    return {
      label: this.writing()
        ? checked
          ? 'Reshaping…'
          : 'Checking…'
        : checked
          ? 'Confirm reshape'
          : 'Check',
      variant: checked ? 'danger' : 'muted',
      disabled: this.writing(),
      callback: () => void (checked ? this.confirm(checked) : this.check()),
    };
  });

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.writing(),
    callback: () => this.cancelled.emit(),
  }));

  protected pickTarget(event: Event): void {
    this.target.set((event.target as HTMLSelectElement).value);
    this.reset();
  }

  protected pickParent(event: Event): void {
    this.parent.set((event.target as HTMLSelectElement).value || null);
    this.reset();
  }

  private reset(): void {
    this.checked.set(null);
    this.failure.set(null);
  }

  /** Reads the item whole and builds its restatement; says what it lacks, if anything. */
  private async check(): Promise<void> {
    const target = this.targetEntry();
    if (!target || this.writing()) return;
    if (!this.placeable()) {
      this.failure.set(`Pick the item it goes under.`);
      return;
    }
    this.writing.set(true);
    this.failure.set(null);
    try {
      const { data, error, response } = await RESHAPE_SOURCE.fetch({
        path: { qualifiedId: this.qualifiedId() },
      });
      if (error !== undefined || !data) {
        this.failure.set(`Could not read it — ${workWriteRefusal(error, response?.status)}`);
        return;
      }
      const reshape = reshapeBody(data, target, this.parent());
      if (reshape.missing.length) {
        this.failure.set(
          `A ${word(target.archetype)} needs its ${reshape.missing.join(', ')}: edit it first.`,
        );
        return;
      }
      this.checked.set(reshape);
    } finally {
      this.writing.set(false);
    }
  }

  private async confirm(reshape: Reshape): Promise<void> {
    if (this.writing()) return;
    this.writing.set(true);
    this.failure.set(null);
    try {
      await this.reshaping.run(reshapeParams(this.qualifiedId(), reshape.body));
      this.reshaped.emit();
    } catch (error) {
      this.failure.set(
        assigneeRefusal(error) ?? `Could not reshape it — ${workWriteRunRefusal(error)}`,
      );
    } finally {
      this.writing.set(false);
    }
  }
}
