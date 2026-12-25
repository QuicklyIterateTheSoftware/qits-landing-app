import { TestBed } from '@angular/core/testing';
import { OutputText } from './output-text';

describe('OutputText', () => {
  it('shows text, never markup, with its colours and without control characters', () => {
    const fixture = TestBed.createComponent(OutputText);
    fixture.componentRef.setInput('label', 'Output');
    fixture.componentRef.setInput(
      'text',
      '<b>bold</b>\r\n\u001b[31mred\u001b[0m\u0000\u0007\tone\u001b[2J\u009b1m',
    );
    fixture.detectChanges();
    const pre = (fixture.nativeElement as HTMLElement).querySelector('pre')!;
    expect(pre.textContent).toBe('<b>bold</b>\nred\tone1m');
    expect(pre.querySelector('b')).toBeNull();
    expect(pre.querySelector('.text-danger')?.textContent).toBe('red');
    expect(pre.getAttribute('aria-label')).toBe('Output');
  });
});
