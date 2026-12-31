import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideQitsWorkBriefs, workLink, type QitsWorkBrief } from '$core/work/work-briefs';
import { testWorkLink } from '../../../../testing/work-link';
import { QitsWorkRef } from './work-ref';

const BRIEF: QitsWorkBrief = {
  id: 'qits-6105',
  qualifiedId: 'qits-6105',
  archetype: 'TICKET',
  status: 'IMPLEMENTING',
  title: 'Use <qits-work-ref> InfoCard popover everywhere',
  updatedAt: '2026-01-01T00:00:00Z',
};

const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  imports: [QitsWorkRef],
  template: `
    <div (click)="outerClicks.set(outerClicks() + 1)">
      <qits-work-ref
        [lazy]="lazy()"
        [project]="project()"
        [qualifiedId]="qualifiedId()"
        [label]="label()"
        [fragment]="fragment()"
        [brief]="brief()"
      />
    </div>
    <p id="outside">Outside</p>
  `,
})
class Host {
  readonly lazy = signal(false);
  readonly project = signal<string | undefined>(undefined);
  readonly qualifiedId = signal('qits-6105');
  readonly label = signal<string | undefined>(undefined);
  readonly fragment = signal<string | undefined>(undefined);
  readonly brief = signal<QitsWorkBrief | undefined>(undefined);
  readonly outerClicks = signal(0);
}

