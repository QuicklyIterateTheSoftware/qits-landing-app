import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { Spinner } from '$ui/components/spinner/spinner';
import { Stat } from './stat';

/** Screenshots of the stat tile: label lengths, value sizes and the loading spinner. */
@Component({
  imports: [Spinner, Stat],
  host: { class: 'grid w-[40rem] grid-cols-3 gap-4 p-4' },
  template: `
    <ui-stat label="Components">52</ui-stat>
    <ui-stat label="Work" mirrored>7</ui-stat>
    <ui-stat label="Repositories with open release requests">3</ui-stat>
    <ui-stat label="Lines">1,319,512</ui-stat>
    <ui-spinner><ui-stat label="Components">–</ui-stat></ui-spinner>
  `,
})
class Variants {}

@Component({
  imports: [Stat],
  host: { class: 'block w-[40rem] space-y-4 p-4' },
  template: `
    <div class="grid grid-cols-3 gap-4" data-label-row>
      <ui-stat label="Components">52</ui-stat>
      <ui-stat label="Work" mirrored>7</ui-stat>
      <ui-stat label="Repositories with open release requests">3</ui-stat>
    </div>
    <div class="grid grid-cols-3 gap-4" data-value-row>
      <ui-stat label="Repository total">
        <span>512 KiB</span>
        <span class="mt-1 block text-xs font-normal text-fg-muted">4 snapshots · main</span>
      </ui-stat>
      <ui-stat label="Latest backup run">No run yet</ui-stat>
      <ui-stat label="Latest restore test" mirrored>No run yet</ui-stat>
    </div>
  `,
})
class UnevenGridRows {}

@Component({
  imports: [Stat],
  host: { class: 'flex w-[40rem] gap-4 p-4' },
  template: `
    <div class="h-48 w-48" data-block-wrapper>
      <ui-stat label="Block flow">52</ui-stat>
    </div>
    <div class="flex h-48 w-48 items-start" data-flex-start-wrapper>
      <ui-stat label="Flex start">52</ui-stat>
    </div>
    <div class="w-48" data-intrinsic-wrapper>
      <ui-stat label="Intrinsic">52</ui-stat>
    </div>
  `,
})
class NonStretchedCallers {}

describe('Stat (screenshots)', () => {
  it('draws the variants', async () => {
    const fixture = TestBed.createComponent(Variants);
    fixture.detectChanges();
    await expect
      .element(page.elementLocator(fixture.nativeElement))
      .toMatchScreenshot('variants', { kind: 'DATA' });
  });

  it('stretches tiles in uneven grid rows to equal height while keeping labels top-aligned', () => {
    const fixture = TestBed.createComponent(UnevenGridRows);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    const assertEqualRow = (selector: string, tallerPart: 'dt' | 'dd', tallerIndex: number) => {
      const row = root.querySelector<HTMLElement>(selector)!;
      const stats = Array.from(row.querySelectorAll<HTMLElement>('ui-stat'));
      expect(stats).toHaveLength(3);

      const dls = stats.map((stat) =>
        stat.querySelector<HTMLElement>('dl')!.getBoundingClientRect(),
      );
      const dts = stats.map((stat) =>
        stat.querySelector<HTMLElement>('dt')!.getBoundingClientRect(),
      );
      const dds = stats.map((stat) =>
        stat.querySelector<HTMLElement>('dd')!.getBoundingClientRect(),
      );
      const parts = tallerPart === 'dt' ? dts : dds;

      const shorterIndex = tallerIndex === 0 ? 1 : 0;
      expect(parts[tallerIndex].height).toBeGreaterThan(parts[shorterIndex].height);

      for (let i = 0; i < stats.length; i++) {
        expect(dls[i].height).toBeCloseTo(dls[tallerIndex].height, 1);
        expect(dts[i].top).toBeCloseTo(dls[i].top, 1);
        expect(dds[i].top).toBeCloseTo(dts[i].bottom, 1);
      }
    };

    assertEqualRow('[data-label-row]', 'dt', 2);
    assertEqualRow('[data-value-row]', 'dd', 0);
  });

  it('keeps intrinsic height for non-grid and non-stretched callers', () => {
    const fixture = TestBed.createComponent(NonStretchedCallers);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    const measure = (selector: string) => {
      const wrapper = root.querySelector<HTMLElement>(selector)!;
      return {
        wrapper: wrapper.getBoundingClientRect().height,
        host: wrapper.querySelector<HTMLElement>('ui-stat')!.getBoundingClientRect().height,
        dl: wrapper.querySelector<HTMLElement>('dl')!.getBoundingClientRect().height,
      };
    };

    const intrinsic = measure('[data-intrinsic-wrapper]');
    const blockFlow = measure('[data-block-wrapper]');
    const flexStart = measure('[data-flex-start-wrapper]');

    expect(intrinsic.dl).toBeGreaterThan(0);
    expect(blockFlow.host).toBeCloseTo(intrinsic.host, 1);
    expect(blockFlow.dl).toBeCloseTo(intrinsic.dl, 1);
    expect(blockFlow.dl).toBeLessThan(blockFlow.wrapper);

    expect(flexStart.host).toBeCloseTo(intrinsic.host, 1);
    expect(flexStart.dl).toBeCloseTo(intrinsic.dl, 1);
    expect(flexStart.dl).toBeLessThan(flexStart.wrapper);
  });
});
