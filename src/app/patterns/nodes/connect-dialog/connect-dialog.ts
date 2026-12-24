import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import { canBeCalled } from '$core/nodes/node-links';
import { NodeNetwork } from '$core/nodes/node-network';
import { portOf } from '$core/nodes/node-settings';
import { DIRECT_FORBIDDEN, nodesRefusal } from '$core/nodes/nodes-refusals';
import type { DirectEntry, NodeEntry } from '$core/nodes/nodes.consumes';
import { DIRECT_PUT } from '$core/nodes/nodes.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/** What the dialog starts from: the pair drawn or chosen, and its direct connection, if any. */
export interface ConnectRequest {
  readonly from: string;
  readonly to: string;
  readonly direct: DirectEntry | null;
}

const FIELD =
  'h-9 w-full min-w-0 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg';

/** An address's kind, in words. */
const KINDS = { lan: 'local network', public: 'public', other: 'other' } as const;

const valueOf = (event: Event) => (event.target as HTMLInputElement | HTMLSelectElement).value;

/**
 * Defines that one node calls another directly (qits-5015): which of the two calls, one of the
 * addresses the other reported, and the port. A pair has one direct connection, so saving replaces
 * the pair's earlier one, whichever way it went.
 *
 * A native `<dialog>`: it keeps the focus, and Escape closes it. The page removes it on `closed`.
 */
@Component({
  selector: 'app-connect-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, QitsEntity, QitsField],
  template: `
    <dialog
      #dialog
      class="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 text-fg shadow-lg backdrop:bg-shadow"
      aria-labelledby="connect-title"
      (close)="closed.emit()"
    >
      <h2 id="connect-title" class="m-0 mb-1 text-lg font-semibold">Connect directly</h2>
      <p class="mt-0 mb-4 text-sm text-fg-soft">
        One node calls the other. It is enough that this one direction works: traffic then flows
        both ways. While it does not work, the two go through a gateway.
      </p>
      <form class="grid gap-3" (submit)="$event.preventDefault(); save()">
        <label class="grid gap-1 text-sm text-fg-soft">
          This node calls
          <select [class]="field" name="from" (change)="chooseFrom(value($event))">
            @for (node of nodes(); track node.target) {
              <option
                [value]="node.target"
                [selected]="node.target === from()"
                [qitsEntity]="node"
                entityKey="target"
                [fieldOf]="node"
                qitsField="target"
              >
                {{ node.target }}
              </option>
            }
          </select>
        </label>
        <label class="grid gap-1 text-sm text-fg-soft">
          this node
          <select [class]="field" name="to" (change)="to.set(value($event))">
            @for (node of callees(); track node.target) {
              <option
                [value]="node.target"
                [selected]="node.target === to()"
                [qitsEntity]="node"
                entityKey="target"
                [fieldOf]="node"
                qitsField="target"
              >
                {{ node.target }}
              </option>
            }
          </select>
        </label>
        @if (callee(); as node) {
          @if (reported().length > 0 || unreported()) {
            <div
              class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]"
              [qitsEntity]="node"
              entityKey="target"
            >
              <label class="grid min-w-0 gap-1 text-sm text-fg-soft">
                at the address
                <select [class]="field" name="address" (change)="address.set(value($event))">
                  @for (from of reported(); track from.address) {
                    <option
                      [value]="from.address"
                      [selected]="from.address === address()"
                      [qitsEntity]="from"
                      entityKey="address"
                      [fieldOf]="from"
                      [qitsField]="{ derived: ['address', 'interface', 'kind'] }"
                    >
                      {{ from.address }} ({{ from.interface }}, {{ kinds[from.kind] }})
                    </option>
                  }
                  @if (unreported(); as used) {
                    <option
                      [value]="used"
                      [selected]="used === address()"
                      [qitsField]="{ derived: ['report'] }"
                      [fieldOf]="node"
                    >
                      {{ used }} (in use, not reported)
                    </option>
                  }
                </select>
              </label>
              <label class="grid gap-1 text-sm text-fg-soft">
                Port
                <input
                  [class]="field"
                  name="port"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  [value]="port()"
                  [placeholder]="node.report?.port ?? ''"
                  (input)="port.set(value($event))"
                />
              </label>
            </div>
            <p class="m-0 text-xs text-fg-muted">
              Without a port it is the one the node reports, also when that changes. Give one when
              the node is reached at another, such as a port that a container publishes.
            </p>
          }
          @if (hint(); as text) {
            <p
              class="m-0 text-sm text-warning-strong"
              data-hint
              [qitsEntity]="node"
              entityKey="target"
              [fieldOf]="node"
              [qitsField]="{ derived: ['report'] }"
            >
              {{ text }}
            </p>
          }
        }
        @if (refusal(); as text) {
          <p class="m-0 text-sm text-danger" role="alert">{{ text }}</p>
        }
        <div class="mt-1 flex flex-wrap justify-end gap-2">
          <ui-action-button [action]="cancel" />
          <ui-action-button [action]="saving()" />
        </div>
      </form>
    </dialog>
  `,
})
export class ConnectDialog {
  /** The nodes that joined. */
  readonly nodes = input.required<readonly NodeEntry[]>();
  readonly request = input.required<ConnectRequest>();
  readonly closed = output<void>();

