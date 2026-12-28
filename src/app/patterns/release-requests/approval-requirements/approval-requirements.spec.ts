import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ApprovalLine } from '$core/release-requests/approval-requirements';
import { ApprovalRequirements } from './approval-requirements';

const THREAD = '00000000-0000-4000-8000-000000000031';

const line = (more: Partial<ApprovalLine>): ApprovalLine => ({
  id: 'manual-review',
  reason: 'Review',
  admits: 'a person or an admin agent',
  excludesAuthors: false,
  detail: [],
  satisfied: false,
  satisfiedBy: null,
  ...more,
});

const THREADS = line({
  id: 'threads-resolved',
  reason: '2 unresolved review threads',
  admits: 'a person, an admin agent or the delivery desk',
  detail: [`thread ${THREAD} at src/app.go:3-4: Why?`, 'something else'],
});

describe('ApprovalRequirements', () => {
  function render(...lines: ApprovalLine[]) {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ApprovalRequirements);
    fixture.componentRef.setInput('lines', lines);
    fixture.componentRef.setInput('project', 'contract');
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const text = (id: string) =>
      element.querySelector(`[data-requirement="${id}"]`)?.textContent?.replace(/\s+/g, ' ').trim();
    return { element, text };
  }

  it('words the review threads as something to resolve, not to approve (qits-3668)', () => {
    const { text } = render(line({}), THREADS);
    const threads = text('threads-resolved');
    expect(threads).toContain('2 unresolved review threads');
    expect(threads).toContain(
      'May be resolved by a person, an admin agent or the delivery desk, or by whoever started the thread',
    );
    expect(threads).toContain('Open: resolve these threads.');
    expect(threads).not.toContain('approved');
    expect(text('manual-review')).toContain('May be approved by a person or an admin agent');
    expect(text('manual-review')).toContain('Open: nobody has approved it yet.');
  });

  it('links each thread and the Comments tab', () => {
    const { element } = render(THREADS);
    const links = [...element.querySelectorAll('a')].map((a) => [
      a.textContent?.trim(),
      a.getAttribute('href'),
    ]);
    expect(links).toEqual([
      ['src/app.go:3-4: Why?', `/?tab=comments#thread-${THREAD}`],
      ['something else', '/?tab=comments'],
      ['Comments', '/?tab=comments'],
    ]);
  });

  it('only says satisfied once every thread is resolved', () => {
    const { element, text } = render({
      ...THREADS,
      reason: 'every review thread is resolved',
      detail: [],
      satisfied: true,
    });
    expect(text('threads-resolved')).toBe('every review thread is resolvedsatisfied');
    expect(element.querySelector('a')).toBeNull();
  });

  it('links the changed screenshots instead of listing their paths (qits-5227)', () => {
    const { element, text } = render(
      line({ id: 'automation:screenshot-baselines', detail: ['.baselines/a.png.ref'] }),
    );
    expect(text('automation:screenshot-baselines')).not.toContain('.baselines');
    const link = element.querySelector('a')!;
    expect(link.textContent?.trim()).toBe('Look at the changed screenshots');
    expect(link.getAttribute('href')).toBe('/?tab=changes&files=screenshots');
  });
});
