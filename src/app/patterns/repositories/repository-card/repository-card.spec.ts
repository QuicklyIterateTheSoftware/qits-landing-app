import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepositoryFacts } from '$core/repositories/component-facts';
import type { RepositoryEntry } from '$core/repositories/repository-records.consumes';
import { RepositoryCard } from './repository-card';

const ENTRY = {
  repository: {
    id: 'repo-1',
    name: 'qits-projects-goservice',
    archetype: 'SERVICE',
  },
} as RepositoryEntry;

function factsWith(release: RepositoryFacts['release']): RepositoryFacts {
  return {
    lines: undefined,
    artifacts: undefined,
    services: [],
    release,
    adoption: undefined,
  };
}

describe('RepositoryCard release timing (qits-4160)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T15:00:00Z'));
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, provideRouter([])],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function render(release: RepositoryFacts['release']) {
    const fixture = TestBed.createComponent(RepositoryCard);
    fixture.componentRef.setInput('entry', ENTRY);
    fixture.componentRef.setInput('slug', 'qits');
    fixture.componentRef.setInput('facts', factsWith(release));
    fixture.detectChanges();
    return fixture;
  }

  it('renders live client-calculated elapsed duration ticking each second alongside historical p95', () => {
    const activeStart = Date.parse('2026-12-18T14:59:30Z'); // 30s ago
    const fixture = render({
      label: '2026.1218.131615',
      tone: 'ok',
      seconds: 90,
      activeStartedAtMs: activeStart,
      p95Seconds: 240,
      paused: false,
    });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.release-time')?.textContent?.trim()).toBe('2m 0s');
    expect(el.querySelector('.release-p95')?.textContent?.trim()).toBe('· p95 4m 0s');

    vi.advanceTimersByTime(5_000);
    fixture.detectChanges();
    expect(el.querySelector('.release-time')?.textContent?.trim()).toBe('2m 5s');
    expect(el.querySelector('.release-p95')?.textContent?.trim()).toBe('· p95 4m 0s');
  });

  it('keeps elapsed duration frozen when paused in queue or awaiting approval', () => {
    const fixture = render({
      label: 'rr-54',
      tone: 'waiting',
      seconds: 75,
      activeStartedAtMs: undefined,
      p95Seconds: 300,
      paused: true,
    });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.release-time')?.textContent?.trim()).toBe('1m 15s');
    expect(el.querySelector('.release-p95')?.textContent?.trim()).toBe('· p95 5m 0s');

    vi.advanceTimersByTime(10_000);
    fixture.detectChanges();
    expect(el.querySelector('.release-time')?.textContent?.trim()).toBe('1m 15s');
  });

  it('renders finalized duration without p95 when repository has no historical p95', () => {
    const fixture = render({
      label: '2026.1218.100000',
      tone: 'ok',
      seconds: 180,
      activeStartedAtMs: undefined,
      p95Seconds: undefined,
      paused: false,
    });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.release-time')?.textContent?.trim()).toBe('3m 0s');
    expect(el.querySelector('.release-p95')).toBeNull();
  });

  it('renders p95 alone when elapsed time is unavailable', () => {
    const fixture = render({
      label: 'rr-2',
      tone: 'waiting',
      seconds: undefined,
      activeStartedAtMs: undefined,
      p95Seconds: 1800,
      paused: false,
    });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.release-time')).toBeNull();
    expect(el.querySelector('.release-p95')?.textContent?.trim()).toBe('p95 30m 0s');
  });
});

describe('RepositoryCard lines of code (qits-4766)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, provideRouter([])],
    });
  });

  function render(lines: RepositoryFacts['lines']) {
    const fixture = TestBed.createComponent(RepositoryCard);
    fixture.componentRef.setInput('entry', ENTRY);
    fixture.componentRef.setInput('slug', 'qits');
    fixture.componentRef.setInput('facts', { ...factsWith('none'), lines });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return {
      badge: el.querySelector('.loc')!,
      table: el.querySelector('app-language-lines')!.textContent!,
    };
  }

  const GO = [{ language: 'Go', main: 9_000, test: 4_000 }];

  it('says that an unreadable repository cannot be read, not 0k or no lines', () => {
    const { badge, table } = render({
      main: 0,
      test: 0,
      uncounted: false,
      unreadable: 1,
      languages: [],
    });
    expect(badge.textContent?.trim()).toBe('loc: unreadable');
    expect(badge.getAttribute('title')).toBe('The git host cannot read this repository.');
    expect(table).toContain('The git host cannot read this repository.');
    expect(table).not.toContain('No lines yet');
  });

  it('shows the last count of an unreadable repository as an old one', () => {
    const { badge, table } = render({
      main: 9_000,
      test: 4_000,
      uncounted: false,
      unreadable: 1,
      languages: GO,
    });
    expect(badge.textContent?.trim()).toBe('loc: unreadable');
    expect(table).toContain('9,000');
    expect(table).toContain('these are its lines as last counted');
  });

  it('shows the lines of a readable repository', () => {
    const { badge, table } = render({
      main: 9_000,
      test: 4_000,
      uncounted: false,
      unreadable: 0,
      languages: GO,
    });
    expect(badge.textContent?.trim()).toBe('loc: 9k, test: 4k');
    expect(table).not.toContain('cannot read');
  });
});
