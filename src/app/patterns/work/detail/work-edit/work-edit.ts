import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { qitsMutation } from '@qits/angular';
import { isNewAgent } from '$core/work/assignees';
import {
  editableFields,
  editParams,
  editPatch,
  editProblem,
  type EditFields,
} from '$core/work/work-edits';
import { EDIT_WORK } from '$core/work/work-edits.operations';
import {
  assigneeMoved,
  assigneeRefusal,
  assignToNewWorkerParams,
  newWorkerRefusal,
  TICKET_TYPES,
  workWriteRunRefusal,
} from '$core/work/work-writes';
import { workersRefusal } from '$core/work/workers';
import { WORKER_CREATE } from '$core/work/workers.operations';
import { AssigneePicker } from '$patterns/work/assignee-picker/assignee-picker';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/**
 * Edit's own form (qits-3087, ported from qits-projects-frontend's entity page): the item's title
 * and description; a ticket's impetus and type; an epic's or a ticket's assignee. Save sends only
 * what changed, as a merge patch (`qitsMutation(EDIT_WORK)`, `patchWork`): a blank description,
 * impetus or assignee clears it. A title, and a ticket's impetus, are required. The assignee is
 * picked (`app-assignee-picker`, qits-5034), and Save says who held the item when the form was
 * opened, so it never takes it from somebody the person did not see (qits-5133). A refusal shows
 * below the buttons, one of the assignee next to that field, and the typed form stays. `saved` fires once it went through (the page then
 * reads the item and the project's work again), `cancelled` on Cancel.
 */
@Component({
  selector: 'app-work-edit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, AssigneePicker],
  host: { class: 'block' },
  template: `
    <form
      class="flex flex-col gap-3 rounded-md border border-line-strong bg-surface-subtle p-4 text-sm"
      [attr.aria-label]="'Edit ' + qualifiedId()"
      (submit)="$event.preventDefault()"
    >
      <p class="m-0 font-semibold text-fg">Edit {{ qualifiedId() }}</p>
      <label class="flex flex-col gap-1 text-fg">
        Title
        <input
          class="h-8 w-full rounded-md border border-line-strong px-2 text-sm"
          type="text"
          aria-label="Title"
          [value]="title()"
          (input)="title.set(valueOf($event))"
        />
      </label>
      <label class="flex flex-col gap-1 text-fg">
        Description
        <textarea
          class="min-h-32 w-full rounded-md border border-line-strong p-2 text-sm"
          aria-label="Description"
          [value]="description()"
          (input)="description.set(valueOf($event))"
        ></textarea>
      </label>
      @if (shown().ticket) {
        <label class="flex flex-col gap-1 text-fg">
          Kind
          <select
            class="h-8 w-full max-w-xs rounded-md border border-line-strong px-2 text-sm"
            aria-label="Kind"
            (change)="ticketType.set(valueOf($event))"
          >
            @for (option of ticketTypes(); track option) {
              <option [value]="option" [selected]="option === ticketType()">
                {{ option.toLowerCase() }}
              </option>
            }
          </select>
        </label>
        <label class="flex flex-col gap-1 text-fg">
          Impetus
          <textarea
            class="min-h-16 w-full rounded-md border border-line-strong p-2 text-sm"
            aria-label="Impetus"
            [value]="impetus()"
            (input)="impetus.set(valueOf($event))"
          ></textarea>
        </label>
      }
      @if (shown().assignee) {
        <app-assignee-picker
          [project]="project()"
          [(value)]="assignee"
          [present]="opened().assignee"
          [refusal]="assigneeFailure()"
          (valueChange)="settled()"
        />
      }
      <div class="flex justify-end gap-2">
        <ui-action-button [action]="cancelAction()" />
        <ui-action-button [action]="saveAction()" />
      </div>
      @if (failure(); as failure) {
        <p class="m-0 text-danger" role="alert">{{ failure }}</p>
      }
    </form>
  `,
})
export class WorkEdit {
  private readonly editing = qitsMutation(EDIT_WORK);
  private readonly creatingWorker = qitsMutation(WORKER_CREATE);
  private workerRequestKey: string | null = null;

  readonly qualifiedId = input.required<string>();
  /** The slug of the item's project, for the picker. */
  readonly project = input.required<string>();
  readonly archetype = input.required<string | undefined>();
  /** The fields as the page read them. */
  readonly before = input.required<EditFields>();
  readonly saved = output<void>();
  /** Another holder than the form shows has the item: the page reads it again. */
  readonly outdated = output<void>();
  readonly cancelled = output<void>();

