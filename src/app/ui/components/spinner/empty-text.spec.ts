import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmptyText } from './empty-text';
import { Spinner, type LoadState } from './spinner';

/** A list in a component of its own, as `app-work-list` is: the spinner is its parent's. */
@Component({
  selector: 'ui-test-inner',
  imports: [EmptyText],
  template: `<p uiEmptyText data-inner>Nothing here</p>`,
})
class Inner {}

@Component({
  imports: [EmptyText, Inner, Spinner],
  template: `
    <ui-spinner [state]="state()">
      @for (row of rows(); track row) {
        <p data-row>{{ row }}</p>
      } @empty {
        <p uiEmptyText data-own>No rows</p>
      }
      <ui-test-inner />
      <p [uiEmptyText]="other()" data-other>No others</p>
    </ui-spinner>
    <p uiEmptyText data-alone>No spinner</p>
  `,
})
class Host {
  readonly state = signal<LoadState>('loading');
  readonly other = signal<LoadState>('loading');
  readonly rows = signal<readonly string[]>([]);
}

describe('EmptyText', () => {
  const setup = () => {
    const fixture = TestBed.createComponent(Host);
    const element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    return {
      host: fixture.componentInstance,
      change: () => fixture.detectChanges(),
      /** The empty texts shown; the others hold their place, invisible. */
      shown: () =>
        [...element.querySelectorAll('p:not(.invisible):not([data-row])')].map((p) =>
          p.textContent.trim(),
        ),
      rows: () => element.querySelectorAll('[data-row]').length,
    };
  };

  it('shows only once the surrounding spinner has loaded, in a component inside it too', () => {
    const { host, change, shown } = setup();
    expect(shown()).toEqual(['No spinner']);

    host.state.set('error');
    change();
    expect(shown()).toEqual(['No spinner']);

    host.state.set('loaded');
    change();
    expect(shown()).toEqual(['No rows', 'Nothing here', 'No spinner']);
  });

  it('follows its own state when it is given one', () => {
    const { host, change, shown } = setup();
    host.state.set('loaded');
    host.other.set('error');
    change();
    expect(shown()).not.toContain('No others');

    host.state.set('loading');
    host.other.set('loaded');
    change();
    expect(shown()).toEqual(['No others', 'No spinner']);
  });

  it('leaves the rows alone while a list with entries is read again', () => {
    const { host, change, rows, shown } = setup();
    host.rows.set(['one', 'two']);
    host.state.set('loaded');
    change();
    host.state.set('loading');
    change();
    expect(rows()).toBe(2);
    expect(shown()).toEqual(['No spinner']);
  });
});
