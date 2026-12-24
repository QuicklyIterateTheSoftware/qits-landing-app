import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Says that a workspace runs without the agent configuration (qits-5154), why (the projected
 * content, which the user marks as its field) and what to do about it. The workspace itself runs, so
 * this is a warning and no failure. The workspace's status strip and the agent's page show it.
 */
@Component({
  selector: 'ui-agent-configuration-warning',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class:
      'flex w-full flex-col gap-1 rounded-md border border-warning-line bg-warning-soft px-3 py-2.5 text-sm text-warning-strong',
    role: 'status',
  },
  template: `
    <p class="m-0">
      The agents in this workspace run without their configured prompts and MCP servers. To fix
      this, stop the workspace and start it again.
    </p>
    <p class="m-0 break-words">Reason: <ng-content /></p>
  `,
})
export class AgentConfigurationWarning {}
