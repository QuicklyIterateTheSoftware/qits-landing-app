import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IDEAS_VIEW_KEY, IdeasViewStore } from './ideas-view';

/**
 * The Ideas page's view setting (qits-2820) on jsdom's `localStorage`: the default, the stored
 * value applied only after the first render, an unknown value, and a storage that throws.
 */
describe('IdeasViewStore', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  /** The store in a browser (or on the server), before and after the first render. */
  function store(platform: 'browser' | 'server' = 'browser') {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
    const views = TestBed.inject(IdeasViewStore);
    const before = views.view();
    TestBed.tick();
    return { views, before };
  }

  it('uses the list view when nothing is stored', () => {
    const { views, before } = store();
    expect(before).toBe('list');
    expect(views.view()).toBe('list');
  });

  it('applies the stored view only after the first render, so hydration meets the default', () => {
    localStorage.setItem(IDEAS_VIEW_KEY, 'tree');
    const { views, before } = store();
    expect(before).toBe('list');
    expect(views.view()).toBe('tree');
  });

  it('keeps the default on the server, whatever is stored', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    const { views } = store('server');
    expect(views.view()).toBe('list');
    expect(getItem).not.toHaveBeenCalled();
  });

  it('reads an unknown stored value as the default', () => {
    localStorage.setItem(IDEAS_VIEW_KEY, 'board');
    expect(store().views.view()).toBe('list');
  });

  it('applies a choice at once and stores it', () => {
    const { views } = store();
    views.set('tree');
    expect(views.view()).toBe('tree');
    expect(localStorage.getItem(IDEAS_VIEW_KEY)).toBe('tree');
    views.set('list');
    expect(localStorage.getItem(IDEAS_VIEW_KEY)).toBe('list');
  });

  it('keeps a choice made before the first render over the stored one', () => {
    localStorage.setItem(IDEAS_VIEW_KEY, 'list');
    TestBed.configureTestingModule({});
    const views = TestBed.inject(IdeasViewStore);
    views.set('tree');
    TestBed.tick();
    expect(views.view()).toBe('tree');
  });

  it('uses the default and still switches for the visit when the storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const { views } = store();
    expect(views.view()).toBe('list');
    views.set('tree');
    expect(views.view()).toBe('tree');
  });
});
