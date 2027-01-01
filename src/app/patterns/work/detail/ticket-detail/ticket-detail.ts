import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  type QitsFieldMark,
  type QitsResourceRef,
} from '@qits/angular';
import { valueMarks } from '$core/marks/value-marks';
import type { DossierPages, EntityDetail, WorkThread } from '$core/work/work-detail.consumes';
import type { WorkEntry } from '$core/work/work.consumes';
import { Markdown } from '$ui/components/markdown/markdown';
import { WorkComments } from '$patterns/work/detail/work-comments/work-comments';
import { WorkDossier } from '$patterns/work/detail/work-dossier/work-dossier';
import { WorkFields, type WorkField } from '$patterns/work/detail/work-fields/work-fields';

/**
 * A ticket's page body: its facts (type, impetus, assignee, whether it is blocked), its
 * description (Markdown), its dossier and its comments. A ticket has no children.
 *
 * qits-projects keeps no reason with the blocked flag: a block's reason is a comment on the
 * thread, so it shows there.
 *
 * A ticket made from an error issue (`errorIssue`, qits-2538) says so above its facts, "Made from
 * error issue <fingerprint>", linking the issue's page (`open-ticket-error-issue` `issue`).
 */
@Component({
  selector: 'app-ticket-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Markdown, QitsEntity, QitsExit, QitsField, WorkComments, WorkDossier, WorkFields],
  host: { class: 'flex flex-col gap-8' },
  template: `
    @if (entity(); as entity) {
      @if (entity.errorIssue; as fingerprint) {
        <p class="m-0 text-sm text-fg" data-error-issue>
          Made from error issue
          <a
            class="font-mono text-xs font-semibold text-accent no-underline hover:underline"
            [qitsExit]="erroring.issue"
            [exitParams]="{ slug: slug(), fingerprint }"
            [qitsEntity]="entity"
            entityKey="qualifiedId"
            [entitySource]="item()"
            [fieldOf]="entity"
            qitsField="errorIssue"
            >{{ entity.errorIssue }}</a
          >
        </p>
      }
    }
    <app-work-fields [fields]="fields()" />
    @if (entity(); as entity) {
      <ui-markdown
        class="max-w-[48rem]"
        [qitsEntity]="entity"
        entityKey="qualifiedId"
        [entitySource]="item()"
        [fieldOf]="entity"
        qitsField="description"
        [text]="entity.description ?? ''"
        [workProject]="slug()"
      />
    } @else {
      <ui-markdown class="max-w-[48rem]" text="" [workProject]="slug()" />
    }
    <app-work-dossier [pages]="pages()" [figures]="figures()" [editFor]="dossierEditFor()" />
    <app-work-comments [comments]="comments()" [entry]="entry()" [project]="slug()" />
  `,
})
export class TicketDetail {
  readonly entry = input.required<WorkEntry>();
  /** The item's own read (`WORK_DETAIL`) and its thread (`WORK_COMMENTS`): the page's. */
  readonly item = input.required<QitsResourceRef<EntityDetail>>();
  readonly comments = input.required<QitsResourceRef<WorkThread>>();

  /** The item as read; none until it is in, and after a failed read. */
  protected readonly entity = computed(() => {
    const read = this.item();
    return read.hasValue() ? read.value() : undefined;
  });
  /** Its dossier's pages (`WORK_DOSSIER`): the page's read. */
  readonly pages = input.required<QitsResourceRef<DossierPages>>();
  /** Where each of its figures and attachments loads from, by id (`figuresOf`). */
  readonly figures = input<Readonly<Record<string, string>>>({});

  /** The item's own project's slug: the work ids the text names link with their briefs (qits-1898). */
  readonly slug = input.required<string>();

  /** A ticket's dossier can be edited (qits-3087); an issue's, which shares this body, cannot. */
  protected readonly dossierEditFor = computed(() => {
    const entry = this.entry();
    return entry.archetype === 'TICKET' ? (entry.qualifiedId ?? undefined) : undefined;
  });

  /** The "Made from error issue" link: the issue's page (qits-2538). */
  protected readonly erroring = outcomes('open-ticket-error-issue', {
    issue: exit('projects/:slug/observability/errors/:fingerprint'),
  });

  protected readonly fields = computed((): readonly WorkField[] => {
    const entity = this.entity();
    const blocked = !!entity?.blocked;
    const blockReason = entity?.blockReason?.trim();
    // The values are the item's own read (qits-2146): marked once it is in.
    const marks = (mark: QitsFieldMark<EntityDetail>) =>
      entity ? valueMarks(this.item().operation, entity, 'qualifiedId', mark) : undefined;
    return [
      {
        label: 'Type',
        value: entity?.ticketType?.toLowerCase() ?? '',
        marks: marks('ticketType'),
      },
      {
        label: 'Impetus',
        value: entity?.impetus ?? '',
        workProject: this.slug(),
        marks: marks('impetus'),
      },
      assigneeField(entity, marks),
      {
        label: 'Blocked',
        value: blocked
          ? blockReason
            ? `Yes — ${blockReason}`
            : 'Yes. The reason is in the comments.'
          : 'No',
        alert: blocked,
        marks: marks({ derived: ['blocked', 'blockReason'] }),
      },
    ];
  });
}

function assigneeField(
  entity: EntityDetail | undefined,
  marks: (mark: QitsFieldMark<EntityDetail>) => WorkField['marks'],
): WorkField {
  const name = entity?.assignee?.trim() || '';
  const derived = marks({ derived: ['assignee', 'assigneeType', 'assigneeId'] });
  if (entity?.assigneeType === 'AGENT' && entity.assigneeId) {
    return {
      label: 'Assignee',
      value: name || entity.assigneeId,
      agent: { agentId: entity.assigneeId, lazy: true },
      marks: derived,
    };
  }
  if (name && !entity?.assigneeType) {
    return {
      label: 'Assignee',
      value: name,
      agent: { agentId: null, resolveByName: true },
      marks: derived,
    };
  }
  return { label: 'Assignee', value: entity?.assignee ?? 'Nobody', marks: derived };
}
