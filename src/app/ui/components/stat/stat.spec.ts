import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Stat } from './stat';

@Component({
  imports: [Stat],
  template: `<ui-stat label="Components">52</ui-stat>`,
})
class Host {}

describe('Stat', () => {
  it('pairs the label and the value', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('dt')?.textContent?.trim()).toBe('Components');
    expect(element.querySelector('dd')?.textContent?.trim()).toBe('52');
  });

  it('fills its host height inside the dl while keeping intrinsic host sizing', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const stat = element.querySelector('ui-stat');
    const dl = element.querySelector('dl');
    expect(stat?.classList.contains('block')).toBe(true);
    expect(stat?.classList.contains('min-w-0')).toBe(true);
    expect(stat?.classList.contains('h-full')).toBe(false);
    expect(dl?.classList.contains('h-full')).toBe(true);
  });
});
