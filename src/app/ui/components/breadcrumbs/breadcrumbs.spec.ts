import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { external, outcomes, QITS_LEAVE_APP } from '@qits/angular';
import { uiSpecExits } from '../../../../testing/ui-exits';
import type { InteractionSlug } from '../../../interactions';
import { Breadcrumbs, Crumb, type UiEntry } from './breadcrumbs';

/** The trail of a work item: each crumb before it with a synthetic exit (`uiSpecExits`). */
function trailOf(to: ReturnType<typeof uiSpecExits>): readonly Crumb[] {
  const params = { slug: 'qits' };
  return [
    { label: 'Projects', exit: to.projects },
    { label: 'qits', exit: to.project, params },
    { label: 'Work', exit: to.work, params },
    { label: 'qits-112' },
  ];
}

@Component({
  imports: [Breadcrumbs],
  template: `<ui-breadcrumbs
    [home]="home"
    [crumbs]="crumbs()"
    [current]="current()"
    [uis]="uis()"
    ui="one"
  />`,
})
class Host {
  private readonly to = uiSpecExits();
  private readonly far = outcomes('ui-spec' as InteractionSlug, { far: external('far') }).far;
  readonly home: Crumb = { label: 'qits', exit: this.to.home };
  readonly trail = trailOf(this.to);
  readonly crumbs = signal<readonly Crumb[]>(this.trail);
  readonly current = signal<'page' | 'location'>('page');
  readonly uis = signal<readonly UiEntry[]>([]);
  readonly entries: readonly UiEntry[] = [
    { kind: 'route', key: 'one', label: 'One', exit: this.to.home },
    { kind: 'route', key: 'two', label: 'Two', exit: this.to.projects },
    {
      kind: 'external',
      key: 'far',
      label: 'Far',
      href: 'https://far.example.test/',
      open: this.far,
    },
    { kind: 'external', key: 'unknown', label: 'Unknown', href: '', open: this.far },
  ];
}

/** A class list, sorted, as one string. */
const classes = (element: Element | null | undefined) =>
  (element?.className ?? '').split(' ').filter(Boolean).sort().join(' ');

/** The trail, or the first `length` crumbs of it, its last one current as `current`. */
function render(length?: number, current: 'page' | 'location' = 'page') {
  TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }])] });
  const fixture = TestBed.createComponent(Host);
  const trail = fixture.componentInstance.trail;
  fixture.componentInstance.crumbs.set(length === undefined ? trail : trail.slice(0, length));
  fixture.componentInstance.current.set(current);
  fixture.detectChanges();
  const element = fixture.nativeElement as HTMLElement;
  const ellipsis = element.querySelector<HTMLElement>('[data-crumbs-ellipsis]');
  const button = ellipsis?.querySelector<HTMLButtonElement>('button') as HTMLButtonElement;
  const panel = ellipsis?.querySelector<HTMLElement>('[role="region"]') as HTMLElement;
  const list = element.querySelector<HTMLElement>('nav > ol')!;
  const [brand, ...items] = [...list.querySelectorAll<HTMLElement>(':scope > li')];
  return { fixture, element, ellipsis, button, panel, list, brand, items };
}

