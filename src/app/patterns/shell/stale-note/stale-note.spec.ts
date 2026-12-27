import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QitsApiError, QitsStaleReads, type QitsStaleRead } from '@qits/angular';
import { StaleNote } from './stale-note';

const operation = { provider: 'test', operationId: 'test', method: 'GET' as const };
const read = (at: string, error: unknown, reloading = false): QitsStaleRead => ({
  operation,
  error,
  readAt: new Date(at),
  reloading,
  reload: () => undefined,
});
const refused = (status: number, message?: string) =>
  new QitsApiError(status, message ? { message } : undefined, operation);

describe('StaleNote', () => {
  const all = signal<readonly QitsStaleRead[]>([]);
  const reload = vi.fn();

  function render() {
    TestBed.configureTestingModule({
      providers: [{ provide: QitsStaleReads, useValue: { all, reload } }],
    });
    const fixture = TestBed.createComponent(StaleNote);
    const element = fixture.nativeElement as HTMLElement;
    const show = (reads: readonly QitsStaleRead[]) => {
      all.set(reads);
      fixture.detectChanges();
    };
    const text = () => element.querySelector('ui-toast span')?.textContent?.trim();
    const press = (name: string) => {
      [...element.querySelectorAll('button')]
        .find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name)!
        .click();
      fixture.detectChanges();
    };
    return { element, show, text, press };
  }

  afterEach(() => vi.useRealTimers());

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T12:00:00Z') });
    all.set([]);
    reload.mockReset();
  });

  it('says nothing while everything is current', () => {
    const { show, text } = render();
    show([]);
    expect(text()).toBeUndefined();
  });

  it('is one note for several reads: the oldest time, and the first reason', () => {
    const { element, show, text } = render();
    show([
      read('2026-01-01T10:05:00Z', refused(503, 'down')),
      read('2026-01-01T10:00:09Z', new TypeError('Failed to fetch')),
    ]);
    expect(element.querySelectorAll('ui-toast')).toHaveLength(1);
    expect(text()).toBe(
      'Could not refresh. Some of what you see is as of 10:00:09 UTC (503 down).',
    );
  });

  it('names the day of an answer that is not from today', () => {
    const { show, text } = render();
    show([read('2025-12-31T23:59:58Z', refused(500))]);
    expect(text()).toContain('as of 2025-12-31 23:59:58 UTC (500)');
  });

  it('says that a service is unreachable', () => {
    const { show, text } = render();
    show([read('2026-01-01T10:00:00Z', new TypeError('Failed to fetch'))]);
    expect(text()).toContain('(the service is unreachable)');
  });

  it('reads all of them again on Retry, and goes once they are good', () => {
    const { show, text, press, element } = render();
    show([read('2026-01-01T10:00:00Z', refused(500))]);
    press('Retry');
    expect(reload).toHaveBeenCalledOnce();
    show([read('2026-01-01T10:00:00Z', refused(500), true)]);
    expect(element.textContent).toContain('Retrying…');
    show([]);
    expect(text()).toBeUndefined();
  });

  it('stays closed until another read fails', () => {
    const { show, text, press } = render();
    const one = read('2026-01-01T10:00:00Z', refused(500));
    show([one]);
    press('Close');
    expect(text()).toBeUndefined();
    show([read('2026-01-01T10:00:00Z', refused(500), true)]); // the same one, tried again
    expect(text()).toBeUndefined();
    const other = read('2026-01-01T10:00:01Z', refused(500));
    show([other]); // the closed one is good, and another failed at once
    expect(text()).toBeDefined();
    press('Close');
    show([other, one]);
    expect(text()).toBeDefined();
    press('Close');
    show([]);
    show([one]);
    expect(text()).toBeDefined();
  });
});
