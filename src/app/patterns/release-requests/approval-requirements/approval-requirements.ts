import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { ApprovalLine } from '$core/release-requests/approval-requirements';
import { Chip } from '$ui/components/chip/chip';

/**
 * A request's approval requirements (epic qits-1038), one line each: why it holds, the approval
 * roles that may satisfy it (and that the request's own authors may not, where it says so), its
 * detail (one line per path it names), and who satisfied it, with the roles they held and when, or that it is still open.
 */
@Component({
  selector: 'app-approval-requirements',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip],
  host: { class: 'block' },
  template: `
    <ul class="m-0 flex list-none flex-col gap-1 p-0" aria-label="Approval requirements">
      @for (line of lines(); track line.id) {
        <li class="rounded border border-line-subtle px-2 py-1" [attr.data-requirement]="line.id">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-semibold">{{ line.reason }}</span>
            <ui-chip
              [label]="line.satisfied ? 'satisfied' : 'open'"
              [tone]="line.satisfied ? 'ok' : 'waiting'"
            />
          </div>
          @if (line.admits || line.excludesAuthors) {
            <p class="m-0 mt-0.5 text-xs text-fg-soft">
              @if (line.admits) {
                May be approved by {{ line.admits }}
              }
              @if (line.excludesAuthors) {
                <span>{{ line.admits ? ', ' : '' }}not the request’s authors</span>
              }
            </p>
          }
          @if (line.detail.length) {
            <ul class="m-0 mt-0.5 list-none p-0 text-xs text-fg-soft" aria-label="Detail">
              @for (entry of line.detail; track $index) {
                <li class="break-words">{{ entry }}</li>
              }
            </ul>
          }
          @if (line.satisfiedBy; as by) {
            <p class="m-0 mt-0.5 text-xs text-success">
              Satisfied by {{ by.approver }}
              @if (by.roles) {
                <span>({{ by.roles }})</span>
              }
              @if (by.when) {
                <span [title]="by.at">, {{ by.when }}</span>
              }
            </p>
          } @else if (!line.satisfied) {
            <p class="m-0 mt-0.5 text-xs text-fg-muted">Open: nobody has approved it yet.</p>
          }
        </li>
      }
    </ul>
  `,
})
export class ApprovalRequirements {
  readonly lines = input.required<readonly ApprovalLine[]>();
}
