import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';
import type { ValueMarks } from '$ui/dom/value-marks';

/** Agent identity for rendering a fact value through `<app-agent-name>` (qits-6103). */
export interface WorkFieldAgent {
  readonly agentId: string | null;
  readonly lazy?: boolean;
  readonly resolveByName?: boolean;
}

/** One fact about a work item: a label and its value. */
export interface WorkField {
  readonly label: string;
  readonly value: string;
  /** The value is a warning (a blocked item). */
  readonly alert?: boolean;
  /** The value is an id: shown in monospace. */
  readonly code?: boolean;
  /**
   * The value is prose (a ticket's impetus): a text of this project (its slug), the ids in
   * it drawn as references (`<qits-commit-message>`, qits-1898). Unset for a
   * value that is not prose (an id, a status, a name), which stays plain text.
   */
  readonly workProject?: string;
  /** When set, renders `value` through `<app-agent-name>` with interactive InfoCard popover. */
  readonly agent?: WorkFieldAgent;
  /**
   * The value's data marks (qits-2146), made where the row is built from the record (`valueMarks`):
   * the value is handed in as text, which `qits/data-through-fields` cannot trace, so they are set
   * on the value's `<dd>` as is. None for a value that is not data.
   */
  readonly marks?: ValueMarks;
}

/** A work item's facts as a two-column list: labels on the left, values on the right. */
@Component({
  selector: 'app-work-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgentName, QitsCommitMessage],
  host: { class: 'block' },
  template: `
    <dl class="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 text-sm">
      @for (field of fields(); track field.label) {
        <dt class="text-fg-soft">{{ field.label }}</dt>
        <dd
          class="m-0 min-w-0 text-fg"
          [class.font-mono]="field.code"
          [class.text-xs]="field.code"
          [class.leading-5]="field.code"
          [class.font-semibold]="field.alert"
          [class.text-danger]="field.alert"
          [attr.data-qits-source]="field.marks?.source"
          [attr.data-qits-item]="field.marks?.item"
          [attr.data-qits-field]="field.marks?.field"
          [attr.data-qits-derived]="field.marks?.derived"
        >
          @if (field.workProject) {
            <span
              ><qits-commit-message [message]="field.value" [project]="field.workProject"
            /></span>
          } @else if (field.agent; as agent) {
            <span
              ><app-agent-name
                [name]="field.value"
                [agentId]="agent.agentId"
                [lazy]="agent.lazy ?? false"
                [resolveByName]="agent.resolveByName ?? false"
            /></span>
          } @else {
            <span>{{ field.value }}</span>
          }
        </dd>
      }
    </dl>
  `,
})
export class WorkFields {
  readonly fields = input.required<readonly WorkField[]>();
}
