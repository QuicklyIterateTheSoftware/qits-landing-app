import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CLOCK_MS, ticking } from './clock';

@Component({ template: '' })
class Host {
  readonly active = signal(true);
  readonly now = ticking(() => this.active());
}

describe('ticking', () => {
  afterEach(() => vi.useRealTimers());

  function render(platform = 'browser') {
    vi.useFakeTimers({ now: Date.parse('2026-01-01T12:00:00Z') });
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
    const fixture = TestBed.createComponent(Host);
    TestBed.tick();
    return fixture;
  }

  it('moves on once a second while active, and stops when not', () => {
    const fixture = render();
    const host = fixture.componentInstance;
    const start = host.now();
    vi.advanceTimersByTime(CLOCK_MS);
    expect(host.now()).toBe(start + CLOCK_MS);
    host.active.set(false);
    TestBed.tick();
    vi.advanceTimersByTime(CLOCK_MS * 5);
    expect(host.now()).toBe(start + CLOCK_MS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops when the page goes', () => {
    const fixture = render();
    fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never moves on the server', () => {
    const fixture = render('server');
    const start = fixture.componentInstance.now();
    vi.advanceTimersByTime(CLOCK_MS * 3);
    expect(fixture.componentInstance.now()).toBe(start);
    expect(vi.getTimerCount()).toBe(0);
  });
});
