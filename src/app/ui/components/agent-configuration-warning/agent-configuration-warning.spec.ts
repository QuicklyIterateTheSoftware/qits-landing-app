import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AgentConfigurationWarning } from './agent-configuration-warning';

@Component({
  imports: [AgentConfigurationWarning],
  template: `<ui-agent-configuration-warning>no answer</ui-agent-configuration-warning>`,
})
class Host {}

describe('AgentConfigurationWarning', () => {
  it('says what is missing, what to do and the reason, as a status', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const warning = (fixture.nativeElement as HTMLElement).querySelector('[role=status]');
    const text = warning?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('run without their configured prompts and MCP servers');
    expect(text).toContain('stop the workspace and start it again');
    expect(text).toContain('Reason: no answer');
  });
});
