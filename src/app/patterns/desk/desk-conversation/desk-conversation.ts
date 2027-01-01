import { isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  PLATFORM_ID,
  signal,
  viewChild,
  type Signal,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import { AGENT_CAPABILITIES } from '$core/agent-configuration/agent-configuration.operations';
import { choicesFor, effortOptions } from '$core/agent-configuration/harness-choices';
import { harnessName } from '$core/agent-configuration/harness-names';
import { DELIVERY_DESK_PROJECT } from '$core/desk/delivery-desk';
import {
  choiceInWords,
  conversationInWords,
  DESK_CHANGE_POLL_MS,
  DESK_READ_ONLY,
  deskRefusal,
  knowsHarnesses,
  modelEffortInWords,
  nextRunsInWords,
  neverBegan,
  NOW_CUTS_OFF,
  quotaUsedUpInWords,
  requestInWords,
  whyNotUsable,
  type DeskWrite,
} from '$core/desk/desk-conversation';
import type {
  DeskConversationView,
  DeskHarnessOption,
  DeskRequest,
} from '$core/desk/desk-conversation.consumes';
import {
  DESK_CONVERSATION,
  DESK_CONVERSATION_KEEP,
  DESK_CONVERSATION_NEW,
  DESK_HARNESS_CHOOSE,
} from '$core/desk/desk.operations';
import { followChanged, readSettled } from '$core/events/live-changes';
import { pollRead } from '$core/events/poll-while';
import { followNamedAgent } from '$core/named-agents/agent-live';
import {
  DESK_AGENT,
  NAMED_AGENT_STATE_LABELS,
  NAMED_AGENT_STATE_TONES,
} from '$core/named-agents/named-agents';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { readableName, sentence, workersReadFailure } from '$core/work/workers';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

/** The path of every call: there is one desk, whichever project is named. */
const DESK = { projectId: DELIVERY_DESK_PROJECT } as const;

/**
 * The section "The desk" on the Desk page (qits-5859): which harness and conversation the platform's
 * one desk runs, its state and why it does not start; the harness of the next desk; and the change
 * to a new desk, which always begins with an empty conversation.
 *
 * - **The choice of the harness** is sent as soon as it is made, so that New desk now can never start
 *   another one than the page shows. It ends nothing, and the text says from when on it holds. One
 *   that is not signed in can be tried: qits-projects asks again and refuses with the reason.
 * - **New desk** waits until nothing is interrupted. It is not offered for a desk without a
 *   conversation, as there is none to replace. **New desk now** asks first and names what is lost. It
 *   is there in every state, also while a change waits, or begins and does not get on: it is the way
 *   back from a desk that is dead or never began. The question goes away when the desk changed
 *   under it, else it could end a new desk.
 * - **While a change waits**, the page says for what, and by whom and when it was asked for. **Keep
 *   this desk** takes it back, until the old conversation has ended.
 *
 * What New desk now cuts off stands beside the button already, before anybody presses it. For a desk
 * on Antigravity that does not get going, the page names the way back.
 *
 * Nothing here asks the desk itself: qits-projects answers, also when the desk or qits-workspaces
 * does not (`state` is null then).
 *
 * The app does not know the caller's roles: the first change that is refused with 403 takes the
 * controls away, and the section says who may change it.
 *
 * A qits-projects from before qits-5859 names no harness and knows no change at once: both are hidden
 * then, and the section says so. The rest works with it, too.
 *
 * Staleness: the desk's live stream (`followNamedAgent`) → the read, at most every 2 s. What a change
 * waits for is on no stream, so it is read every `DESK_CHANGE_POLL_MS` while one is open and the
 * page visible, and only then.
 */
@Component({
  selector: 'app-desk-conversation',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, AgentName, Chip, LoadFailure, QitsEntity, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="the-desk-heading">
      <h2 id="the-desk-heading" class="mt-0 mb-2 text-base font-semibold text-fg">The desk</h2>
      <ui-load-failure
        class="mb-2"
        [message]="failure()"
        [class.hidden]="!failure()"
        (retry)="read.reload()"
      />
      <ui-spinner class="min-h-32" [state]="state()" [class.hidden]="state() === 'error'">
        @if (desk(); as shown) {
          <div
            class="flex flex-col gap-3 rounded-md border border-line bg-surface p-3 text-sm text-fg"
            [qitsEntity]="shown"
            entityKey="sessionId"
            [entitySource]="read"
          >
            <div class="flex flex-col gap-1" tabindex="-1" #facts data-facts>
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                @if (shown.harness) {
                  <span
                    class="font-semibold"
                    [fieldOf]="shown"
                    [qitsField]="marks.harness"
                    data-harness
                    >{{ harnessName(shown.harness) }}</span
                  >
                }
                @if (modelEffortInWords(shown.model, shown.effort); as runningConfig) {
                  <span
                    class="text-fg-soft"
                    [fieldOf]="shown"
                    [qitsField]="marks.runningConfig"
                    data-running-config
                    >({{ runningConfig }})</span
                  >
                }
                @if (shown.state; as now) {
                  <ui-chip
                    [label]="stateLabels[now]"
                    [tone]="stateTones[now]"
                    [fieldOf]="shown"
                    [qitsField]="marks.state"
                    data-state
                  />
                }
              </div>
              <p
                class="m-0 wrap-anywhere text-fg-soft"
                [fieldOf]="shown"
                [qitsField]="marks.conversation"
                data-conversation
              >
                {{ conversationInWords(shown) }}
              </p>
              @if (known() && !shown.state) {
                <p
                  class="m-0 text-warning-strong"
                  [fieldOf]="shown"
                  [qitsField]="marks.state"
                  data-state-unknown
                >
                  What it does now is not known: qits-workspaces did not answer, or it has no desk.
                </p>
              }
              @if (shown.startRefusal; as why) {
                <p
                  class="m-0 wrap-anywhere text-danger-strong"
                  role="status"
                  [fieldOf]="shown"
                  [qitsField]="marks.startRefusal"
                  data-start-refusal
                >
                  It does not start: {{ sentence(why) }}
                </p>
              }
              @if (neverBegan(shown)) {
                <p class="m-0" [fieldOf]="shown" [qitsField]="marks.wayBack" data-way-back>
                  The way back: choose Claude Code, then press “New desk now”.
                </p>
              }
            </div>

            @if (shown.request; as request) {
              <div
                class="rounded-md border border-warning-line bg-warning-soft px-3 py-2"
                role="status"
                tabindex="-1"
                #waiting
                [qitsEntity]="request"
                entityKey="askedAt"
                data-request
              >
                <p
                  class="m-0 font-semibold"
                  [fieldOf]="request"
                  [qitsField]="marks.request"
                  data-request-kind
                >
                  {{ requestInWords(request) }}
                </p>
                @if (!request.ended) {
                  <p
                    class="mt-1 mb-0 wrap-anywhere"
                    [fieldOf]="request"
                    [qitsField]="marks.waitsFor"
                    data-waits-for
                  >
                    It waits for this: {{ sentence(request.waitsForText) }}
                  </p>
                }
                <p
                  class="mt-1 mb-0 text-xs wrap-anywhere text-fg-soft"
                  [fieldOf]="request"
                  [qitsField]="marks.asked"
                  data-asked
                >
                  @let actor = askedActor(request);
                  Asked for by
                  <app-agent-name
                    [name]="actor.name"
                    [agentId]="null"
                    [resolveByName]="actor.resolve"
                  />, {{ askedAt(request) }}.
                </p>
              </div>
            }

            @if (said()) {
              <p class="m-0" role="status" data-said>{{ said() }}</p>
            }
            @if (refusal()) {
              <p class="m-0 wrap-anywhere text-danger-strong" role="alert" data-refused>
                {{ refusal() }}
              </p>
            }

            @if (readOnly()) {
              <p
                class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-warning-strong"
                role="status"
                tabindex="-1"
                #readOnlyLine
                data-read-only
              >
                {{ readOnlyText }}
              </p>
            } @else if (asking()) {
              <div
                class="rounded-md border border-danger-line bg-danger-soft px-3 py-2"
                role="alertdialog"
                tabindex="-1"
                #dialog
                aria-label="Start a new desk now?"
                aria-describedby="new-desk-question"
                (keydown.escape)="close()"
                data-asking
              >
                <p class="m-0 font-semibold">Start a new desk now?</p>
                <div id="new-desk-question">
                  <p class="mt-1 mb-0">This desk ends at once. Lost is:</p>
                  <ul class="my-1 list-disc pl-5" data-lost>
                    <li>the turn that runs now, with all it has not written down,</li>
                    <li>its subagents and its commands in the background,</li>
                    <li>a half-typed prompt and an open dialog.</li>
                  </ul>
                  <p class="m-0" data-stays>
                    Its waits, its notes and everything that is open on the platform stay. Messages
                    that it has not heard go to the new desk.
                  </p>
                  <p
                    class="mt-1 mb-0"
                    [fieldOf]="shown"
                    [qitsField]="marks.nextHarness"
                    data-next-runs
                  >
                    {{ nextRunsInWords(shown) }} That cannot be taken back.
                  </p>
                </div>
                <div class="mt-3 flex flex-wrap gap-2">
                  <ui-action-button [action]="confirm()" />
                  <ui-action-button [action]="cancel()" />
                </div>
              </div>
            } @else {
              <div>
                <div class="flex flex-wrap gap-2" data-buttons>
                  @if (keepable()) {
                    <ui-action-button [action]="keep()" />
                  }
                  @if (askable()) {
                    <ui-action-button [action]="fresh()" />
                  }
                  @if (known()) {
                    <ui-action-button #forceButton [action]="ask()" />
                  }
                </div>
                <p
                  class="mt-2 mb-0 text-fg-soft"
                  [fieldOf]="shown"
                  [qitsField]="marks.hint"
                  data-buttons-hint
                >
                  {{ hint() }}
                </p>
              </div>
            }

            @if (known()) {
              <fieldset
                class="m-0 border-0 border-t border-solid border-line-subtle p-0 pt-3"
                [disabled]="readOnly() || !!busy()"
                data-harnesses
              >
                <legend class="sr-only">Harness of the next desk</legend>
                <p class="m-0 font-semibold" aria-hidden="true">Harness of the next desk</p>
                <div
                  class="mt-1 flex flex-col gap-2"
                  [fieldOf]="shown"
                  [qitsField]="marks.harnesses"
                >
                  @for (option of shown.harnesses; track option.harness) {
                    @let choices = harnessChoices(option);
                    @let modelValue = draftModel(option);
                    @let effortValue = draftEffort(option);
                    <div class="flex flex-col gap-1" [attr.data-harness-row]="option.harness">
                      <label class="flex cursor-pointer items-baseline gap-2 py-0.5">
                        <input
                          type="radio"
                          name="desk-harness"
                          class="m-0 shrink-0 translate-y-0.5"
                          [value]="option.harness"
                          [checked]="next() === option.harness"
                          (change)="choose(option)"
                        />
                        <span class="min-w-0 wrap-anywhere"
                          ><span class="font-medium">{{ option.displayName }}</span>
                          @if (whyNotUsable(option); as why) {
                            <span class="text-warning-strong"> – {{ why }}</span>
                          }
                          @if (quotaUsedUpInWords(option); as quota) {
                            <span class="text-warning-strong" data-quota-used-up>
                              – {{ quota }}</span
                            >
                          }
                        </span>
                      </label>
                      <form
                        class="flex flex-wrap items-end gap-2 pl-6"
                        (submit)="$event.preventDefault(); saveConfig(option)"
                      >
                        <label class="flex min-w-0 flex-col gap-0.5 text-xs text-fg-soft">
                          <span>Model</span>
                          <input
                            type="text"
                            class="h-7 w-44 max-w-full rounded border border-line bg-surface px-2 text-xs text-fg"
                            [attr.name]="'desk-model-' + option.harness"
                            [attr.aria-label]="option.displayName + ' model'"
                            [attr.list]="'desk-model-options-' + option.harness"
                            placeholder="Harness default"
                            autocomplete="off"
                            spellcheck="false"
                            [value]="modelValue"
                            (input)="setDraftModel(option.harness, textOfEvent($event))"
                          />
                          <datalist [id]="'desk-model-options-' + option.harness">
                            @for (model of choices.models; track model) {
                              <option [value]="model"></option>
                            }
                          </datalist>
                        </label>
                        @if (choices.effortApplies) {
                          <label class="flex min-w-0 flex-col gap-0.5 text-xs text-fg-soft">
                            <span>Effort</span>
                            <select
                              class="h-7 rounded border border-line bg-surface px-2 text-xs text-fg"
                              [attr.name]="'desk-effort-' + option.harness"
                              [attr.aria-label]="option.displayName + ' effort'"
                              [value]="effortValue"
                              (change)="setDraftEffort(option.harness, textOfEvent($event))"
                            >
                              <option value="" [selected]="effortValue === ''">
                                Harness default
                              </option>
                              @for (level of harnessEffortOptions(option); track level) {
                                <option [value]="level" [selected]="effortValue === level">
                                  {{ level }}
                                </option>
                              }
                            </select>
                          </label>
                        }
                        @if (
                          !readOnly() && (isDirty(option) || savingHarness() === option.harness)
                        ) {
                          <button
                            type="submit"
                            class="h-7 cursor-pointer rounded border border-line bg-surface-subtle px-2.5 text-xs font-medium text-fg disabled:cursor-not-allowed disabled:opacity-50"
                            [disabled]="!!busy()"
                            [attr.data-save-harness]="option.harness"
                          >
                            {{ savingHarness() === option.harness ? 'Saving…' : 'Save' }}
                          </button>
                        }
                      </form>
                    </div>
                  }
                </div>
                @if (!shown.nextHarnessChosen) {
                  <p
                    class="mt-1 mb-0 text-fg-soft"
                    [fieldOf]="shown"
                    [qitsField]="marks.nextHarness"
                    data-not-chosen
                  >
                    Nobody has chosen one, so the next desk runs the same as this one.
                  </p>
                }
                @if (shown.nextHarnessRefusal; as why) {
                  <p
                    class="mt-1 mb-0 wrap-anywhere text-warning-strong"
                    role="status"
                    [fieldOf]="shown"
                    [qitsField]="marks.nextHarnessRefusal"
                    data-next-refusal
                  >
                    No new desk can begin now, also not by itself: {{ sentence(why) }} Choose the
                    other one, or sign it in.
                  </p>
                }
                <p
                  class="mt-1 mb-0 text-xs text-fg-soft"
                  [fieldOf]="shown"
                  [qitsField]="marks.choice"
                  data-choice
                >
                  {{ choiceInWords(shown) }}
                </p>
              </fieldset>
            } @else {
              <p class="m-0 text-xs text-fg-soft" data-older>
                This version of qits-projects does not say which harness the desk runs. Choosing one
                and starting a new desk at once come with its next version.
              </p>
            }
          </div>
        }
      </ui-spinner>
    </section>
  `,
})
export class DeskConversation {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);

  private readonly facts = viewChild<ElementRef<HTMLElement>>('facts');
  private readonly waiting = viewChild<ElementRef<HTMLElement>>('waiting');
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  private readonly readOnlyLine = viewChild<ElementRef<HTMLElement>>('readOnlyLine');
  private readonly forceButton = viewChild('forceButton', { read: ElementRef });

  /** The desk's live stream, which tells its state. */
  private readonly live = followNamedAgent(() => (this.browser ? DESK_AGENT : undefined));

  /** In the browser only: the server render holds no token. */
  protected readonly read = qitsResource(
    readSettled(DESK_CONVERSATION, () => this.live()),
    () => (this.browser ? { path: DESK } : undefined),
    { showsReloadError: true },
  );

  protected readonly desk = computed(() => (this.read.hasValue() ? this.read.value() : undefined));
  protected readonly state = computed(() => loadState(this.read));
  /** Why the last read failed, the first or a later one; empty when it did not. */
  protected readonly failure = computed(() => {
    if (this.read.status() === 'error') return workersReadFailure('The desk', this.read.error());
    const again = this.read.reloadError();
    return again === undefined
      ? ''
      : `${workersReadFailure('The desk', again)} What you see is from before.`;
  });

  /** The service names harnesses and can start a new desk at once. */
  protected readonly known = computed(() => {
    const desk = this.desk();
    return !!desk && knowsHarnesses(desk);
  });

  /** What the harnesses reported, for per-harness model suggestions and effort levels. */
  protected readonly capabilities = qitsResource(AGENT_CAPABILITIES, () =>
    this.browser && this.known() ? {} : undefined,
  );
  private readonly catalogue = computed(() =>
    this.capabilities.hasValue() ? this.capabilities.value() : undefined,
  );

  protected readonly marks = {
    harness: { derived: ['harness'] },
    runningConfig: { derived: ['model', 'effort'] },
    state: { derived: ['state'] },
    conversation: { derived: ['sessionId', 'since', 'request'] },
    startRefusal: { derived: ['startRefusal'] },
    request: { derived: ['forced', 'ended'] },
    waitsFor: { derived: ['waitsForText'] },
    asked: { derived: ['askedAt', 'askedBy'] },
    harnesses: { derived: ['harnesses', 'nextHarness'] },
    nextHarness: { derived: ['nextHarness', 'nextModel', 'nextEffort', 'nextHarnessChosen'] },
    nextHarnessRefusal: { derived: ['nextHarnessRefusal'] },
    wayBack: { derived: ['harness', 'state', 'startRefusal'] },
    hint: { derived: ['sessionId', 'request', 'harnesses'] },
    choice: { derived: ['newConversationEvery', 'nextDueAt', 'request'] },
  } as const;
  protected readonly harnessName = harnessName;
  protected readonly sentence = sentence;
  protected readonly conversationInWords = conversationInWords;
  protected readonly modelEffortInWords = modelEffortInWords;
  protected readonly neverBegan = neverBegan;
  protected readonly requestInWords = requestInWords;
  protected readonly askedAt = (request: DeskRequest) => utcMinute(request.askedAt);
  protected readonly nextRunsInWords = nextRunsInWords;
  protected readonly choiceInWords = choiceInWords;
  protected readonly whyNotUsable = whyNotUsable;
  protected readonly quotaUsedUpInWords = quotaUsedUpInWords;
  protected readonly stateLabels = NAMED_AGENT_STATE_LABELS;
  protected readonly stateTones = NAMED_AGENT_STATE_TONES;
  protected readonly readOnlyText = DESK_READ_ONLY;

  private readonly choosing = qitsMutation(DESK_HARNESS_CHOOSE, { offline: 'online-only' });
  private readonly starting = qitsMutation(DESK_CONVERSATION_NEW, { offline: 'online-only' });
  private readonly keeping = qitsMutation(DESK_CONVERSATION_KEEP, { offline: 'online-only' });

  /** A change was refused for the caller's role. */
  protected readonly readOnly = signal(false);
  /** The write on its way. */
  protected readonly busy = signal<DeskWrite | null>(null);
  protected readonly refusal = signal('');
  protected readonly said = signal('');

  /** The harness that is being chosen, until the service answers. */
  private readonly picked = signal<string | null>(null);
  protected readonly next = computed(() => this.picked() ?? this.desk()?.nextHarness);

  /** Unsaved per-harness model/effort edits, keyed by harness code. */
  private readonly drafts = signal<
    Readonly<Record<string, { readonly model?: string; readonly effort?: string }>>
  >({});
  /** The harness whose model/effort save is in flight. */
  protected readonly savingHarness = signal<string | null>(null);
  private pendingConfig: {
    readonly harness: DeskHarnessOption['harness'];
    readonly displayName: string;
    readonly model: string;
    readonly effort: string;
  } | null = null;

  /** The desk that the open question is about; null while nothing is asked. */
  private readonly asked = signal<string | null>(null);
  protected readonly asking = computed(() => {
    const desk = this.desk();
    return !!desk && this.asked() === identity(desk);
  });

  protected readonly keepable = computed(() => {
    const request = this.desk()?.request;
    return !!request && !request.ended;
  });
  /** There is a conversation to replace, and nobody has asked for that yet. */
  protected readonly askable = computed(() => {
    const desk = this.desk();
    return !!desk?.sessionId && !desk.request;
  });

  protected readonly hint = computed(() => {
    const desk = this.desk();
    const now = this.known() ? NOW_CUTS_OFF : '';
    if (desk?.request) return now;
    if (!desk?.sessionId) {
      return this.known()
        ? `There is no conversation to replace. ${now}`
        : 'There is no conversation to replace.';
    }
    return `“New desk” waits until nothing is interrupted. ${now}`.trim();
  });

  protected readonly fresh = computed((): Action => ({
    label: this.busy() === 'new' ? 'Sending…' : 'New desk',
    variant: 'muted',
    disabled: !!this.busy(),
    callback: () => void this.send('new'),
  }));

  protected readonly ask = computed((): Action => ({
    label: 'New desk now',
    variant: 'muted',
    disabled: !!this.busy(),
    callback: () => this.open(),
  }));

  protected readonly keep = computed((): Action => ({
    label: this.busy() === 'keep' ? 'Sending…' : 'Keep this desk',
    variant: 'muted',
    disabled: !!this.busy(),
    callback: () => void this.send('keep'),
  }));

  protected readonly confirm = computed((): Action => ({
    label: this.busy() ? 'Sending…' : 'End it and start a new one',
    variant: 'danger',
    disabled: !!this.busy(),
    callback: () => void this.send('force'),
  }));

  protected readonly cancel = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: !!this.busy(),
    callback: () => this.close(),
  }));

  constructor() {
    followChanged(this.live, this.read);
    pollRead([this.read], DESK_CHANGE_POLL_MS, () => !!this.desk()?.request);
    // A question about a desk that is gone does not come back.
    effect(() => {
      if (this.asked() === null || this.asking() || this.busy()) return;
      this.asked.set(null);
      this.said.set('The desk has changed meanwhile, so nothing was sent.');
      this.focus(this.facts);
    });
  }

  protected askedActor(request: DeskRequest): {
    readonly name: string;
    readonly resolve: boolean;
  } {
    return {
      name: readableName(request.askedBy),
      resolve: !request.askedBy.startsWith('tok-'),
    };
  }

  protected choose({ harness }: DeskHarnessOption): void {
    this.picked.set(harness);
    void this.send('choose');
  }

  protected draftModel(option: DeskHarnessOption): string {
    return this.drafts()[option.harness]?.model ?? option.model ?? '';
  }

  protected draftEffort(option: DeskHarnessOption): string {
    return this.drafts()[option.harness]?.effort ?? option.effort ?? '';
  }

  protected setDraftModel(harness: string, model: string): void {
    this.drafts.update((all) => ({ ...all, [harness]: { ...all[harness], model } }));
  }

  protected setDraftEffort(harness: string, effort: string): void {
    this.drafts.update((all) => ({ ...all, [harness]: { ...all[harness], effort } }));
  }

  protected isDirty(option: DeskHarnessOption): boolean {
    return (
      this.draftModel(option).trim() !== (option.model ?? '').trim() ||
      this.draftEffort(option).trim() !== (option.effort ?? '').trim()
    );
  }

  protected harnessChoices(option: DeskHarnessOption) {
    return choicesFor(this.catalogue(), option.harness, this.draftModel(option));
  }

  protected harnessEffortOptions(option: DeskHarnessOption): readonly string[] {
    return effortOptions(this.harnessChoices(option), this.draftEffort(option));
  }

  protected textOfEvent(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected saveConfig(option: DeskHarnessOption): void {
    const choices = this.harnessChoices(option);
    this.pendingConfig = {
      harness: option.harness,
      displayName: option.displayName,
      model: this.draftModel(option).trim(),
      effort: choices.effortApplies ? this.draftEffort(option).trim() : '',
    };
    this.savingHarness.set(option.harness);
    void this.send('configure');
  }

  private open(): void {
    const desk = this.desk();
    if (!desk) return;
    this.refusal.set('');
    this.said.set('');
    this.asked.set(identity(desk));
    this.focus(this.dialog);
  }

  /** Leaves the desk alone, and goes back to the button that asked. */
  protected close(): void {
    if (this.busy()) return;
    this.asked.set(null);
    afterNextRender(
      () => (this.forceButton()?.nativeElement as HTMLElement).querySelector('button')?.focus(),
      { injector: this.injector },
    );
  }

  private async send(write: DeskWrite): Promise<void> {
    if (this.busy()) return;
    this.busy.set(write);
    this.refusal.set('');
    this.said.set('');
    try {
      const desk = await this.run(write);
      if (desk) this.read.set(desk);
      this.asked.set(null);
      if (write === 'keep' && !desk?.request) this.said.set('This desk stays.');
      if (write === 'configure' && this.pendingConfig) {
        const { harness, displayName } = this.pendingConfig;
        this.drafts.update((all) => {
          const rest = { ...all };
          delete rest[harness];
          return rest;
        });
        this.said.set(`Saved ${displayName} settings.`);
      }
      // The pressed button is gone; a radio or inline save keeps focus.
      if (write !== 'choose' && write !== 'configure') {
        this.focus(desk?.request ? this.waiting : this.facts);
      }
    } catch (failure) {
      const refused = deskRefusal(write, failure);
      if (refused.forbidden) {
        this.asked.set(null);
        this.readOnly.set(true);
        this.focus(this.readOnlyLine);
      } else {
        this.refusal.set(refused.text);
        if (write === 'force') this.focus(this.dialog);
      }
      this.read.reload();
    } finally {
      this.picked.set(null);
      this.savingHarness.set(null);
      this.pendingConfig = null;
      this.busy.set(null);
    }
  }

  private run(write: DeskWrite): Promise<DeskConversationView | undefined> {
    switch (write) {
      case 'choose':
        return this.choosing.run({
          path: DESK,
          body: { harness: this.picked() as DeskHarnessOption['harness'] },
        });
      case 'configure':
        return this.choosing.run({
          path: DESK,
          body: {
            harness: this.pendingConfig!.harness,
            model: this.pendingConfig!.model,
            effort: this.pendingConfig!.effort,
            keepHarness: true,
          },
        });
      case 'keep':
        return this.keeping.run({ path: DESK });
      case 'new':
        return this.starting.run({ path: DESK });
      case 'force':
        return this.starting.run({ path: DESK, body: { force: true } });
    }
  }

  private focus(target: Signal<ElementRef<HTMLElement> | undefined>): void {
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
  }
}

/** What tells one desk from the next: its conversation, and whether that has ended. */
function identity({ sessionId, request }: DeskConversationView): string {
  return `${sessionId ?? ''} ${request?.ended ?? false}`;
}
