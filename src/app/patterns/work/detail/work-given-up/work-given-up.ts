import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  type QitsResourceRef,
} from '@qits/angular';
import { takeBackCommands } from '$core/work/given-up';
import type { EntityDetail } from '$core/work/work-detail.consumes';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { CopyText } from '$patterns/workspaces/copy-text/copy-text';

/**
 * The branches of a work item that somebody gave up (qits-5025): their work is never released, the
 * branch is deleted, and the git host keeps its last commit. Each with its repository, its branch,
 * the short commit linking the commit's page (`open-given-up-commit` `commit`; the full one in its
 * tooltip and in the commands), the reason (the ids in it references), who gave it up and when
 * (UTC), and the two commands that take it back, to copy. Nothing at all while there are none: most
 * items never have one.
 *
 * It only shows them: a branch is given up through the `qits` CLI or qits-projects' door. The rows
 * are the page's own read of the item (`WORK_DETAIL`). Giving one up writes a comment, so the page's
 * `EntityCommented` brings the row; a branch pushed again leaves with the item's next read.
 */
@Component({
  selector: 'app-work-given-up',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgentName, CopyText, DatePipe, QitsCommitMessage, QitsEntity, QitsExit, QitsField],
  host: { class: 'block', '[class.hidden]': '!branches().length' },
  template: `
    @if (branches().length) {
      <section class="flex flex-col gap-3 text-sm text-fg" aria-label="Given up branches">
        <h2 class="m-0 text-base font-semibold text-fg">Given up branches</h2>
        <ul class="m-0 flex list-none flex-col gap-3 p-0">
          @for (given of branches(); track given.repository + ' ' + given.keptRef) {
            <li
              class="flex flex-col gap-2 rounded-md border border-line px-4 py-3"
              [qitsEntity]="given"
              entityKey="keptRef"
              [entitySource]="item()"
            >
              <p class="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span
                  class="min-w-0 font-semibold wrap-anywhere"
                  [fieldOf]="given"
                  qitsField="repository"
                  >{{ given.repository }}</span
                >
                <span
                  class="min-w-0 font-mono text-xs wrap-anywhere"
                  [fieldOf]="given"
                  qitsField="branch"
                  >{{ given.branch }}</span
                >
                <a
                  class="font-mono text-xs font-semibold text-accent no-underline hover:underline"
                  [qitsExit]="opening.commit"
                  [exitParams]="{ slug: slug(), repo: given.repository, sha: given.commit }"
                  [title]="given.commit"
                  [fieldOf]="given"
                  [qitsField]="{ derived: ['commit'] }"
                  >{{ given.commit.slice(0, 10) }}</a
                >
              </p>
              <p
                class="m-0 wrap-anywhere whitespace-pre-line"
                [fieldOf]="given"
                [qitsField]="{ derived: ['reason'] }"
              >
                <qits-commit-message [message]="given.reason" [project]="slug()" />
              </p>
              <p class="m-0 text-xs wrap-anywhere text-fg-soft">
                Given up
                @if (given.by) {
                  by
                  <span class="font-semibold text-fg" [fieldOf]="given" qitsField="by"
                    ><app-agent-name [name]="given.by" [agentId]="null" [resolveByName]="true"
                  /></span>
                }
                on
                <span [fieldOf]="given" [qitsField]="{ derived: ['at'] }">{{
                  given.at | date: 'd MMM y, HH:mm' : 'UTC'
                }}</span>
              </p>
              <div class="flex flex-col gap-1">
                <p class="m-0 text-xs text-fg-soft">
                  To take it back, in a clone of the repository:
                </p>
                <app-copy-text
                  [fieldOf]="given"
                  [qitsField]="{ derived: ['keptRef', 'branch'] }"
                  [text]="commands(given)"
                />
              </div>
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class WorkGivenUp {
  /** The item's own read (`WORK_DETAIL`): the page's. */
  readonly item = input.required<QitsResourceRef<EntityDetail>>();
  /** The slug of the item's project, whose repositories the branches are of. */
  readonly slug = input.required<string>();

  protected readonly branches = computed(() => {
    const read = this.item();
    return (read.hasValue() ? read.value()?.givenUpBranches : undefined) ?? [];
  });

  protected readonly opening = outcomes('open-given-up-commit', {
    commit: exit('projects/:slug/components/:repo/commits/:sha'),
  });

  protected readonly commands = takeBackCommands;
}
