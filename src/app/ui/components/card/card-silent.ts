import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BaseCard } from './base-card';

/** A `BaseCard` on a subtler background, for cards that sit in a grid rather than stand out. */
@Component({
  selector: 'ui-card-silent',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BaseCard],
  host: { class: 'block' },
  template: `
    <ui-base-card class="[--card-background:var(--color-surface-subtle)]">
      <ng-content select="card-header" ngProjectAs="card-header" />
      <ng-content select="card-body" ngProjectAs="card-body" />
      <ng-content select="card-expandable" ngProjectAs="card-expandable" />
      <ng-content select="card-footer" ngProjectAs="card-footer" />
    </ui-base-card>
  `,
})
export class CardSilent {}
