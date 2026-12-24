import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { heldWhileHidden, PageVisibility } from './page-visibility';

describe('PageVisibility and heldWhileHidden (qits-5108)', () => {
  let visibility: DocumentVisibilityState;
  beforeEach(() => {
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });
  afterEach(() => vi.restoreAllMocks());

  const setVisibility = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  function page(platform = 'browser'): PageVisibility {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
    return TestBed.inject(PageVisibility);
  }

  it('counts the tab hidden only while visibilityState is hidden', () => {
    const visible = page();
    expect(visible.hidden()).toBe(false);
    visibility = 'hidden';
    expect(visible.hidden()).toBe(true);
    // jsdom's own state, and any state but hidden, is shown.
    visibility = 'prerender' as DocumentVisibilityState;
    expect(visible.hidden()).toBe(false);
  });

  it('says when the tab is shown again, not when it is hidden', () => {
    const shown: unknown[] = [];
    const subscription = page().shown.subscribe((value) => shown.push(value));
    setVisibility('hidden');
    expect(shown).toHaveLength(0);
    setVisibility('visible');
    expect(shown).toHaveLength(1);
    subscription.unsubscribe();
  });

  it('is never hidden on the server', () => {
    const server = page('server');
    visibility = 'hidden';
    expect(server.hidden()).toBe(false);
    const shown: unknown[] = [];
    server.shown.subscribe((value) => shown.push(value));
    setVisibility('visible');
    expect(shown).toHaveLength(0);
  });

  it('passes what arrives while shown, holds what arrives while hidden, hands it on once', () => {
    const source = new Subject<readonly number[]>();
    const seen: (readonly number[])[] = [];
    source.pipe(heldWhileHidden<number>(page())).subscribe((values) => seen.push(values));
    source.next([1]);
    expect(seen).toEqual([[1]]);
    setVisibility('hidden');
    source.next([2, 3]);
    source.next([4]);
    expect(seen).toEqual([[1]]);
    setVisibility('visible');
    expect(seen).toEqual([[1], [2, 3, 4]]);
    // Nothing held: shown again, nothing is handed on.
    setVisibility('hidden');
    setVisibility('visible');
    expect(seen).toHaveLength(2);
  });

  it('keeps the newest it is told to keep', () => {
    const source = new Subject<readonly number[]>();
    const seen: (readonly number[])[] = [];
    source.pipe(heldWhileHidden<number>(page(), 2)).subscribe((values) => seen.push(values));
    setVisibility('hidden');
    source.next([1, 2]);
    source.next([3]);
    setVisibility('visible');
    expect(seen).toEqual([[2, 3]]);
  });

  it('hands on nothing once unsubscribed', () => {
    const source = new Subject<readonly number[]>();
    const seen: (readonly number[])[] = [];
    const subscription = source
      .pipe(heldWhileHidden<number>(page()))
      .subscribe((values) => seen.push(values));
    setVisibility('hidden');
    source.next([1]);
    subscription.unsubscribe();
    setVisibility('visible');
    expect(seen).toEqual([]);
    expect(source.observed).toBe(false);
  });
});
