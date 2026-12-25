import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  model,
  output,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  type QitsFieldMark,
} from '@qits/angular';
import { isHeldForApproval } from '$core/deployments/deployment-requests';
import type {
  AutoResolve,
  DeploymentRequestAnswer,
  DeploymentRequestDetail,
} from '$core/deployments/deployments.consumes';
import { REMOVE_AUTO_RESOLVE, SET_AUTO_RESOLVE } from '$core/deployments/deployments.operations';
import { describeRefusal, formatInstant } from '$core/release-requests/release-request-model';
import { refusedBy, type Refused } from '$core/release-requests/release-request-writes';
import { loadState } from '$core/resources/load-state';
import type { ToggleRow } from '$core/toggles/toggles.consumes';
import { TOGGLE_LIST } from '$core/toggles/toggles.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/** What a held deployment can wait for. */
type Kind = 'releaseRequest' | 'toggle';

const MARKS = {
  condition: { derived: ['autoResolve'] },
} satisfies Record<string, QitsFieldMark<DeploymentRequestDetail>>;

const FIELD =
  'h-8 w-full min-w-0 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg disabled:opacity-60';

/**
 * How a held deployment starts by itself (qits-5209), on its deployment request's page: once a
 * release request is FINALIZED, or once a toggle has a value. It blocks nothing: Approve and Decline
 * stay beside it.
 *
 * - Nothing set: the form, "Start by itself when", with a release request's id or a toggle and its
 *   value, and one button. The toggles (`TOGGLE_LIST`) are read when the toggle is chosen, not
 *   before; when they cannot be read (a 403 among it) the form says so and the release request stays
 *   possible.
 * - WAITING: what it waits for, linked, who set it and when, and why the last check failed when it
 *   did; Change opens the form with what is set, Remove takes it back. A release request that was
 *   replaced is shown by the one that took its place (`follows`), which is the one that counts. The
 *   link opens it in its own project (`releaseRequestProjectSlug`, the successor's too), named beside
 *   it when it is not the deployment's. While that project is not known the id is no link: its prefix
 *   (a repository's short slug) can be given to another repository, so it does not say whose it is.
 * - IMPOSSIBLE: why it can no longer happen, and the form.
 * - MET: "Started by itself: …". NOT_USED, or a request that is not held: nothing, the page says who
 *   settled it.
 *
 * Both writes (`SET_AUTO_RESOLVE`, `REMOVE_AUTO_RESOLVE`) answer the request, given to the page as
 * `changed`. A refusal is shown in the service's own words; after a 409, which may mean that the
 * request is no longer held, `stale` asks the page to read it again. `busy` is on while a write is on
 * its way, and `locked` keeps the controls off while the page sends one of its own.
 *
 * Known gap: no event says that a condition was set or became impossible; the page's Refresh shows it.
 */
