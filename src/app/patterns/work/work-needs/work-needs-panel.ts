import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { instantOf } from '$core/system/target-maintenance';
import {
  isImpossible,
  NEED_KINDS,
  NEED_STATUSES,
  needDraft,
  needKind,
  needName,
  type NeedDraft,
  type NeedKindName,
  type NeedView,
} from '$core/work/work-needs';
import { qitsMutation } from '@qits/angular';
import { needsParams, workWriteRunRefusal } from '$core/work/work-writes';
import { SET_WORK_NEEDS } from '$core/work/work-writes.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { QitsReleaseRequestRef } from '$ui/components/work-refs/release-request-ref';
import { WorkRef } from '$patterns/work/work-ref/work-ref';

/**
 * A work item's needs on its page (epic qits-1899, qits-5194): each item it needs, linked
 * (`app-work-ref`), and the status it needs; each release request, branch and date; where each stands
 * now, and whether it is met, or can no longer be met and why. Remove drops one; Add a need asks for
 * the kind first (`NEED_KINDS`), then for an item of any project (its qualified id, `qits-1897`) and
 * a status (the walk, then DROPPED: `NEED_STATUSES`), a release request's qualified id, a branch with
 * its repository and, when it is another one, its project, or a time in the browser's zone. Each write sends the whole list through
 * `qitsMutation(SET_WORK_NEEDS)` (`patchWork` with `needs`; `[]` clears it; qits-2146). `changed` fires once the
 * service took it, and the page reads the item and the project's work again: the answer does not
 * carry the needs, and no event follows the edit. A refusal (an unknown item, an ISSUE, the item
 * itself, a cycle) shows in the service's words.
 *
 * The page draws it for every archetype but ISSUE, which cannot need anything. A need is ordering,
 * not a block or an agent's wait: the words here never say "waiting".
 */