describe('Breadcrumbs', () => {
  it('keeps the whole trail in the DOM and marks the last crumb as the current page', () => {
    const { brand, items } = render();
    expect(brand.querySelector('a')?.getAttribute('href')).toBe('/');
    expect(brand.querySelector('a')?.textContent?.trim()).toBe('qits');
    expect(classes(brand.querySelector('a'))).toContain('font-bold');
    expect(items.map((item) => item.textContent?.replaceAll('›', '').trim())).toEqual([
      'Projects',
      'qits',
      'Work',
      'qits-112',
    ]);
    // The current page is text, not a link; the crumbs before it are links, none of them current.
    expect(items[3].querySelector('a')).toBeNull();
    expect(items[3].querySelector('span[aria-current]')?.getAttribute('aria-current')).toBe('page');
    expect(items.slice(0, 3).map((item) => item.querySelector('a')?.getAttribute('href'))).toEqual([
      '/projects',
      '/projects/qits',
      '/projects/qits/work',
    ]);
    expect(items.slice(0, 3).some((item) => item.querySelector('[aria-current]'))).toBe(false);
  });

  it('shows only the parent and the current page on a narrow screen', () => {
    const { brand, items } = render();
    expect(classes(brand)).toContain('hidden');
    expect(classes(brand)).toContain('md:flex');
    expect(items.map((item) => classes(item))).toEqual([
      'hidden items-center md:flex min-w-0 overflow-hidden shrink-[1000]',
      'hidden items-center md:flex min-w-0 overflow-hidden shrink-[1000]',
      'flex items-center min-w-0 overflow-hidden shrink-[1000]',
      // The current page shrinks last, and below md comes first in the reversed, wrapping list.
      'flex items-center max-md:-order-1 min-w-0 overflow-hidden',
    ]);
  });

  it('puts no separator after the "…" on a narrow screen, and the parent’s inside the parent', () => {
    const { ellipsis, items } = render();
    expect(ellipsis?.textContent).not.toContain('›');
    const separators = items.map((item) =>
      [...item.querySelectorAll('span[aria-hidden="true"]')].map((separator) => classes(separator)),
    );
    expect(separators).toEqual([
      ['px-2 shrink-0 text-fg-faint'],
      ['px-2 shrink-0 text-fg-faint'],
      // The parent: its leading separator only from md up, its trailing one only below.
      [
        'hidden md:inline px-2 shrink-0 text-fg-faint',
        "after:content-['›'] md:hidden px-2 shrink-0 text-fg-faint",
      ],
      ['hidden md:inline px-2 shrink-0 text-fg-faint'],
    ]);
    // The parent's trailing separator comes after its label, so it clips with the parent; it is
    // generated content, so the trail's text has one "›" between the parent and the current page.
    expect(items[2].lastElementChild?.matches('span[aria-hidden="true"]')).toBe(true);
    expect(items[2].lastElementChild?.textContent).toBe('');
  });

  it('makes the "…" a menu button, below md only, named by the path before the current page', () => {
    const { element, ellipsis: found, button, panel } = render();
    const ellipsis = found!;
    expect(element.querySelectorAll('[data-crumbs-ellipsis]')).toHaveLength(1);
    expect(classes(ellipsis)).toContain('md:hidden');
    expect(classes(ellipsis)).not.toMatch(/(^| )hidden/);
    // Outside the trail's list, which clips.
    expect(ellipsis.closest('ol')).toBeNull();
    expect(button.type).toBe('button');
    expect(button.getAttribute('aria-haspopup')).toBe('true');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe(
      'Show the full path: qits › Projects › qits › Work',
    );
    expect(panel.getAttribute('aria-label')).toBe('Full path');
    expect(classes(panel)).toContain('left-0');
  });

  it('lists the whole path in the panel: the brand and the ancestors as links, then the current page', () => {
    const { panel } = render();
    const rows = [...panel.querySelectorAll('li')];
    expect(rows.map((row) => row.textContent?.trim())).toEqual([
      'qits',
      'Projects',
      'qits',
      'Work',
      'qits-112',
    ]);
    expect(rows.slice(0, -1).map((row) => row.querySelector('a')?.getAttribute('href'))).toEqual([
      '/',
      '/projects',
      '/projects/qits',
      '/projects/qits/work',
    ]);
    const current = rows.at(-1)!;
    expect(current.querySelector('a')).toBeNull();
    const span = current.querySelector('span')!;
    expect(span.getAttribute('aria-current')).toBe('page');
    expect(classes(span)).toContain('break-words');
    expect(classes(span)).not.toContain('truncate');
  });

  it('opens the panel from the "…" and closes it when a link in it is followed', async () => {
    const { fixture, button, panel } = render();
    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(panel.classList).not.toContain('hidden');
    panel.querySelector<HTMLAnchorElement>('a[href="/projects"]')!.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(panel.classList).toContain('hidden');
    await fixture.whenStable();
  });

  it('shows the single crumb after the "…" on a narrow screen, with the brand in the panel', () => {
    const { brand, button, panel, items } = render(1);
    expect(classes(brand)).toContain('hidden');
    expect(items).toHaveLength(1);
    expect(classes(items[0])).toBe('flex items-center max-md:-order-1 min-w-0 overflow-hidden');
    expect(classes(items[0].querySelector('span[aria-hidden="true"]'))).toBe(
      'hidden md:inline px-2 shrink-0 text-fg-faint',
    );
    expect(items[0].querySelectorAll('span[aria-hidden="true"]')).toHaveLength(1);
    expect(button.getAttribute('aria-label')).toBe('Show the full path: qits');
    expect([...panel.querySelectorAll('li')].map((row) => row.textContent?.trim())).toEqual([
      'qits',
      'Projects',
    ]);
  });

  it('marks the last crumb `location` when it names where the page is, in the trail and the panel (qits-2570)', () => {
    const { items, panel } = render(2, 'location');
    expect(items[1].querySelector('a')).toBeNull();
    expect(items[1].querySelector('span[aria-current]')?.getAttribute('aria-current')).toBe(
      'location',
    );
    expect(items[0].querySelector('[aria-current]')).toBeNull();
    const rows = [...panel.querySelectorAll('li')];
    expect(rows.at(-1)?.querySelector('span')?.getAttribute('aria-current')).toBe('location');
  });

  it('makes the brand alone where the user is: text, not a link, at every width, with no "…" (qits-2570)', () => {
    const { element, ellipsis, brand, items } = render(0);
    expect(items).toHaveLength(0);
    expect(ellipsis).toBeNull();
    expect(element.querySelector('button')).toBeNull();
    expect(brand.querySelector('a')).toBeNull();
    const span = brand.querySelector('span')!;
    expect(span.textContent?.trim()).toBe('qits');
    expect(span.getAttribute('aria-current')).toBe('page');
    expect(classes(span)).toContain('font-bold');
    // Shown below 768px too: not hidden, as the brand before crumbs is.
    expect(classes(brand)).not.toMatch(/(^| )hidden/);
    expect(classes(brand)).toMatch(/(^| )flex( |$)/);
  });

  it('marks the brand alone `location` on a page of the root layer that is not its landing page', () => {
    const { brand } = render(0, 'location');
    expect(brand.querySelector('span')?.getAttribute('aria-current')).toBe('location');
  });

  describe('the menu of applications (qits-5015)', () => {
    const left = vi.fn();
    /** The trail with `length` crumbs and the menu. */
    function withMenu(length: number) {
      left.mockClear();
      TestBed.configureTestingModule({
        providers: [{ provide: QITS_LEAVE_APP, useValue: left }],
      });
      const view = render(length);
      view.fixture.componentInstance.uis.set(view.fixture.componentInstance.entries);
      view.fixture.detectChanges();
      const menu = view.element.querySelector<HTMLElement>('[data-ui-menu]')!;
      return {
        ...view,
        opener: menu.querySelector<HTMLButtonElement>('button')!,
        menuPanel: menu.querySelector<HTMLElement>('[role="region"]')!,
      };
    }

    it('lists them beside the brand, the one the page is in marked, none without an address', () => {
      const { opener, menuPanel } = withMenu(0);
      expect(opener.getAttribute('aria-label')).toBe('Switch application');
      const links = [...menuPanel.querySelectorAll('a')];
      expect(links.map((link) => link.textContent?.trim())).toEqual(['One', 'Two', 'Far']);
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        '/',
        '/projects',
        'https://far.example.test/',
      ]);
      expect(links.map((link) => link.getAttribute('aria-current'))).toEqual(['true', null, null]);
    });

    it('opens with the button, moves the focus in, and closes with Escape and with a choice', async () => {
      const { fixture, opener, menuPanel } = withMenu(0);
      document.body.append(fixture.nativeElement);
      opener.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(opener.getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(menuPanel);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(opener.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(opener);
      opener.click();
      fixture.detectChanges();
      menuPanel.querySelector<HTMLAnchorElement>('a[href="/projects"]')!.click();
      fixture.detectChanges();
      expect(opener.getAttribute('aria-expanded')).toBe('false');
      await fixture.whenStable();
    });

    it('leaves for an external application', () => {
      const { menuPanel } = withMenu(0);
      menuPanel.querySelector<HTMLAnchorElement>('a[href^="https"]')!.click();
      expect(left).toHaveBeenCalledWith('https://far.example.test/');
    });

    it('is part of the “…” menu where crumbs take the brand’s place on a phone', () => {
      const { panel } = withMenu(1);
      const links = [...panel.querySelectorAll('[data-ui-switch] a')];
      expect(links.map((link) => link.textContent?.trim())).toEqual(['One', 'Two', 'Far']);
    });
  });
});
