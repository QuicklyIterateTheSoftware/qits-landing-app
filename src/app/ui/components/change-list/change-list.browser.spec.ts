import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { ChangeList, type ChangeEntry } from './change-list';

/**
 * Screenshots of the change list, on synthetic entries (`src/app/ui/`, no backend): a root file,
 * an expanded submodule pin with its files nested one level under it — relative labels, a rename
 * shown as `old → new` — and another pin followed by one more root file.
 */
const ENTRIES: readonly ChangeEntry[] = [
  { path: 'README.md', changeType: 'MODIFIED' },
  {
    path: 'components/qits-artifacts/qits-artifacts-service',
    changeType: 'MODIFIED',
  },
  {
    path: 'components/qits-artifacts/qits-artifacts-service/src/main/resources/application.yml',
    label: 'src/main/resources/application.yml',
    changeType: 'ADDED',
    depth: 1,
  },
  {
    path: 'components/qits-artifacts/qits-artifacts-service/src/main/java/Service.java',
    label: 'src/main/java/Service.java',
    changeType: 'MODIFIED',
    depth: 1,
  },
  {
    path: 'components/qits-artifacts/qits-artifacts-service/src/main/java/ServiceImpl.java',
    oldPath: 'components/qits-artifacts/qits-artifacts-service/src/main/java/Service2Impl.java',
    label: 'src/main/java/ServiceImpl.java',
    oldLabel: 'src/main/java/Service2Impl.java',
    changeType: 'RENAMED',
    depth: 1,
  },
  { path: 'components/qits-ci/qits-ci-service', changeType: 'MODIFIED' },
  { path: 'docs/architecture.md', changeType: 'ADDED' },
];

@Component({
  imports: [ChangeList],
  host: { class: 'block w-[22rem] p-4' },
  template: `
    <ui-change-list [entries]="entries" [selected]="selected" (select)="selected = $event" />
  `,
})
class List {
  readonly entries = ENTRIES;
  selected = 'components/qits-artifacts/qits-artifacts-service/src/main/java/Service.java';
}

describe('ChangeList (screenshots)', () => {
  it('nests an expanded pin’s files one level under it, with one selected', async () => {
    const fixture = TestBed.createComponent(List);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await expect.element(view).toMatchTextContent('src/main/java/ServiceImpl.java');
    await expect.element(view).toMatchScreenshot('pin-expanded', { kind: 'DATA' });
  });

  it('draws the rows of a long list near the visible part, and those with the chosen file', async () => {
    const fixture = TestBed.createComponent(ChangeList);
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'display: block; height: 300px; overflow: auto';
    const entries = Array.from({ length: 5000 }, (_, n) => ({
      path: `src/${n}.ts`,
      changeType: 'ADDED',
      group: `group ${Math.floor(n / 100)}`,
    }));
    fixture.componentRef.setInput('entries', entries);
    fixture.componentRef.setInput('selected', 'src/3010.ts');
    const list = page.elementLocator(element);
    const rows = () => list.getByRole('button').elements().length;
    await expect.element(list.getByRole('button', { name: 'src/3010.ts' })).toBeInTheDocument();
    expect(rows()).toBeLessThanOrEqual(200);
    // A group is named once, also where its rows are drawn in two parts.
    expect(list.getByText('group 0', { exact: true }).elements()).toHaveLength(1);
    await expect.poll(rows).toBeGreaterThan(50);
    element.scrollTop = element.scrollHeight;
    await expect.element(list.getByRole('button', { name: 'src/4999.ts' })).toBeInTheDocument();
    expect(rows()).toBeLessThanOrEqual(400);
  });
});
