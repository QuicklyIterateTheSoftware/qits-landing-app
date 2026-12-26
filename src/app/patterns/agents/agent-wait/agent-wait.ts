import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import { SelectedProject } from '$core/projects/selected-project';
import { projectOfItem } from '$core/work/work-ids';
import { ticking } from '$core/time/clock';
import { waitSubject } from '$core/workspaces/agent-attention';
import { relativeSince } from '$core/workspaces/agent-labels';
import { waitEnd } from '$core/workspaces/agent-overview';
import type { AgentWait } from '$core/workspaces/agents.consumes';
import { OpenProjectWaits } from '$core/workspaces/open-project-waits';

/**
 * One open wait of an agent, a line: what it waits on (`waitSubject`), linked where that has a page
 * (`open-agent-wait`, one exit per kind; a CI run is a qits-release step run, qits-4063), its state
 * and, for a wait that can no longer be met, why. With `times` also since when it is open, when it
 * ends at the latest, and the item it is held for (qits-5254).
 *
 * It reads nothing itself: a subject's state may come from the release requests or the work the app
 * already holds (`OpenProjectWaits`), while the data marks name the wait's own fields (qits-2141).
 */
@Component({
  selector: 'app-agent-wait',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    <p
      class="m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-fg-soft"
      data-wait
      [qitsEntity]="wait()"
      entityKey="id"
    >
      <span>waits on</span>
      @switch (slug() && subject().id ? subject().kind : null) {
        @case ('RELEASE_REQUEST') {
          <a
            class="text-accent"
            [qitsExit]="opening.releaseRequest"
            [exitParams]="{ slug: slug(), requestId: subject().id! }"
            [fieldOf]="wait()"
            [qitsField]="{
              derived: ['subjectKind', 'subjectQualifiedId', 'subjectRef', 'label'],
            }"
            >{{ subject().text }}</a
          >
        }
        @case ('WORK_ITEM') {
          <a
            class="text-accent"
            [qitsExit]="opening.workItem"
            [exitParams]="{ slug: itemSlug(), id: subject().id! }"
            [fieldOf]="wait()"
            [qitsField]="{
              derived: ['subjectKind', 'subjectQualifiedId', 'subjectRef', 'label'],
            }"
            >{{ subject().text }}</a
          >
        }
        @case ('CI_RUN') {
          <a
            class="text-accent"
            [qitsExit]="opening.step"
            [exitParams]="{ slug: slug(), stepRunId: subject().id! }"
            [fieldOf]="wait()"
            [qitsField]="{ derived: ['subjectKind', 'subjectRef', 'label'] }"
            >{{ subject().text }}</a
          >
        }
        @case ('COMMENTS') {
          <a
            class="text-accent"
            [qitsExit]="opening.comments"
            [exitParams]="{ slug: itemSlug(), id: subject().id! }"
            [fieldOf]="wait()"
            [qitsField]="{
              derived: ['subjectKind', 'subjectQualifiedId', 'subjectRef', 'label'],
            }"
            >{{ subject().text }}</a
          >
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
            >for <span [fieldOf]="wait()" qitsField="work">{{ work }}</span></span
          >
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

  private readonly selected = inject(SelectedProject);
  private readonly waits = inject(OpenProjectWaits);
  private readonly now = ticking(() => this.times());

  /** A wait's subject, one exit per kind that has a page here (epic qits-2000). */
  protected readonly opening = outcomes('open-agent-wait', {
    releaseRequest: exit('projects/:slug/releases/requests/:requestId'),
    workItem: exit('projects/:slug/work/detail/:id'),
    comments: exit('projects/:slug/work/detail/:id'),
    step: exit('projects/:slug/releases/builds/:stepRunId'),
  });

  /** The open project's slug, the exits' param. */
  protected readonly slug = computed(() => this.selected.slug() ?? '');

  protected readonly subject = computed(() => waitSubject(this.wait(), this.waits.context()));

  /** The project of the item it waits on, which may be another than the open one (qits-5428). */
  protected readonly itemSlug = computed(() => projectOfItem(this.subject().id) ?? this.slug());

  protected readonly span = computed(() => {
    const { createdAt, expiresAt } = this.wait();
    const now = this.now();
    const since = createdAt ? `since ${relativeSince(createdAt, new Date(now))}` : null;
    return [since, waitEnd(expiresAt, now)].filter(Boolean).join(', ');
  });
}
