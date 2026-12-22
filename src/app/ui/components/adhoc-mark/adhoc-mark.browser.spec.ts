import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { AdhocMark } from './adhoc-mark';

/** Screenshots of the ad-hoc mark: yours, another person's, one with no machine yet, a long one. */
@Component({
  imports: [AdhocMark],
  host: { class: 'flex w-[20rem] flex-col items-start gap-3 p-4 text-sm' },
  template: `
    <ui-adhoc-mark who="you" machine="contract-laptop" />
    <ui-adhoc-mark who="alex" machine="contract-desktop" />
    <ui-adhoc-mark who="another person" />
    <ui-adhoc-mark who="another person" machine="a-machine-with-a-very-long-host-name.example" />
  `,
})
class Variants {}

describe('AdhocMark (screenshots)', () => {
  it('draws who leads it and where', async () => {
    const fixture = TestBed.createComponent(Variants);
    fixture.detectChanges();
    await expect
      .element(page.elementLocator(fixture.nativeElement))
      .toMatchScreenshot('variants', { kind: 'DATA' });
  });
});
