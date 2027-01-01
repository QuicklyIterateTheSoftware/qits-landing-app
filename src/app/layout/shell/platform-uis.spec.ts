import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { platformUis, uiAt } from './platform-uis';

describe('the UIs of the heading’s menu', () => {
  it('offers Qits, which leads home, Nodes and Public', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const uis = TestBed.runInInjectionContext(() => platformUis());
    expect(uis.map((ui) => [ui.label, ui.kind === 'route' ? ui.exit.url() : ui.href])).toEqual([
      ['Qits', '/'],
      ['Nodes', '/nodes'],
      ['Public', '/public'],
    ]);
  });

  it.each([
    ['/', 'qits'],
    ['/projects/nodes', 'qits'],
    ['/system/signing-keys', 'qits'],
    ['/nodesque', 'qits'],
    ['/nodes', 'nodes'],
    ['/nodes?x=1', 'nodes'],
    ['/nodes/laptop', 'nodes'],
    ['/projects/public', 'qits'],
    ['/publicity', 'qits'],
    ['/public', 'public'],
    ['/public#x', 'public'],
  ])('names the UI of %s: %s', (url, ui) => expect(uiAt(url)).toBe(ui));
});
