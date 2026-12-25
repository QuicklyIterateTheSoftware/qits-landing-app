import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { testRows, type TestRow } from '$core/release-requests/test-report';
import { TestList } from './test-list';

const ROWS = testRows(
  Array.from({ length: 120 }, (_, position) => ({
    position,
    suite: `suite ${position % 3}`,
    name: `test ${position}`,
    status: position < 2 ? 'failed' : position < 5 ? 'skipped' : 'passed',
    durationMs: 10,
    message: position < 2 ? '\u001b[31mbroken\u001b[0m' : '',
  })),
);

@Component({
  imports: [TestList],
  template: `<ui-test-list
      [rows]="rows()"
      [open]="open()"
      [detail]="detail"
      (toggle)="pressed.set($event)"
    /><ng-template #detail>what it wrote</ng-template>`,
})
class Host {
  readonly rows = signal(ROWS);
  readonly open = signal('');
  readonly pressed = signal<TestRow | undefined>(undefined);
}

describe('TestList', () => {
  function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const set = (control: HTMLInputElement | HTMLSelectElement, value: string, event: string) => {
      control.value = value;
      control.dispatchEvent(new Event(event));
      fixture.detectChanges();
    };
    return {
      fixture,
      element,
      names: () =>
        [...element.querySelectorAll('[data-test]')].map((row) => row.getAttribute('data-test')),
      search: (text: string) => set(element.querySelector('input')!, text, 'input'),
      filter: (status: string) => set(element.querySelector('select')!, status, 'change'),
      words: (selector: string) =>
        element.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim(),
    };
  }

  it('lists every test with its place in the list, its message without escapes', () => {
    const { element, names, words } = render();
    expect(names()).toHaveLength(120);
    const last = element.querySelector('[data-test="test 119"]')!;
    expect([last.getAttribute('aria-posinset'), last.getAttribute('aria-setsize')]).toEqual([
      '120',
      '120',
    ]);
    expect(words('[data-test="test 0"]')).toBe('failed test 0 10 ms broken suite 0');
  });

  it('searches and filters, and says how many are shown', () => {
    const { names, search, filter, words } = render();
    search('TEST 11');
    expect(words('[data-shown]')).toBe('11 of 120');
    filter('skipped');
    expect(names()).toEqual([]);
    expect(words('[data-no-tests]')).toBe('No test matches.');
    search('');
    expect(names()).toEqual(['test 2', 'test 3', 'test 4']);
  });

  it('says that no test failed', () => {
    const { fixture, filter, words } = render();
    fixture.componentInstance.rows.set(ROWS.slice(5));
    filter('failed');
    expect(words('[data-no-tests]')).toBe('No test failed.');
  });

  it('asks to open the pressed test and shows the open one’s detail', () => {
    const { fixture, element, words } = render();
    element.querySelector<HTMLButtonElement>('[data-test="test 7"] button')!.click();
    expect(fixture.componentInstance.pressed()?.name).toBe('test 7');
    fixture.componentInstance.open.set(ROWS[7].key);
    fixture.detectChanges();
    expect(words('[data-test="test 7"] [data-open-test]')).toBe('what it wrote');
    expect(element.querySelectorAll('[aria-expanded=true]')).toHaveLength(1);
  });

  it('adds up the suites once they are opened', () => {
    const { fixture, element } = render();
    expect(element.querySelector('details li')).toBeNull();
    const details = element.querySelector('details')!;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    expect(
      [...details.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual([
      'suite 0 40 tests · 1 failed · 1 skipped · 400 ms',
      'suite 1 40 tests · 1 failed · 1 skipped · 400 ms',
      'suite 2 40 tests · 1 skipped · 400 ms',
    ]);
  });
});
