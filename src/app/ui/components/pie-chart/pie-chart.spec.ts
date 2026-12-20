import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { exit, outcomes } from '@qits/angular';
import {
  percentText,
  PieChart,
  pieGeometry,
  plainPieValue,
  slicePath,
  type PieSegment,
} from './pie-chart';

describe('percentText', () => {
  it('writes one decimal, a sliver as <0.1%, and nothing as 0%', () => {
    expect(percentText(0.425)).toBe('42.5%');
    expect(percentText(1)).toBe('100%');
    expect(percentText(0.1)).toBe('10%');
    expect(percentText(0.0004)).toBe('<0.1%');
    expect(percentText(0)).toBe('0%');
    expect(percentText(Number.NaN)).toBe('0%');
  });
});

describe('plainPieValue', () => {
  it('writes six significant digits, and — for no number', () => {
    expect(plainPieValue(1234.56789)).toBe('1234.57');
    expect(plainPieValue(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('slicePath', () => {
  it('draws a quarter from the top clockwise, with the hole cut out', () => {
    expect(slicePath(0, 0.25)).toBe('M 0 -1 A 1 1 0 0 1 1 0 L 0.58 0 A 0.58 0.58 0 0 0 0 -0.58 Z');
  });

  it('takes the long way round past half a turn', () => {
    expect(slicePath(0, 0.75)).toContain('A 1 1 0 1 1 -1 0');
  });

  it('draws a whole ring as two half arcs each way', () => {
    expect(slicePath(0, 1)).toBe(
      'M 0 -1 A 1 1 0 1 1 0 1 A 1 1 0 1 1 0 -1 M 0 -0.58 A 0.58 0.58 0 1 0 0 0.58 A 0.58 0.58 0 1 0 0 -0.58 Z',
    );
  });
});

describe('pieGeometry', () => {
  const segments: PieSegment[] = [
    { key: 'a', label: 'a', value: 3, sublabel: 'app-a' },
    { key: 'b', label: 'b', value: 1, colour: 'faint' },
    { key: 'c', label: 'c', value: 0 },
    { key: 'd', label: 'd', value: Number.NaN },
  ];

  it('places the slices clockwise in order, each with its share, colour and title', () => {
    const geometry = pieGeometry(segments);
    expect(geometry.total).toBe(4);
    expect(geometry.slices.map((s) => [s.share, s.percent, s.colour])).toEqual([
      [0.75, '75%', 'accent'],
      [0.25, '25%', 'faint'],
      [0, '0%', 'warning'],
      [0, '0%', 'special'],
    ]);
    expect(geometry.slices[0].title).toBe('a · app-a: 3 (75%)');
    expect(geometry.slices[1].path.startsWith('M -1 0')).toBe(true);
    expect(geometry.slices[2].path).toBe('');
    expect(geometry.summary).toBe(
      '4 slices, total 4: a · app-a: 3 (75%); b: 1 (25%); c: 0 (0%); d: — (0%)',
    );
  });

  it('says nothing is drawn when no slice has a size', () => {
    const geometry = pieGeometry([{ key: 'a', label: 'a', value: -1 }], (v) => `${v} B`);
    expect(geometry.total).toBe(0);
    expect(geometry.summary).toBe('nothing to draw');
    expect(geometry.slices[0].value).toBe('-1 B');
  });

  it('cycles the palette past its end', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ key: `${i}`, label: `${i}`, value: 1 }));
    expect(pieGeometry(many).slices[8].colour).toBe('accent');
  });
});

@Component({
  imports: [PieChart],
  template: `
    <ui-pie-chart
      label="storage"
      [segments]="segments()"
      [formatValue]="format"
      (segmentClick)="clicked.push($event.key)"
    />
  `,
})
class Host {
  readonly segments = signal<readonly PieSegment[]>([]);
  readonly clicked: string[] = [];
  readonly format = (value: number) => `${value} B`;
  readonly opening = outcomes('open-metric-application', {
    repository: exit('projects/:slug/components/:repo'),
  });
}

describe('PieChart', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  function render(segments: (host: Host) => PieSegment[]) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.segments.set(segments(fixture.componentInstance));
    fixture.detectChanges();
    return {
      fixture,
      host: fixture.componentInstance,
      element: fixture.nativeElement as HTMLElement,
    };
  }

  it('draws a slice and a legend row per segment, the total in the hole', () => {
    const { element } = render(() => [
      { key: 'a', label: 'a', value: 3 },
      { key: 'b', label: 'b', value: 1, clickable: false },
    ]);
    expect(element.querySelectorAll('path[data-slice]')).toHaveLength(2);
    expect(element.querySelector('[data-total]')?.textContent?.trim()).toBe('4 B');
    expect(element.querySelector('figure')?.getAttribute('aria-label')).toBe(
      'storage: 2 slices, total 4 B: a: 3 B (75%); b: 1 B (25%)',
    );
    const rows = [...element.querySelectorAll<HTMLElement>('[data-legend]')];
    expect(rows.map((row) => row.querySelector('[data-percent]')?.textContent?.trim())).toEqual([
      '75%',
      '25%',
    ]);
    // Only the clickable slice is a button.
    expect(rows[0].querySelector('button')?.textContent?.trim()).toBe('a');
    expect(rows[1].querySelector('button')).toBeNull();
  });

  it('emits a click on a clickable slice or its legend button, never on another', () => {
    const { element, host } = render(() => [
      { key: 'a', label: 'a', value: 3 },
      { key: 'b', label: 'b', value: 1, clickable: false },
    ]);
    element.querySelector<HTMLElement>('[data-legend="a"] button')!.click();
    element.querySelector('path[data-slice="a"]')!.dispatchEvent(new MouseEvent('click'));
    element.querySelector('path[data-slice="b"]')!.dispatchEvent(new MouseEvent('click'));
    expect(host.clicked).toEqual(['a', 'a']);
  });

  it('dims the other slices while one is hovered or focused', () => {
    const { element, fixture } = render(() => [
      { key: 'a', label: 'a', value: 3 },
      { key: 'b', label: 'b', value: 1 },
    ]);
    const slice = (key: string) => element.querySelector<SVGElement>(`path[data-slice="${key}"]`)!;
    element.querySelector('[data-legend="a"] button')!.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(slice('a').style.opacity).toBe('1');
    expect(slice('b').style.opacity).toBe('0.35');
    expect(element.querySelector('[data-legend="a"]')?.classList).toContain('bg-surface-muted');
    element.querySelector('[data-legend="a"] button')!.dispatchEvent(new FocusEvent('blur'));
    slice('b').dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(slice('a').style.opacity).toBe('0.35');
    slice('b').dispatchEvent(new MouseEvent('mouseleave'));
    element.querySelector('[data-legend="a"]')!.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(slice('b').style.opacity).toBe('0.35');
    element.querySelector('[data-legend="a"]')!.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(slice('b').style.opacity).toBe('1');
  });

  it('writes a sublabel, as a link where the segment has one', () => {
    const { element } = render((host) => [
      {
        key: 'a',
        label: 'qits_ci',
        sublabel: 'qits-ci',
        value: 3,
        link: { exit: host.opening.repository, params: { slug: 'qits', repo: 'qits-ci-service' } },
      },
      { key: 'b', label: 'postgres', sublabel: 'none', value: 1 },
    ]);
    const link = element.querySelector<HTMLAnchorElement>('[data-legend="a"] a[data-sublabel]');
    expect(link?.textContent?.trim()).toBe('qits-ci');
    expect(link?.getAttribute('href')).toBe('/projects/qits/components/qits-ci-service');
    expect(element.querySelector('[data-legend="b"] span[data-sublabel]')?.textContent).toBe(
      'none',
    );
  });

  it('draws an empty ring when nothing has a size', () => {
    const { element } = render(() => [{ key: 'a', label: 'a', value: 0 }]);
    expect(element.querySelector('[data-empty-ring]')).not.toBeNull();
    expect(element.querySelector('path[data-slice]')).toBeNull();
    expect(element.querySelector('[data-total]')?.textContent?.trim()).toBe('no data');
  });
});
