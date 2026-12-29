import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  type QitsResourceRef,
} from '@qits/angular';
import {
  KEPT,
  operationLabel,
  outcomeLabel,
  outcomeTone,
  reasonLabel,
  taskNodeLabel,
} from '$core/nodes/node-services';
import type { ServiceResultEntry } from '$core/nodes/nodes.consumes';
import { utcMinute } from '$core/projects/release-requests';
import { Chip } from '$ui/components/chip/chip';
import { OutputText } from '$ui/components/output-text/output-text';

/** The derived marks of its values. */
const marks = {
  operation: { derived: ['operation'] },
  outcome: { derived: ['outcome'] },
  kept: { derived: ['kept'] },
  reason: { derived: ['reason'] },
  when: { derived: ['at', 'requestedAt'] },
  node: { derived: ['node.target', 'node.hostname'] },
  exitCode: { derived: ['exitCode'] },
  log: { derived: ['log'] },
} as const;

/**
 * What became of one change of a service (qits-5769): what was done, how it went, why not, and up to
 * three tasks that failed with the end of their output, folded. The texts of Docker and of the
 * program are only ever interpolated.
 */
@Component({
  selector: 'app-service-result',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, OutputText, QitsEntity, QitsExit, QitsField],
  host: { class: 'block text-sm' },
  template: `
    <div
      class="grid grid-cols-[minmax(0,1fr)] gap-1"
      [qitsEntity]="result()"
      entityKey="generation"
      [entitySource]="read()"
      [attr.data-result]="result().generation"
    >
      <p class="m-0 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="font-medium" [fieldOf]="result()" [qitsField]="marks.operation">{{
          operation(result())
        }}</span>
        <ui-chip
          [label]="outcome(result())"
          [tone]="tone(result())"
          [fieldOf]="result()"
          [qitsField]="marks.outcome"
          data-outcome
        />
        <span class="text-xs text-fg-muted" [fieldOf]="result()" [qitsField]="marks.when">{{
          result().at
            ? minute(result().at ?? undefined)
            : 'requested ' + minute(result().requestedAt)
        }}</span>
      </p>
      @if (result().kept) {
        <p class="m-0 text-fg-soft" [fieldOf]="result()" [qitsField]="marks.kept" data-kept>
          {{ keptText }}
        </p>
      }
      @if (result().outcome === 'rolled-back') {
        <p class="m-0" [fieldOf]="result()" [qitsField]="marks.outcome" data-back>
          The version from before runs again.
        </p>
      }
      @if (reason(result()); as why) {
        <p class="m-0" [fieldOf]="result()" [qitsField]="marks.reason" data-reason>{{ why }}</p>
      }
      @if (result().problem) {
        <p
          class="m-0 wrap-anywhere text-danger"
          [fieldOf]="result()"
          qitsField="problem"
          data-problem
        >
          {{ result().problem }}
        </p>
      }
      @if (result().failedTasks.length) {
        <ul class="mt-1 mb-0 list-none border-l-2 border-line p-0 pl-3" aria-label="Failed tasks">
          @for (task of result().failedTasks; track task.id) {
            <li
              class="py-1"
              [qitsEntity]="task"
              entityKey="id"
              [entitySource]="read()"
              [attr.data-failed-task]="task.id"
            >
              <p class="m-0">
                A task failed on
                @if (task.node?.target; as target) {
                  <a
                    class="text-accent"
                    [qitsExit]="opening.node"
                    [exitParams]="{ node: target }"
                    [fieldOf]="task"
                    [qitsField]="marks.node"
                    >{{ target }}</a
                  >
                } @else {
                  <span [fieldOf]="task" [qitsField]="marks.node">{{ place(task.node) }}</span>
                }
                @if (task.exitCode !== null) {
                  &ngsp;<span [fieldOf]="task" [qitsField]="marks.exitCode"
                    >with exit code {{ task.exitCode }}</span
                  >
                }
              </p>
              @if (task.error) {
                <p class="m-0 wrap-anywhere text-danger" [fieldOf]="task" qitsField="error">
                  {{ task.error }}
                </p>
              }
              @if (task.log) {
                <details class="mt-1" data-log>
                  <summary class="cursor-pointer text-xs text-accent">
                    The end of what it wrote
                  </summary>
                  <ui-output-text
                    class="mt-1"
                    label="Output of the failed task"
                    [text]="task.log"
                    [fieldOf]="task"
                    [qitsField]="marks.log"
                  />
                </details>
              }
            </li>
          }
        </ul>
      }
    </div>
  `,
})
export class ServiceResult {
  readonly result = input.required<ServiceResultEntry>();
  /** The read it comes from, for its marks. */
  readonly read = input.required<Pick<QitsResourceRef<unknown>, 'operation'>>();

  protected readonly opening = outcomes('open-failed-task-node', { node: exit('nodes/:node') });

  protected readonly marks = marks;
  protected readonly keptText = KEPT;
  protected readonly operation = operationLabel;
  protected readonly outcome = outcomeLabel;
  protected readonly tone = outcomeTone;
  protected readonly reason = reasonLabel;
  protected readonly place = taskNodeLabel;
  protected readonly minute = utcMinute;
}