@Component({
  selector: 'app-work-needs-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, Chip, QitsReleaseRequestRef, WorkRef],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-2 text-sm text-fg" aria-label="Needs">
      <h2 class="m-0 text-base font-semibold text-fg">Needs</h2>
      <ul class="m-0 flex list-none flex-col gap-1 p-0">
        @for (need of needs(); track name(need)) {
          <li class="flex flex-wrap items-center gap-2" data-work-need>
            @if (kindOf(need) === 'ITEM') {
              <app-work-ref [qualifiedId]="need.qualifiedId ?? ''" />
            } @else if (kindOf(need) === 'RELEASE_REQUEST' && need.qualifiedId) {
              <span
                >{{ kinds[kindOf(need)] }}
                <qits-rr-ref class="font-mono break-all" [qualifiedId]="need.qualifiedId"
              /></span>
            } @else {
              <span
                >{{ kinds[kindOf(need)] }}
                <span class="font-mono break-all">{{ name(need) }}</span></span
              >
            }
            @if (kindOf(need) !== 'DATE') {
              <span
                >at <span class="font-semibold">{{ word(need.status) }}</span></span
              >
            }
            @if (need.currentStatus) {
              <span class="text-fg-muted">(now {{ word(need.currentStatus) }})</span>
            }
            @if (need.met) {
              <ui-chip label="met" tone="ok" />
            } @else if (impossible(need)) {
              <ui-chip label="can no longer be met" tone="failed" />
              <span class="text-danger">{{ need.reason }}</span>
            } @else {
              <ui-chip label="not met" tone="neutral" />
            }
            <ui-action-button [action]="removeAction(need)" />
          </li>
        } @empty {
          <li class="text-fg-muted">It needs nothing else.</li>
        }
      </ul>
      @if (adding()) {
        <div class="flex flex-wrap items-center gap-2">
          <select
            class="h-8 rounded-md border border-line-strong px-2 text-sm"
            aria-label="Kind of need"
            [value]="kind()"
            (change)="pick(value($event))"
          >
            @for (k of kindNames; track k) {
              <option [value]="k" [selected]="k === kind()">{{ kinds[k] }}</option>
            }
          </select>
          @switch (kind()) {
            @case ('ITEM') {
              <input
                class="h-8 w-40 rounded-md border border-line-strong px-2 font-mono text-sm"
                type="text"
                aria-label="Needed item"
                placeholder="qits-1897"
                [value]="item()"
                (input)="item.set(value($event))"
              />
              <select
                class="h-8 rounded-md border border-line-strong px-2 text-sm"
                aria-label="Needed status"
                [value]="status()"
                (change)="status.set(value($event))"
              >
                @for (s of statuses; track s) {
                  <option [value]="s" [selected]="s === status()">{{ word(s) }}</option>
                }
              </select>
            }
            @case ('RELEASE_REQUEST') {
              <input
                class="h-8 w-60 rounded-md border border-line-strong px-2 font-mono text-sm"
                type="text"
                aria-label="Needed release request"
                placeholder="qits-ci-service-rr-12"
                [value]="request()"
                (input)="request.set(value($event))"
              />
            }
            @case ('BRANCH') {
              <input
                class="h-8 w-52 rounded-md border border-line-strong px-2 font-mono text-sm"
                type="text"
                aria-label="Branch"
                placeholder="ticket/qits-1897"
                [value]="branch()"
                (input)="branch.set(value($event))"
              />
              <input
                class="h-8 w-52 rounded-md border border-line-strong px-2 font-mono text-sm"
                type="text"
                aria-label="Repository of the branch"
                placeholder="qits-ci-service"
                [value]="repository()"
                (input)="repository.set(value($event))"
              />
              <input
                class="h-8 w-40 rounded-md border border-line-strong px-2 font-mono text-sm"
                type="text"
                aria-label="Project of the repository"
                placeholder="this project"
                [value]="project()"
                (input)="project.set(value($event))"
              />
            }
            @case ('DATE') {
              <input
                class="h-8 rounded-md border border-line-strong px-2 text-sm"
                type="datetime-local"
                aria-label="Needed date, in your time"
                [value]="at()"
                (input)="at.set(value($event))"
              />
            }
          }
          <ui-action-button [action]="addAction()" />
          <ui-action-button [action]="cancelAction()" />
        </div>
      } @else {
        <div><ui-action-button [action]="openAction()" /></div>
      }
      @if (failure(); as failure) {
        <p class="m-0 text-danger" role="alert">{{ failure }}</p>
      }
    </section>
  `,
})
export class WorkNeedsPanel {
  private readonly setNeeds = qitsMutation(SET_WORK_NEEDS);

  /** The item's qualified id. */
  readonly qualifiedId = input.required<string>();
  /** What it needs now, in order. */
  readonly needs = input<readonly NeedView[]>([]);
  /** The service took a write. */
  readonly changed = output<void>();

  protected readonly statuses = NEED_STATUSES;
  protected readonly kindNames = NEED_KINDS;
  protected readonly kinds: Record<NeedKindName, string> = {
    ITEM: 'Work item',
    RELEASE_REQUEST: 'Release request',
    BRANCH: 'Branch',
    DATE: 'Date',
  };
  protected readonly kindOf = needKind;
  protected readonly name = needName;
  protected readonly impossible = isImpossible;

  protected readonly adding = signal(false);
  protected readonly kind = signal<NeedKindName>('ITEM');
  protected readonly item = signal('');
  protected readonly status = signal<string>('VERIFIED');
  protected readonly request = signal('');
  protected readonly project = signal('');
  protected readonly repository = signal('');
  protected readonly branch = signal('');
  /** A `datetime-local` value, in the browser's time. */
  protected readonly at = signal('');
  protected readonly writing = signal(false);
  protected readonly failure = signal<string | null>(null);

  /** The typed need; undefined while something of it is missing. */
  private readonly typed = computed((): NeedDraft | undefined => {
    switch (this.kind()) {
      case 'RELEASE_REQUEST': {
        const releaseRequest = this.request().trim();
        return releaseRequest ? { releaseRequest } : undefined;
      }
      case 'BRANCH': {
        const [project, repository, branch] = [this.project, this.repository, this.branch].map(
          (field) => field().trim(),
        );
        if (!repository || !branch) return undefined;
        return project ? { project, repository, branch } : { repository, branch };
      }
      case 'DATE': {
        const at = instantOf(this.at());
        return at ? { at } : undefined;
      }
      default: {
        const item = this.item().trim();
        return item ? { item, status: this.status() } : undefined;
      }
    }
  });

  protected readonly openAction = computed((): Action => ({
    label: 'Add a need',
    variant: 'muted',
    disabled: this.writing(),
    callback: () => this.open(),
  }));

  protected readonly addAction = computed((): Action => ({
    label: this.writing() ? 'Adding…' : 'Add',
    variant: 'success',
    disabled: this.writing() || !this.typed(),
    callback: () => void this.add(),
  }));

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.writing(),
    callback: () => this.adding.set(false),
  }));

  protected removeAction(need: NeedView): Action {
    return {
      label: 'Remove',
      variant: 'muted',
      disabled: this.writing(),
      callback: () => void this.write(this.drafts(need)),
    };
  }

  /** A status word as the panel shows it: `READY_FOR_DEV` → `ready for dev`. */
  protected word(status: string | undefined): string {
    return (status ?? '').toLowerCase().replaceAll('_', ' ');
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  /** The needs as a write names them, but `without`. */
  private drafts(without?: NeedView): NeedDraft[] {
    return this.needs().flatMap((need) => (need === without ? [] : (needDraft(need) ?? [])));
  }

  protected pick(kind: string): void {
    this.kind.set(NEED_KINDS.find((k) => k === kind) ?? 'ITEM');
  }

  private open(): void {
    this.failure.set(null);
    this.kind.set('ITEM');
    this.status.set('VERIFIED');
    for (const field of [
      this.item,
      this.request,
      this.project,
      this.repository,
      this.branch,
      this.at,
    ]) {
      field.set('');
    }
    this.adding.set(true);
  }

  /** The typed need appended to the list, or put in place of the same item's. */
  private async add(): Promise<void> {
    const typed = this.typed();
    if (!typed) return;
    const same = this.needs().find(
      (need) => 'item' in typed && needKind(need) === 'ITEM' && need.qualifiedId === typed.item,
    );
    await this.write([...this.drafts(same), typed]);
  }

  private async write(needs: readonly NeedDraft[]): Promise<void> {
    if (this.writing()) return;
    // The write replaces the whole list: a need this page cannot name would be lost with it.
    if (this.needs().some((need) => !needDraft(need))) {
      this.failure.set('One of the needs is not known in full now, so they cannot be changed.');
      return;
    }
    this.writing.set(true);
    this.failure.set(null);
    const refusal = await this.setNeeds.run(needsParams(this.qualifiedId(), needs)).then(
      () => undefined,
      (error: unknown) => workWriteRunRefusal(error),
    );
    this.writing.set(false);
    if (refusal) {
      this.failure.set(refusal);
      return;
    }
    this.adding.set(false);
    this.changed.emit();
  }
}