  /**
   * The fields as they were when the form was opened: the form starts from them, and Save sends what
   * differs. A read while it is open changes nothing here, so what the person typed stays, and an
   * assignee changed meanwhile is refused (qits-5133).
   */
  protected readonly opened = linkedSignal({
    source: this.qualifiedId,
    computation: () => untracked(this.before),
  });

  protected readonly title = linkedSignal(() => this.opened().title);
  protected readonly description = linkedSignal(() => this.opened().description);
  protected readonly impetus = linkedSignal(() => this.opened().impetus);
  protected readonly ticketType = linkedSignal(() => this.opened().ticketType || 'BUG');
  protected readonly assignee = linkedSignal(() => this.opened().assignee);
  protected readonly writing = signal(false);
  protected readonly failure = signal<string | null>(null);
  /** Why the service refused the assignee: shown next to that field. */
  protected readonly assigneeFailure = signal<string | null>(null);

  protected readonly shown = computed(() => editableFields(this.archetype()));

  /** A person's kinds, and the item's own when it is another (MAINTENANCE), so it stays shown. */
  protected readonly ticketTypes = computed((): readonly string[] => {
    const own = this.opened().ticketType;
    return own && !(TICKET_TYPES as readonly string[]).includes(own)
      ? [...TICKET_TYPES, own]
      : TICKET_TYPES;
  });

  private readonly draft = computed((): EditFields => ({
    title: this.title(),
    description: this.description(),
    impetus: this.impetus(),
    ticketType: this.ticketType(),
    assignee: this.assignee(),
  }));

  /** The merge patch Save sends; empty when nothing changed. */
  private readonly patch = computed(() => editPatch(this.archetype(), this.opened(), this.draft()));

  /** Whether Save creates a new worker together with this item (qits-5414). */
  private readonly startingWorker = computed(
    () => this.shown().assignee && isNewAgent(this.assignee()),
  );

  protected readonly saveAction = computed((): Action => ({
    label: this.writing() ? 'Saving…' : 'Save',
    variant: 'success',
    disabled:
      this.writing() ||
      !!editProblem(this.archetype(), this.draft()) ||
      (Object.keys(this.patch()).length === 0 && !this.startingWorker()),
    callback: () => void this.save(),
  }));

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.writing(),
    callback: () => this.cancelled.emit(),
  }));

  /** A field changed: what the last Save was refused for is gone. */
  protected settled(): void {
    this.failure.set(null);
    this.assigneeFailure.set(null);
    this.workerRequestKey = null;
  }

  protected valueOf(event: Event): string {
    this.settled();
    return (event.target as HTMLInputElement).value;
  }

  private async save(): Promise<void> {
    const patch = this.patch();
    const startingWorker = this.startingWorker();
    if (this.writing() || (Object.keys(patch).length === 0 && !startingWorker)) return;
    const problem = editProblem(this.archetype(), this.draft());
    if (problem) {
      this.failure.set(problem);
      return;
    }
    this.writing.set(true);
    this.failure.set(null);
    this.assigneeFailure.set(null);
    try {
      if (startingWorker) {
        const key = (this.workerRequestKey ??= `edit-${this.qualifiedId()}-${crypto.randomUUID()}`);
        try {
          await this.creatingWorker.run(
            assignToNewWorkerParams(this.qualifiedId(), key, this.opened().assignee),
          );
          this.workerRequestKey = null;
        } catch (error) {
          if (!workersRefusal('create', error).unknown) this.workerRequestKey = null;
          if (assigneeMoved(error)) this.outdated.emit();
          this.assigneeFailure.set(newWorkerRefusal(error));
          return;
        }
      }
      if (Object.keys(patch).length > 0) {
        await this.editing.run(editParams(this.qualifiedId(), patch));
      }
      this.saved.emit();
    } catch (error) {
      const ofAssignee = assigneeRefusal(error);
      if (assigneeMoved(error)) this.outdated.emit();
      if (ofAssignee) this.assigneeFailure.set(ofAssignee);
      else this.failure.set(`Could not save it — ${workWriteRunRefusal(error)}`);
    } finally {
      this.writing.set(false);
    }
  }
}
