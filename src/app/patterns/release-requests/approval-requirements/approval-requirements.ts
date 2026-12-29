import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  type ApprovalLine,
  SCREENSHOT_BASELINES,
} from '$core/release-requests/approval-requirements';
import {
  threadAnchor,
  THREADS_RESOLVED,
  unresolvedThread,
} from '$core/release-requests/release-threads';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { Chip } from '$ui/components/chip/chip';

/**
 * A request's approval requirements (epic qits-1038), one line each: why it holds, the approval
 * roles that may satisfy it (and that the request's own authors may not, except a person or an
 * admin agent, where it says so), its detail (one line per path it names), and who satisfied it,
 * with the roles they held and when, or that it is still open.
 * qits-4032: what that approval holds for (`for this fold` or `for the whole request`), and, for a
 * whole-request approval given at an earlier fold, that it was carried from that fold.
 *
 * `threads-resolved` (qits-3668) is met by resolving the request's review threads, not by an
 * approval, so it has words of its own: who may resolve them, each unresolved thread as a link to it
 * on the Comments tab, and "Open: resolve these threads." with a link to the tab.
 *
 * Changed screenshot baselines (qits-5227) are a link to them on the Changes tab, not a list of paths.
 */
@Component({
  selector: 'app-approval-requirements',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgentName, Chip, RouterLink],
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
          @if (line.id === threadsResolved) {
            @if (!line.satisfied) {
              <p class="m-0 mt-0.5 text-xs text-fg-soft">
                May be resolved by {{ line.admits ? line.admits + ', or by' : '' }} whoever started
                the thread
              </p>
              <ul class="m-0 mt-0.5 list-none p-0 text-xs" aria-label="Unresolved threads">
                @for (entry of line.detail; track $index) {
                  @let open = thread(entry);
                  <li class="break-words">
                    <a
                      class="text-accent no-underline hover:underline"
                      [routerLink]="[]"
                      [queryParams]="{ tab: 'comments' }"
                      queryParamsHandling="merge"
                      [fragment]="open.id ? anchor(open.id) : undefined"
                      >{{ open.text }}</a
                    >
                  </li>
                }
              </ul>
              <p class="m-0 mt-0.5 text-xs text-fg-muted">
                Open: resolve these threads.
                <a
                  class="text-accent no-underline hover:underline"
                  [routerLink]="[]"
                  [queryParams]="{ tab: 'comments' }"
                  queryParamsHandling="merge"
                  >Comments</a
                >
              </p>
            }
          } @else {
            @if (line.admits || line.excludesAuthors) {
              <p class="m-0 mt-0.5 text-xs text-fg-soft">
                @if (line.admits) {
                  May be approved by {{ line.admits }}
                }
                @if (line.excludesAuthors) {
                  <span
                    >{{ line.admits ? ', ' : '' }}not the request’s authors, except a person or an
                    admin agent</span
                  >
                }
              </p>
            }
            @if (line.id === screenshotBaselines) {
              <p class="m-0 mt-0.5 text-xs">
                <a
                  class="text-accent no-underline hover:underline"
                  [routerLink]="[]"
                  [queryParams]="{ tab: 'changes', files: 'screenshots', path: null }"
                  queryParamsHandling="merge"
                  >Look at the changed screenshots</a
                >
              </p>
            } @else if (line.detail.length) {
              <ul class="m-0 mt-0.5 list-none p-0 text-xs text-fg-soft" aria-label="Detail">
                @for (entry of line.detail; track $index) {
                  <li class="break-words">{{ entry }}</li>
                }
              </ul>
            }
            @if (line.satisfiedBy; as by) {
              <p class="m-0 mt-0.5 text-xs text-success">
                Satisfied by
                <app-agent-name [name]="by.approver" [agentId]="by.agentId" />
                @if (by.roles) {
                  <span> ({{ by.roles }})</span>
                }
                @if (by.when) {
                  <span [title]="by.at">, {{ by.when }}</span>
                }
                @if (by.kind) {
                  <span data-approval-kind>, for {{ by.kind }}</span>
                }
                @if (by.carriedFrom) {
                  <span class="text-fg-soft" data-approval-carried
                    >, carried from fold <span class="font-mono">{{ by.carriedFrom }}</span></span
                  >
                }
              </p>
            } @else if (!line.satisfied) {
              <p class="m-0 mt-0.5 text-xs text-fg-muted">Open: nobody has approved it yet.</p>
            }
          }
        </li>
      }
    </ul>
  `,
})
export class ApprovalRequirements {
  readonly lines = input.required<readonly ApprovalLine[]>();
  /** The slug of the request's project. */
  readonly project = input.required<string>();

  protected readonly threadsResolved = THREADS_RESOLVED;
  protected readonly screenshotBaselines = SCREENSHOT_BASELINES;
  protected readonly thread = unresolvedThread;
  protected readonly anchor = threadAnchor;
}
