import { TestBed } from '@angular/core/testing';
import { AdhocMark } from './adhoc-mark';

describe('AdhocMark', () => {
  it('says who leads it, and the machine once one is known', () => {
    const fixture = TestBed.createComponent(AdhocMark);
    const text = () => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ').trim();
    };
    fixture.componentRef.setInput('who', 'you');
    expect(text()).toMatch(/^ad-hoc ?led by you$/);
    fixture.componentRef.setInput('machine', 'contract-laptop');
    expect(text()).toMatch(/^ad-hoc ?led by you on contract-laptop$/);
  });
});