@Component({
  selector: 'app-deployment-auto-start',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, NgTemplateOutlet, QitsEntity, QitsEntityList, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    <div
      #region
      class="flex flex-col items-start gap-2 outline-none"
      role="group"
      aria-label="Automatic start"
      tabindex="-1"
      [qitsEntity]="request()"
      entityKey="id"
    >
      <span class="sr-only" role="status">{{ said() }}</span>
      @if (set(); as set) {
        @switch (shown()) {
          @case ('WAITING') {
            <p class="m-0 text-fg" [fieldOf]="request()" [qitsField]="marks.condition">
              Starts by itself when
              <ng-container *ngTemplateOutlet="condition; context: { $implicit: set, end: '.' }" />
            </p>
            @if (set.follows) {
              <p class="m-0 text-fg-soft" [fieldOf]="request()" [qitsField]="marks.condition">
                {{ set.follows }} took the place of {{ set.releaseRequest }}.
              </p>
            }
            @if (set.toggle) {
              <p class="m-0 text-xs text-fg-muted">{{ everybodyElse }}</p>
            }
            @if (set.detail) {
              <p
                class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 break-words text-warning-strong"
                data-last-try
                [fieldOf]="request()"
                [qitsField]="marks.condition"
              >
                The last try failed: {{ set.detail }}. It is tried again by itself.
              </p>
            }
            <ng-container *ngTemplateOutlet="byline; context: { $implicit: set }" />
            @if (!editing()) {
              <div class="flex flex-wrap items-center gap-2">
                <ui-action-button [action]="change()" />
                <ui-action-button [action]="remove()" />
              </div>
            }
          }
          @case ('IMPOSSIBLE') {
            <div
              class="flex flex-col gap-1 rounded-md border border-danger-line bg-danger-soft px-3 py-2 break-words text-danger-strong"
              data-impossible
              [fieldOf]="request()"
              [qitsField]="marks.condition"
            >
              <p class="m-0 font-semibold">
                It can no longer start by itself:
                {{ set.detail || 'what it waited for can no longer happen' }}.
              </p>
              <p class="m-0">
                The deployment stays held. Approve or decline it, or choose something else to wait
                for.
              </p>
            </div>
            <ng-container *ngTemplateOutlet="byline; context: { $implicit: set }" />
          }
          @case ('MET') {
            <p class="m-0 text-fg" [fieldOf]="request()" [qitsField]="marks.condition">
              Started by itself:
              <ng-container *ngTemplateOutlet="condition; context: { $implicit: set, end: '' }" /> ·
              {{ instant(set.endedAt) }}
            </p>
            <ng-container *ngTemplateOutlet="byline; context: { $implicit: set }" />
          }
        }
      }
      @if (formShown()) {
        <form
          class="flex w-full max-w-md flex-col gap-3"
          [class.mt-2]="shown()"
          (submit)="$event.preventDefault(); save()"
        >
          <fieldset class="m-0 flex min-w-0 flex-col gap-1 border-0 p-0" [disabled]="off()">
            <legend class="mb-1 p-0 font-semibold text-fg">Start by itself when</legend>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input
                #first
                type="radio"
                class="m-0"
                name="auto-start-kind"
                [checked]="kind() === 'releaseRequest'"
                (change)="pick('releaseRequest')"
              />
              a release request is FINALIZED
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-fg">
              <input
                type="radio"
                class="m-0"
                name="auto-start-kind"
                [checked]="kind() === 'toggle'"
                (change)="pick('toggle')"
              />
              a toggle has a value
            </label>
          </fieldset>
          @if (kind() === 'releaseRequest') {
            <div class="flex flex-col gap-1">
              <label class="text-fg-soft" for="auto-start-release-request">Release request</label>
              <input
                id="auto-start-release-request"
                class="font-mono"
                [class]="field"
                type="text"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                placeholder="qits-ci-rr-141"
                aria-describedby="auto-start-hint auto-start-refusal"
                [disabled]="off()"
                [value]="releaseRequest()"
                (input)="releaseRequest.set(value($event))"
              />
              <p id="auto-start-hint" class="m-0 text-xs text-fg-muted">
                Its id, of any project. FINALIZED is its last state: it is released, and what it
                deploys is running.
              </p>
            </div>
          } @else {
            <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1">
              <label class="text-fg-soft" for="auto-start-toggle">Toggle</label>
              <label class="text-fg-soft" for="auto-start-value">Value</label>
              <select
                id="auto-start-toggle"
                [class]="field"
                aria-describedby="auto-start-hint auto-start-refusal"
                [disabled]="off()"
                [qitsEntityList]="toggles"
                (change)="toggle.set(value($event))"
              >
                <option value="" [selected]="toggle() === ''">{{ placeholder() }}</option>
                @if (unlisted()) {
                  <option [value]="toggle()" selected>{{ toggle() }}</option>
                }
                @for (row of rows(); track row.slug) {
                  <option
                    [value]="row.slug"
                    [selected]="row.slug === toggle()"
                    [qitsEntity]="row"
                    entityKey="slug"
                    [fieldOf]="row"
                    qitsField="slug"
                  >
                    {{ row.slug }}
                  </option>
                }
              </select>
              <select
                id="auto-start-value"
                [class]="field"
                [disabled]="off()"
                (change)="toggleValue.set(value($event) === 'true')"
              >
                <option value="true" [selected]="toggleValue()">true (on)</option>
                <option value="false" [selected]="!toggleValue()">false (off)</option>
              </select>
              <div id="auto-start-hint" class="col-span-2 text-xs">
                @if (togglesFailure(); as text) {
                  <p class="m-0 text-warning-strong" role="alert" data-toggles-failure>
                    {{ text }}
                  </p>
                } @else {
                  <p class="m-0 text-fg-muted">{{ everybodyElse }}</p>
                }
              </div>
            </div>
          }
          <p class="m-0 text-xs text-fg-muted">
            If this is the case already, the deployment starts at once. You can still approve or
            decline it yourself at any time.
          </p>
          <ng-container *ngTemplateOutlet="refusal" />
          <div class="flex flex-wrap items-center gap-2">
            <ui-action-button [action]="saving()" />
            @if (editing()) {
              <ui-action-button [action]="cancel()" />
            }
          </div>
        </form>
      } @else {
        <ng-container *ngTemplateOutlet="refusal" />
      }
    </div>

    <ng-template #refusal>
      @if (refused(); as refused) {
        <p id="auto-start-refusal" class="m-0 break-words text-danger" role="alert">
          {{ refused }}
        </p>
      }
    </ng-template>

    <ng-template #condition let-set let-end="end">
      @if (set.toggle) {
        toggle
        <a
          class="inline-block max-w-full font-mono break-words text-accent hover:underline"
          [qitsExit]="opening.toggle"
          [exitParams]="{ slug: set.toggle }"
          >{{ set.toggle }}</a
        >
        is {{ set.value }}{{ end }}
      } @else {
        release request
        @if (set.releaseRequestProjectSlug; as project) {
          <a
            class="inline-block max-w-full font-mono break-words text-accent hover:underline"
            [qitsExit]="opening.releaseRequest"
            [exitParams]="{ slug: project, requestId: counting(set) }"
            >{{ counting(set) }}</a
          >
          @if (project !== request().projectSlug) {
            in {{ project }}
          }
        } @else {
          <span class="font-mono break-words" data-unlinked>{{ counting(set) }}</span>
        }
        is FINALIZED{{ end }}
      }
    </ng-template>

    <ng-template #byline let-set>
      <p
        class="m-0 text-xs text-fg-muted"
        data-byline
        [qitsEntity]="request()"
        entityKey="id"
        [fieldOf]="request()"
        [qitsField]="marks.condition"
      >
        Set by {{ set.setBy }} · {{ instant(set.setAt) }}
      </p>
    </ng-template>
  `,
})
export class DeploymentAutoStart {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);
  private readonly region = viewChild.required<ElementRef<HTMLElement>>('region');
  private readonly first = viewChild<ElementRef<HTMLElement>>('first');
  private readonly setting = qitsMutation(SET_AUTO_RESOLVE);
  private readonly removing = qitsMutation(REMOVE_AUTO_RESOLVE);

  readonly request = input.required<DeploymentRequestDetail>();
  /** The page sends a write of its own: nothing here can be pressed. */
  readonly locked = input(false);
  /** Why the last write was not taken. The page keeps it when the request is no longer held. */
  readonly refused = model<string | null>(null);
  /** A write is on its way. */
  readonly busy = model(false);
  /** The request as a write answered it. */
  readonly changed = output<DeploymentRequestAnswer>();
  /** The request may be another than the one shown: read it again. */
  readonly stale = output<void>();

  /** Where what it waits for is shown. */
  protected readonly opening = outcomes('open-auto-resolve-condition', {
    releaseRequest: exit('projects/:slug/releases/requests/:requestId'),
    toggle: exit('toggles/:slug'),
  });

  protected readonly marks = MARKS;
  protected readonly field = FIELD;
  protected readonly instant = formatInstant;
  protected readonly value = (event: Event) =>
    (event.target as HTMLInputElement | HTMLSelectElement).value;
  protected readonly everybodyElse =
    'Rules for single users do not count here: what counts is the value everybody else gets.';

  /** What was set, if anything ever was. */
  protected readonly set = computed(() => this.request().autoResolve ?? undefined);

  private readonly held = computed(() => isHeldForApproval(this.request()));

  /** Which of the states to draw; none for one that says nothing here. */
  protected readonly shown = computed(() => {
    const state = this.set()?.state;
    if (state === 'MET') return this.held() ? undefined : state;
    return this.held() && (state === 'WAITING' || state === 'IMPOSSIBLE') ? state : undefined;
  });

  /** Change was pressed: the form is open below what is set. */
  protected readonly editing = signal(false);

  protected readonly formShown = computed(
    () => this.held() && (this.shown() !== 'WAITING' || this.editing()),
  );

  protected readonly kind = signal<Kind>('releaseRequest');
  protected readonly releaseRequest = signal('');
  protected readonly toggle = signal('');
  protected readonly toggleValue = signal(true);
  /** What the last write came to, for a screen reader. */
  protected readonly said = signal('');

  protected readonly off = computed(() => this.locked() || this.busy());

  /** The toggles are wanted: the choice was made once. */
  private readonly wanted = signal(false);
  protected readonly toggles = qitsResource(TOGGLE_LIST, () =>
    this.browser && this.wanted() ? {} : undefined,
  );
  protected readonly rows = computed((): readonly ToggleRow[] =>
    this.toggles.hasValue() ? (this.toggles.value() ?? []) : [],
  );
  /** The list does not have the chosen toggle, which stays chosen. */
  protected readonly unlisted = computed(
    () => !!this.toggle() && !this.rows().some((row) => row.slug === this.toggle()),
  );
  protected readonly placeholder = computed(() => {
    const state = loadState(this.toggles);
    if (state === 'error') return 'No list of toggles';
    return state === 'loaded' ? 'Choose a toggle' : 'Loading the toggles…';
  });
  /** Why there is no list to choose from. */
  protected readonly togglesFailure = computed(() => {
    if (this.toggles.status() !== 'error') return undefined;
    const error = this.toggles.error();
    return error instanceof QitsApiError && error.status === 403
      ? 'You may not read the toggles with this sign-in. You can still choose a release request.'
      : 'The toggles could not be read. You can still choose a release request.';
  });

  /** What the form says; undefined while something of it is missing. */
  private readonly body = computed(() => {
    if (this.kind() === 'toggle') {
      const toggle = this.toggle();
      return toggle ? { toggle, value: this.toggleValue() } : undefined;
    }
    const releaseRequest = this.releaseRequest().trim();
    return releaseRequest ? { releaseRequest } : undefined;
  });

  protected readonly saving = computed((): Action => ({
    label: 'Set automatic start',
    variant: 'muted',
    disabled: this.off() || !this.body(),
    callback: () => void this.save(),
  }));

  protected readonly cancel = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.off(),
    callback: () => {
      this.editing.set(false);
      this.refused.set(null);
      this.focus(() => this.region());
    },
  }));

  protected readonly change = computed((): Action => ({
    label: 'Change',
    variant: 'muted',
    disabled: this.off(),
    callback: () => this.edit(),
  }));

  protected readonly remove = computed((): Action => ({
    label: 'Remove',
    variant: 'muted',
    disabled: this.off(),
    callback: () =>
      void this.write(
        (id) => this.removing.run({ path: { id } }),
        'Removed: the deployment stays held and does not start by itself.',
      ),
  }));

  /** The release request that counts: the one that took the place of the one that was set. */
  protected counting(set: AutoResolve): string {
    return set.follows ?? set.releaseRequest ?? '';
  }

  protected pick(kind: Kind): void {
    this.kind.set(kind);
    this.refused.set(null);
    if (kind === 'toggle') this.wanted.set(true);
  }

  /** Opens the form with what is set. */
  private edit(): void {
    const set = this.set();
    if (!set) return;
    this.releaseRequest.set(this.counting(set));
    this.toggle.set(set.toggle ?? '');
    this.toggleValue.set(set.value ?? true);
    this.pick(set.toggle ? 'toggle' : 'releaseRequest');
    this.editing.set(true);
    this.focus(() => this.first());
  }

  protected async save(): Promise<void> {
    const body = this.body();
    if (!body) return;
    await this.write((id) => this.setting.run({ path: { id }, body }), 'Saved.');
  }

  /** Sends a write once; its answer goes to the page, a refusal stays here with what was typed. */
  private async write(
    send: (id: string) => Promise<DeploymentRequestAnswer | undefined>,
    done: string,
  ): Promise<void> {
    const id = this.request().id;
    if (!id || this.off()) return;
    this.refused.set(null);
    this.said.set('Saving…');
    this.busy.set(true);
    try {
      const answer = await send(id);
      if (answer?.deploymentRequest) this.changed.emit(answer);
      else this.stale.emit();
      this.editing.set(false);
      this.releaseRequest.set('');
      this.toggle.set('');
      this.said.set(done);
      this.focus(() => this.region());
    } catch (error) {
      const refused = refusedBy(error);
      this.said.set('');
      this.refused.set(refusalOf(refused));
      if (refused.status === 409) this.stale.emit();
      this.focus(() => this.region());
    } finally {
      this.busy.set(false);
    }
  }

  /** The pressed control went away or was off for a moment: puts the keyboard back in this part. */
  private focus(target: () => ElementRef<HTMLElement> | undefined): void {
    afterNextRender({ read: () => target()?.nativeElement.focus() }, { injector: this.injector });
  }
}

/** Why a write was refused: the service's own words, or what its status says without any. */
function refusalOf({ status, message }: Refused): string {
  if (message) return message;
  if (status === 403) return 'You may not change this with this sign-in.';
  return `Could not save this — ${describeRefusal(status, message)}.`;
}