describe('QitsWorkRef', () => {
  let requests: { project: string; ids: readonly string[] }[];
  let resolver: ((briefs: readonly QitsWorkBrief[]) => void) | undefined;
  let rejecter: ((error: unknown) => void) | undefined;
  let mode: 'immediate' | 'deferred' | 'empty' | 'error';

  function setup(useWorkLink = false) {
    requests = [];
    resolver = undefined;
    rejecter = undefined;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        useWorkLink ? workLink : testWorkLink,
        provideQitsWorkBriefs((project, ids) => {
          requests.push({ project, ids: [...ids] });
          if (mode === 'immediate') {
            return Promise.resolve(ids.includes(BRIEF.qualifiedId) ? [BRIEF] : []);
          }
          if (mode === 'empty') return Promise.resolve([]);
          if (mode === 'error') return Promise.reject(new Error('404'));
          return new Promise<readonly QitsWorkBrief[]>((resolve, reject) => {
            resolver = resolve;
            rejecter = reject;
          });
        }),
      ],
    });
  }

  function create(
    init: Partial<{
      lazy: boolean;
      project: string;
      qualifiedId: string;
      label: string;
      fragment: string;
      brief: QitsWorkBrief;
    }> = {},
  ) {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    if (init.lazy !== undefined) host.lazy.set(init.lazy);
    if (init.project !== undefined) host.project.set(init.project);
    if (init.qualifiedId !== undefined) host.qualifiedId.set(init.qualifiedId);
    if (init.label !== undefined) host.label.set(init.label);
    if (init.fragment !== undefined) host.fragment.set(init.fragment);
    if (init.brief !== undefined) host.brief.set(init.brief);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const trigger = () => element.querySelector<HTMLButtonElement>('button.qits-work-ref');
    const panel = () => element.querySelector<HTMLElement>('.qits-work-ref-panel');
    const link = () => element.querySelector<HTMLAnchorElement>('a.qits-work-ref-link');
    return { fixture, host, element, trigger, panel, link };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('default prose mode (lazy = false)', () => {
    it('fetches eagerly, stays plain text for unknown ids, and lazily mounts panel only when open', async () => {
      mode = 'empty';
      setup(true);
      const { fixture, trigger, panel, element } = create({
        project: 'qits',
        qualifiedId: 'utf-8',
      });
      await flushMicrotasks();
      fixture.detectChanges();

      expect(requests).toEqual([{ project: 'qits', ids: ['utf-8'] }]);
      expect(trigger()).toBeNull();
      expect(panel()).toBeNull();
      expect(element.querySelector('[data-qits-outcome]')).toBeNull();
      expect(element.querySelector('qits-work-ref')?.textContent).toBe('utf-8');
    });

    it('renders button once brief arrives and mounts panel with open-work-ref:opened only while open', async () => {
      mode = 'immediate';
      setup(true);
      const { fixture, trigger, panel, link, element } = create({ project: 'qits' });
      await flushMicrotasks();
      fixture.detectChanges();

      expect(trigger()?.textContent).toBe('qits-6105');
      expect(trigger()?.getAttribute('aria-expanded')).toBe('false');
      expect(trigger()?.getAttribute('aria-controls')).toBeNull();
      expect(panel()).toBeNull();
      expect(element.querySelector('[data-qits-outcome]')).toBeNull();

      trigger()!.dispatchEvent(
        new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }),
      );
      fixture.detectChanges();

      expect(trigger()?.getAttribute('aria-expanded')).toBe('true');
      expect(trigger()?.getAttribute('aria-controls')).toMatch(/^qits-work-ref-\d+$/);
      expect(panel()).not.toBeNull();
      expect(panel()!.textContent).toContain(BRIEF.title);
      expect(link()?.getAttribute('data-qits-outcome')).toBe('open-work-ref:opened');
      expect(link()?.getAttribute('href')).toBe('/work/detail/qits-6105');

      trigger()!.dispatchEvent(
        new PointerEvent('pointerleave', { bubbles: true, pointerType: 'mouse' }),
      );
      fixture.detectChanges();
      expect(panel()).toBeNull();
    });
  });

  describe('structured lazy mode (lazy = true)', () => {
    it('renders trigger immediately with zero initial HTTP requests and infers project from qualifiedId', async () => {
      mode = 'deferred';
      setup(true);
      const { fixture, trigger, panel, link, element } = create({
        lazy: true,
        qualifiedId: 'qits-6105',
      });
      await flushMicrotasks();
      fixture.detectChanges();

      expect(requests).toEqual([]);
      expect(trigger()?.tagName).toBe('BUTTON');
      expect(trigger()?.textContent).toBe('qits-6105');
      expect(panel()).toBeNull();
      expect(element.querySelector('[data-qits-outcome]')).toBeNull();

      // First open triggers exactly one fetch and shows Loading… while pending.
      trigger()!.dispatchEvent(
        new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }),
      );
      fixture.detectChanges();
      expect(panel()?.textContent).toContain('Loading…');
      expect(link()?.getAttribute('href')).toBe('/work/detail/qits-6105');
      await flushMicrotasks();
      expect(requests).toEqual([{ project: 'qits', ids: ['qits-6105'] }]);

      // Resolving replaces Loading… with status, relative time, and title.
      resolver!([BRIEF]);
      await flushMicrotasks();
      fixture.detectChanges();
      expect(panel()?.textContent).not.toContain('Loading…');
      expect(panel()?.textContent).toContain('implementing');
      expect(panel()?.textContent).toContain(BRIEF.title);

      // Closing and reopening reuses the cached brief without a second request.
      trigger()!.dispatchEvent(
        new PointerEvent('pointerleave', { bubbles: true, pointerType: 'mouse' }),
      );
      fixture.detectChanges();
      expect(panel()).toBeNull();

      trigger()!.dispatchEvent(
        new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }),
      );
      fixture.detectChanges();
      await flushMicrotasks();
      expect(requests).toHaveLength(1);
      expect(panel()?.textContent).toContain(BRIEF.title);
    });

    it('degrades cleanly to the clickable link when WORK_BRIEFS returns empty or errors', async () => {
      mode = 'error';
      setup(false);
      const { fixture, trigger, panel, link } = create({ lazy: true, qualifiedId: 'qits-6105' });

      trigger()!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      fixture.detectChanges();
      await flushMicrotasks();
      fixture.detectChanges();

      expect(panel()).not.toBeNull();
      expect(panel()?.textContent).not.toContain('Loading…');
      expect(link()?.getAttribute('href')).toBe('/work/detail/qits-6105');
      expect(link()?.textContent).toBe('qits-6105');
    });

    it('supports [label], [fragment], and pre-supplied [brief] without fetching', async () => {
      mode = 'immediate';
      setup(false);
      const { fixture, trigger, panel, link } = create({
        lazy: true,
        qualifiedId: 'qits-6105',
        label: 'ticket/qits-6105/part2',
        fragment: 'comment-99',
        brief: BRIEF,
      });

      expect(trigger()?.textContent).toBe('ticket/qits-6105/part2');
      trigger()!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      fixture.detectChanges();
      await flushMicrotasks();

      expect(requests).toEqual([]);
      expect(panel()?.textContent).toContain(BRIEF.title);
      expect(link()?.textContent).toBe('qits-6105');
      expect(link()?.getAttribute('href')).toBe('/work/detail/qits-6105#comment-99');
    });

    it('pins on click with preventDefault + stopPropagation, stays open on pointerleave, and toggles closed on second click', () => {
      mode = 'immediate';
      setup(false);
      const { fixture, host, trigger, panel } = create({ lazy: true, brief: BRIEF });

      // Hover opens unpinned.
      trigger()!.dispatchEvent(
        new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }),
      );
      fixture.detectChanges();
      expect(panel()).not.toBeNull();

      // Click pins and does not bubble to outer handler.
      trigger()!.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }),
      );
      const firstClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      trigger()!.dispatchEvent(firstClick);
      fixture.detectChanges();
      expect(firstClick.defaultPrevented).toBe(true);
      expect(host.outerClicks()).toBe(0);

      // Mouse leave keeps pinned popover open.
      trigger()!.dispatchEvent(
        new PointerEvent('pointerleave', { bubbles: true, pointerType: 'mouse' }),
      );
      fixture.detectChanges();
      expect(panel()).not.toBeNull();

      // Second click closes it.
      trigger()!.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }),
      );
      const secondClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      trigger()!.dispatchEvent(secondClick);
      fixture.detectChanges();
      expect(secondClick.defaultPrevented).toBe(true);
      expect(host.outerClicks()).toBe(0);
      expect(panel()).toBeNull();
    });

    it('opens on keyboard focusin, stays open when moving focus to link, closes on focusout, Escape, outside click, and link click', () => {
      mode = 'immediate';
      setup(false);
      const { fixture, host, element, trigger, panel, link } = create({ lazy: true, brief: BRIEF });

      // Keyboard focus opens.
      trigger()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      fixture.detectChanges();
      expect(panel()).not.toBeNull();

      // Moving focus onto link inside panel keeps popover open.
      trigger()!.dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: link() }),
      );
      link()!.focus();
      fixture.detectChanges();
      expect(panel()).not.toBeNull();

      // Escape closes and returns focus to trigger without reopening.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(trigger());

      // Click reopens; outside pointerdown closes.
      trigger()!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      fixture.detectChanges();
      expect(panel()).not.toBeNull();

      element
        .querySelector('#outside')!
        .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
      fixture.detectChanges();
      expect(panel()).toBeNull();

      // Reopen and click link: closes and stops propagation without preventing link navigation.
      trigger()!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      fixture.detectChanges();
      const linkClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      link()!.dispatchEvent(linkClick);
      fixture.detectChanges();
      expect(host.outerClicks()).toBe(0);
      expect(panel()).toBeNull();
    });
  });
});
