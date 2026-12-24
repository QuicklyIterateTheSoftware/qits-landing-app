import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { filter, Subject } from 'rxjs';
import { DomainEvents, type DomainEvent } from './domain-events';
import { HELD_WHILE_HIDDEN, VisibleDomainEvents } from './visible-domain-events';

/**
 * `VisibleDomainEvents` (qits-5108): the events a `qitsResource`'s `refreshOn` reads, held while
 * the tab is hidden and handed on, in order, when it is shown again.
 */
describe('VisibleDomainEvents', () => {
  let visibility: DocumentVisibilityState;
  let events: Subject<DomainEvent>;
  let visible: VisibleDomainEvents;

  beforeEach(() => {
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
      ],
    });
    visible = TestBed.inject(VisibleDomainEvents);
  });
  afterEach(() => vi.restoreAllMocks());

  const setVisibility = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const event = (id: string, name = 'EntityTransitioned'): DomainEvent =>
    ({ id, name }) as DomainEvent;

  it('passes the events of its names at once while the tab is shown', () => {
    const seen: string[] = [];
    visible.on(['EntityTransitioned']).subscribe((e) => seen.push(e.id ?? ''));
    events.next(event('1'));
    events.next(event('2', 'SCMRelease'));
    expect(seen).toEqual(['1']);
  });

  it('holds them while the tab is hidden, and hands them on in order once shown', () => {
    const seen: string[] = [];
    visible.on(['EntityTransitioned']).subscribe((e) => seen.push(e.id ?? ''));
    setVisibility('hidden');
    events.next(event('1'));
    events.next(event('2'));
    expect(seen).toEqual([]);
    setVisibility('visible');
    expect(seen).toEqual(['1', '2']);
  });

  it('keeps the newest HELD_WHILE_HIDDEN of them', () => {
    const seen: string[] = [];
    visible.on(['EntityTransitioned']).subscribe((e) => seen.push(e.id ?? ''));
    setVisibility('hidden');
    for (let i = 0; i < HELD_WHILE_HIDDEN + 2; i++) events.next(event(String(i)));
    setVisibility('visible');
    expect(seen).toHaveLength(HELD_WHILE_HIDDEN);
    expect(seen[0]).toBe('2');
    expect(seen.at(-1)).toBe(String(HELD_WHILE_HIDDEN + 1));
  });
});
