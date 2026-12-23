import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Chip } from '$ui/components/chip/chip';

/** What an admin agent is, in one sentence. */
export const ADMIN_AGENT_HINT = 'An admin agent may do admin work, such as creating a project.';

/**
 * Marks an admin agent (its token holds the role `qits:admin-agent`, qits-5065), or a workspace
 * made for admin agents: the "admin agent" chip, with what that means as its title.
 */
@Component({
  selector: 'ui-admin-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip],
  host: { class: 'inline-flex shrink-0', '[title]': 'hint' },
  template: `<ui-chip label="admin agent" tone="waiting" />`,
})
export class AdminMark {
  protected readonly hint = ADMIN_AGENT_HINT;
}
