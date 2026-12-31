import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import { ticking } from '$core/time/clock';
import { projectOfItem } from '$core/work/work-ids';
import { waitSubject } from '$core/workspaces/agent-attention';
import { relativeSince } from '$core/workspaces/agent-labels';
import { waitEnd } from '$core/workspaces/agent-overview';
import type { AgentWait } from '$core/workspaces/agents.consumes';
import { OpenProjectWaits } from '$core/workspaces/open-project-waits';
import { QitsReleaseRequestRef } from '$ui/components/work-refs/release-request-ref';
import { QitsWorkRef } from '$ui/components/work-refs/work-ref';

/**
 * One open wait of an agent, a line: what it waits on (`waitSubject`), linked where that has a page
 * (`open-agent-wait`, one exit per kind; a CI run is a qits-release step run, qits-4063), its state
 * and, for a wait that can no longer be met, why. The page is in the subject's own project; while that
 * is not known there is no link (qits-5418). With `times` also since when it is open, when it
 * ends at the latest, and the item it is held for (qits-5254).
 *
 * It reads nothing itself: a subject's state may come from the release requests or the work the app
 * already holds (`OpenProjectWaits`), while the data marks name the wait's own fields (qits-2141).
 */
@Component({
  selector: 'app-agent-wait',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsExit, QitsField, QitsReleaseRequestRef, QitsWorkRef],
  host: { class: 'block' },
  template: `
    <p
      class="m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-fg-soft"
      data-wait
      [qitsEntity]="wait()"
      entityKey="id"
    >
      <span>waits on</span>
      @switch (subject().project && subject().id ? subject().kind : null) {
        @case ('RELEASE_REQUEST') {
          <qits-rr-ref
            [qualifiedId]="subject().id!"
            [label]="subject().text"
            [link]="{ exit: opening.releaseRequest, params: { requestId: subject().id! } }"
            [fieldOf]="wait()"
            [qitsField]="{
              derived: ['subjectKind', 'subjectQualifiedId', 'subjectRef', 'label'],
            }"
          />
        }
        @case ('WORK_ITEM') {
          <qits-work-ref
            lazy
            class="text-accent"
            [project]="subject().project ?? undefined"
            [qualifiedId]="subject().id!"
            [label]="subject().text"
            [fieldOf]="wait()"
            [qitsField]="{
              derived: ['subjectKind', 'subjectQualifiedId', 'subjectRef', 'label'],
            }"
          />
        }
        @case ('CI_RUN') {
          <a
            class="text-accent"
            [qitsExit]="opening.step"
            [exitParams]="{ stepRunId: subject().id! }"
            [fieldOf]="wait()"
            [qitsField]="{ derived: ['subjectKind', 'subjectRef', 'label'] }"
            >{{ subject().text }}</a
          >
        }
        @case ('COMMENTS') {
          <qits-work-ref
            lazy
            class="text-accent"
            [project]="subject().project ?? undefined"
            [qualifiedId]="subject().id!"
            [label]="subject().text"
            [fieldOf]="wait()"
            [qitsField]="{
              derived: ['subjectKind', 'subjectQualifiedId', 'subjectRef', 'label'],
            }"
          />
        }
        @default {
          <span
            class="text-fg"
            [fieldOf]="wait()"
            [qitsField]="{ derived: ['subjectKind', 'subjectRef', 'label'] }"
            >{{ subject().text }}</span
          >
        }
      }
      @if (subject().state; as state) {
        <span
          class="text-xs font-semibold"
          [fieldOf]="wait()"
          [qitsField]="{ derived: ['subjectKind', 'subjectState'] }"
          >{{ state }}</span
        >
      }
      @if (times()) {
        <span [fieldOf]="wait()" [qitsField]="{ derived: ['createdAt', 'expiresAt'] }" data-times>{{
          span()
        }}</span>
        @if (wait().work; as work) {
          <span
            >for
            @if (projectOfWork(work); as project) {
              <qits-work-ref
                lazy
                class="text-accent"
                [project]="project"
                [qualifiedId]="work"
                [fieldOf]="wait()"
                qitsField="work"
              />
            } @else {
              <span [fieldOf]="wait()" qitsField="work">{{ work }}</span>
            }
          </span>
        }
      }
      @if (wait().brokenReason; as reason) {
        <span class="text-danger" [fieldOf]="wait()" qitsField="brokenReason">{{ reason }}</span>
      }
    </p>
  `,
})
export class AgentWaitLine {
  readonly wait = input.required<AgentWait>();
  /** Whether to say since when the wait is open and when it ends. */
  readonly times = input(false);

  private readonly waits = inject(OpenProjectWaits);
  private readonly now = ticking(() => this.times());

  /**
   * A wait's non-work subject, one exit per kind that has a page here (epic qits-2000). Work-item
   * and comments waits open through `<qits-work-ref lazy>` (`open-work-ref:opened`).
   */
  protected readonly opening = outcomes('open-agent-wait', {
    releaseRequest: exit('releases/requests/:requestId'),
    step: exit('releases/builds/:stepRunId'),
  });

  protected readonly projectOfWork = projectOfItem;

  protected readonly subject = computed(() => waitSubject(this.wait(), this.waits.context()));

  protected readonly span = computed(() => {
    const { createdAt, expiresAt } = this.wait();
    const now = this.now();
    const since = createdAt ? `since ${relativeSince(createdAt, new Date(now))}` : null;
    return [since, waitEnd(expiresAt, now)].filter(Boolean).join(', ');
  });
}
