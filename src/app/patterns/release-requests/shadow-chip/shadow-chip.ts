import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { QitsEntity, QitsField } from '@qits/angular';
import { shadowChip } from '$core/release/shadow-release';
import type { ShadowPair } from '$core/release/shadow-release.consumes';
import { Chip } from '$ui/components/chip/chip';

/**
 * A release request list's chip for the new release service's mirror of one request (qits-3380):
 * "new: <mirror id>: <verdict>", toned by the verdict, its tooltip the mirror's state and how the
 * two flows compare; "new: not mirrored" when the run has no mirror of it, the reason in the
 * tooltip. Nothing while the list's pairs are not read (`loaded` false) or could not be read.
 *
 * The page reads the pairs once for the whole list and hands each row its pair. The pairs carry
 * no target: the target of a mirror is on its request's page.
 *
 * Marks (qits-2141): the chip is the pair (`qitsEntity` by `repoId`), its label derived from the
 * mirror's id, state and verdict.
 */
@Component({
  selector: 'app-shadow-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsEntity, QitsField],
  host: { class: 'contents' },
  template: `
    @if (loaded()) {
      @if (pair(); as found) {
        <span class="contents" [qitsEntity]="found" entityKey="repoId">
          <ui-chip
            data-testid="shadow-chip"
            [label]="'new: ' + chip().label"
            [tone]="chip().tone"
            [title]="chip().title"
            [fieldOf]="found"
            [qitsField]="marks.chip"
          />
        </span>
      } @else {
        <ui-chip
          data-testid="shadow-chip"
          label="new: not mirrored"
          title="The new release service has no mirror of this request."
        />
      }
    }
  `,
})
export class ShadowChip {
  /** The request's pair; undefined when the run has none. */
  readonly pair = input<ShadowPair | undefined>(undefined);
  /** Whether the list's pairs are read: until then the chip shows nothing. */
  readonly loaded = input(false);

  protected readonly marks = MARKS;
  protected readonly chip = computed(() => shadowChip(this.pair()));
}

/** The data marks (qits-2141) of the chip: what its label is derived from. */
const MARKS = {
  chip: { derived: ['release', 'same', 'detail'] },
} as const;