  private readonly network = inject(NodeNetwork);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly field = FIELD;
  protected readonly value = valueOf;
  protected readonly kinds = KINDS;

  protected readonly from = linkedSignal(() => this.request().from);
  protected readonly callees = computed(() =>
    this.nodes().filter((node) => node.target !== this.from()),
  );
  protected readonly to = linkedSignal(() => this.request().to);
  protected readonly callee = computed(() =>
    this.callees().find((node) => node.target === this.to()),
  );

  /** The pair's direct connection, while the dialog shows the way it goes. */
  private readonly current = computed(() => {
    const { direct } = this.request();
    return direct?.caller.target === this.from() && direct.callee.target === this.to()
      ? direct
      : null;
  });

  /** The addresses the called node reported. */
  protected readonly reported = computed(() => {
    const node = this.callee();
    return node?.report && canBeCalled(node) ? node.report.addresses : [];
  });
  /** The address in use when the node does not report it, or null. */
  protected readonly unreported = computed(() => {
    const used = this.current()?.address;
    return used && !this.reported().some(({ address }) => address === used) ? used : null;
  });
  /** The chosen address. The nodes read again keep it while the called node still reports it. */
  protected readonly address = linkedSignal<{ pair: string; offered: readonly string[] }, string>({
    source: () => {
      const reported = this.reported().map(({ address }) => address);
      const used = this.current()?.address;
      return {
        pair: `${this.from()} ${this.to()}`,
        offered: used ? [used, ...reported] : reported,
      };
    },
    computation: ({ pair, offered }, previous) =>
      previous?.source.pair === pair && offered.includes(previous.value)
        ? previous.value
        : (offered[0] ?? ''),
  });
  protected readonly port = linkedSignal(() => String(this.current()?.port ?? ''));

  /** Why the chosen node cannot be called, or null. */
  protected readonly hint = computed(() => {
    const node = this.callee();
    if (!node || this.address()) return null;
    if (node.report?.wsl2Nat) {
      return 'This node runs in WSL2 behind its host, so nobody can call it. It can call others: swap the two.';
    }
    return 'This node has not reported an address yet.';
  });

  private readonly defining = qitsMutation(DIRECT_PUT);
  private readonly pending = signal(false);
  protected readonly refusal = signal<string | null>(null);

  protected readonly cancel: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.close(),
  };
  protected readonly saving = computed((): Action => ({
    label: this.pending() ? 'Connecting…' : 'Connect',
    variant: 'success',
    disabled: this.pending(),
    callback: () => void this.save(),
  }));

  constructor() {
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      // Without `showModal` (jsdom) the attribute shows it.
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });
  }

  /** Choosing the called node as the caller swaps the two. */
  protected chooseFrom(name: string): void {
    if (name === this.to()) this.to.set(this.from());
    this.from.set(name);
  }

  private close(): void {
    const dialog = this.dialog().nativeElement;
    if (typeof dialog.close === 'function') dialog.close();
    else this.closed.emit();
  }

  protected async save(): Promise<void> {
    const typed = this.port().trim();
    const port = typed ? portOf(typed) : undefined;
    if (this.pending()) return;
    if (!this.callee() || !this.address()) {
      this.refusal.set('Choose a node that can be called.');
      return;
    }
    if (port === null) {
      this.refusal.set('The port is a number from 1 to 65535.');
      return;
    }
    this.refusal.set(null);
    this.pending.set(true);
    try {
      await this.defining.run({
        path: { caller: this.from(), callee: this.to() },
        body: { address: this.address(), ...(port === undefined ? {} : { port }) },
      });
      this.network.reload();
      this.close();
    } catch (error) {
      this.refusal.set(nodesRefusal(error, DIRECT_FORBIDDEN));
    } finally {
      this.pending.set(false);
    }
  }
}
