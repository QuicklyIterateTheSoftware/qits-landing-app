import { TestBed } from '@angular/core/testing';
import { AdminMark } from './admin-mark';

describe('AdminMark', () => {
  it('says it is an admin agent, and in its title what that means', () => {
    const fixture = TestBed.createComponent(AdminMark);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent?.trim()).toBe('admin agent');
    expect(element.title).toBe('An admin agent may do admin work, such as creating a project.');
  });
});
