import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { AdhocMark } from '$ui/components/adhoc-mark/adhoc-mark';
import { AdminMark } from './admin-mark';

/** Screenshots of the admin mark: alone, and before the ad-hoc mark, as an agent's row draws it. */
@Component({
  imports: [AdhocMark, AdminMark],
  host: { class: 'flex w-[20rem] flex-col items-start gap-3 p-4 text-sm' },
  template: `
    <ui-admin-mark />
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <ui-admin-mark />
      <ui-adhoc-mark who="you" machine="contract-laptop" />
    </div>
  `,
})
class Variants {}

describe('AdminMark (screenshots)', () => {
  it('draws the mark, alone and beside the ad-hoc mark', async () => {
    const fixture = TestBed.createComponent(Variants);
    fixture.detectChanges();
    await expect
      .element(page.elementLocator(fixture.nativeElement))
      .toMatchScreenshot('variants', { kind: 'DATA' });
  });
});
