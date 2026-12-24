import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { AgentConfigurationWarning } from './agent-configuration-warning';

/** Screenshots of the warning: with a short reason, and with a long one that wraps. */
@Component({
  imports: [AgentConfigurationWarning],
  host: { class: 'flex w-[32rem] flex-col gap-3 p-4 text-sm' },
  template: `
    <ui-agent-configuration-warning>qits-projects did not answer.</ui-agent-configuration-warning>
    <ui-agent-configuration-warning
      >qits-projects answered 503 to GET
      /projects/api/agent-configuration/surfaces/ticket/effective.</ui-agent-configuration-warning
    >
  `,
})
class Variants {}

describe('AgentConfigurationWarning (screenshots)', () => {
  it('draws the warning, with a short and a long reason', async () => {
    const fixture = TestBed.createComponent(Variants);
    fixture.detectChanges();
    await expect
      .element(page.elementLocator(fixture.nativeElement))
      .toMatchScreenshot('variants', { kind: 'DATA' });
  });
});
