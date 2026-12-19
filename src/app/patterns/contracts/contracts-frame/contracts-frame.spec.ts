import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { BundleLookup } from '$core/contracts/contracts-view';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { ContractsFrame } from './contracts-frame';

@Component({
  imports: [ContractsFrame],
  template: `
    <app-contracts-frame
      heading="Entities"
      slug="qits"
      repo="r"
      [lookup]="lookup()"
      [section]="section()"
      [excludedCount]="excluded()"
    >
      <p class="content">content</p>
    </app-contracts-frame>
  `,
})
class Host {
  readonly lookup = signal<BundleLookup>({ status: 'loading' });
  readonly section = signal<'excluded' | undefined>(undefined);
  readonly excluded = signal<number | undefined>(undefined);
}

const text = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('ContractsFrame', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug/components/:repo/contracts', children: [] },
          { path: 'projects/:slug/components/:repo/entities', children: [] },
          { path: 'projects/:slug/components/:repo/contracts/excluded', children: [] },
        ]),
        provideTestPlatformOrigins(),
      ],
    });
  });

  function render(
    lookup: BundleLookup,
    { section, excluded }: { section?: 'excluded'; excluded?: number } = {},
  ) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.lookup.set(lookup);
    fixture.componentInstance.section.set(section);
    fixture.componentInstance.excluded.set(excluded);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const LOADED: BundleLookup = {
    status: 'loaded',
    site: { site: '@contracts/qits-r', version: '1.0', repository: 'r' },
  };

  const tabs = (element: HTMLElement) =>
    [...element.querySelectorAll<HTMLAnchorElement>('a.section')].map((a) => [
      text(a),
      a.getAttribute('aria-current'),
    ]);

  it('shows the bundle, the two lists and the content once found', async () => {
    // The open list's tab is marked current by its exit, from the router's URL.
    await TestBed.inject(Router).navigateByUrl('/projects/qits/components/r/entities');
    const element = render({
      status: 'loaded',
      site: { site: '@contracts/qits-r', version: '1.0', repository: 'r' },
    });
    expect(text(element.querySelector('h1'))).toBe('Entities');
    expect(text(element.querySelector('.site'))).toBe('@contracts/qits-r 1.0');
    // No docs reader link: the reader hands contracts back to this page (qits-2337).
    expect(element.querySelector('a.docs')).toBeNull();
    const sections = [...element.querySelectorAll<HTMLAnchorElement>('a.section')];
    expect(
      sections.map((a) => [text(a), a.getAttribute('href'), a.getAttribute('aria-current')]),
    ).toEqual([
      ['Contracts', '/projects/qits/components/r/contracts', null],
      ['Entities', '/projects/qits/components/r/entities', 'page'],
      ['Excluded calls', '/projects/qits/components/r/contracts/excluded', null],
    ]);
    expect(element.querySelector('.content')).not.toBeNull();
  });

  it('counts the excluded calls on their tab, and shows no count for none', async () => {
    await TestBed.inject(Router).navigateByUrl('/projects/qits/components/r/contracts');
    let element = render(LOADED, { excluded: 6 });
    expect(text(element.querySelector('a.section:last-child .excluded-count'))).toBe('6');
    expect(tabs(element)).toEqual([
      ['Contracts', 'page'],
      ['Entities', null],
      ['Excluded calls 6', null],
    ]);
    element = render(LOADED, { excluded: 0 });
    expect(element.querySelector('.excluded-count')).toBeNull();
    element = render(LOADED);
    expect(element.querySelector('.excluded-count')).toBeNull();
  });

  it('marks the Excluded calls tab alone as current on its page, below the Contracts path', async () => {
    await TestBed.inject(Router).navigateByUrl('/projects/qits/components/r/contracts/excluded');
    const element = render(LOADED, { section: 'excluded', excluded: 2 });
    expect(tabs(element)).toEqual([
      ['Contracts', null],
      ['Entities', null],
      ['Excluded calls 2', 'page'],
    ]);
  });

  it('says why there is nothing to show, and hides the content', () => {
    let element = render({ status: 'none' });
    expect(text(element.querySelector('.none'))).toBe('No contracts bundle is published for r.');
    expect(element.querySelector('.content')).toBeNull();
    element = render({ status: 'unreadable', sites: ['@contracts/a', '@contracts/b'] });
    expect(text(element.querySelector('.unreadable'))).toBe(
      'Could not read @contracts/a, @contracts/b, so whether r publishes a contracts bundle is not known.',
    );
    element = render({ status: 'error' });
    expect(element.querySelector('[aria-label="Failed to load"]')).not.toBeNull();
  });
});
