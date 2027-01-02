import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  stay,
} from '@qits/angular';
import { QitsTerminalScreen } from '@qits/angular/terminal';
import { nodeTerminalSocketUrl } from '$core/nodes/node-terminal-socket-url';
import { TERMINAL_FORBIDDEN } from '$core/nodes/nodes-refusals';
import type { NodeTerminal } from '$core/nodes/nodes.consumes';
import { CLOSE_NODE_TERMINAL, NODE_TERMINAL } from '$core/nodes/nodes.operations';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { WEB_SOCKET } from '$core/platform/web-socket';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { isMissing } from '$core/resources/resource-family';
import {
  EMPTY_TERMINAL_FRAMES,
  TERMINAL_SCREEN_CLASS,
  TerminalSocket,
  type TerminalLink,
} from '$core/workspaces/terminal-socket';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** What the status line says about the socket. */
const LINK_LABELS: Readonly<Record<TerminalLink, string>> = {
  connecting: 'Attaching…',
  open: 'Attached. Click the terminal and type: input goes straight to the node.',
  reconnecting: 'Closed. Attaching again…',
  disconnected: 'This terminal is no longer running.',
  lost: 'Closed: could not attach.',
};

/** Shortens a Docker container id to 12 characters. */
export function shortId(id: string): string {
  return id.replace(/^sha256:/, '').slice(0, 12);
}

/** The heading of a node terminal: `<shell> in <container>` for EXEC, `glances on <node>` for GLANCES. */
export function nodeTerminalTitle(terminal: NodeTerminal | undefined): string {
  if (!terminal) return 'Terminal';
  if (terminal.kind === 'GLANCES') return `glances on ${terminal.node}`;
  return `${terminal.shell ?? ''} in ${terminal.container?.name ?? ''}`;
}

/**
 * One of nodes-control's live terminals (qits-5352, nodes-20), at `/nodes/-/terminals/<terminal>`:
 * an interactive shell inside a platform container (`EXEC`) or a machine load view (`GLANCES`),
 * carried through the node's agent over `nodeTerminalSocketUrl`.
 *
 * Leaving the page only detaches; Terminate calls `CLOSE_NODE_TERMINAL` (`DELETE`) and navigates
 * back to `/nodes/-/services/:service` when opened from a service (`?service=`), otherwise
 * `/nodes/:node` (from `terminal.node` or `?node=`), falling back to `/nodes`.
 *
 * Staleness (qits-1270): no `refreshOn`. No event names a terminal; the metadata is read once and
 * the WebSocket is the live part.
 */
@Component({
  selector: 'app-node-terminal-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsExit,
    QitsField,
    Spinner,
    QitsTerminalScreen,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout [actions]="actions()">
        <div slot="header" class="min-w-0">
          @if (terminal(); as shown) {
            <div [qitsEntity]="shown" entityKey="id" data-terminal>
              <h1 class="m-0 text-3xl leading-[1.1] font-bold break-all">
                @if (shown.kind === 'GLANCES') {
                  <span [fieldOf]="shown" [qitsField]="marks.glances"
                    >glances on {{ shown.node }}</span
                  >
                } @else {
                  <span [fieldOf]="shown" qitsField="shell">{{ shown.shell }}</span> in
                  <span [fieldOf]="shown" qitsField="container.name">{{
                    shown.container?.name
                  }}</span>
                }
              </h1>
              <p class="m-0 mt-1 font-mono text-xs text-fg-muted" data-lede>
                <span [fieldOf]="shown" qitsField="node" data-node>{{ shown.node }}</span>
                @if (shown.container?.id; as containerId) {
                  ·
                  <span
                    [attr.title]="containerId"
                    [fieldOf]="shown"
                    [qitsField]="marks.containerId"
                    data-container-id
                    >{{ shortId(containerId) }}</span
                  >
                }
                ·
                <span [fieldOf]="shown" qitsField="createdBy" data-created-by
                  >opened by {{ shown.createdBy }}</span
                >
                ·
                <span
                  [attr.title]="instant(shown.createdAt)"
                  [fieldOf]="shown"
                  [qitsField]="marks.createdAt"
                  data-created
                  >{{ ago(shown.createdAt) }}</span
                >
              </p>
            </div>
          } @else {
            <h1 class="m-0 text-3xl leading-[1.1] font-bold">Terminal</h1>
          }
        </div>

        <p class="mt-0 mb-3 text-sm">
          @if (service(); as serviceId) {
            <a
              class="font-semibold text-accent no-underline hover:underline"
              [qitsExit]="leaving.service"
              [exitParams]="{ service: serviceId }"
              [exitCurrent]="null"
              data-back
              ><span aria-hidden="true">← </span>Back to the service</a
            >
          } @else if (backNode(); as nodeName) {
            <a
              class="font-semibold text-accent no-underline hover:underline"
              [qitsExit]="leaving.node"
              [exitParams]="{ node: nodeName }"
              [exitCurrent]="null"
              data-back
              ><span aria-hidden="true">← </span>Back to the node</a
            >
          } @else {
            <a
              class="font-semibold text-accent no-underline hover:underline"
              [qitsExit]="leaving.nodes"
              [exitCurrent]="null"
              data-back
              ><span aria-hidden="true">← </span>Back to the nodes</a
            >
          }
        </p>

        @if (endFailed()) {
          <p
            role="alert"
            class="mt-0 mb-3 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            data-end-failed
          >
            The terminal could not be ended right now.
          </p>
        }

        @if (gone()) {
          <p
            role="status"
            class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            data-gone
          >
            This terminal is no longer running. A terminal ends shortly after its last viewer
            leaves, or when the node’s agent reconnects.
          </p>
        } @else if (refusal()) {
          <p
            role="alert"
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            data-forbidden
          >
            {{ forbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The terminal cannot be read right now."
            [class.hidden]="state() !== 'error'"
            (retry)="read.reload()"
          />
          <ui-spinner [state]="state()" class="min-h-48" [class.hidden]="state() === 'error'">
            @if (terminal(); as shown) {
              <section
                class="flex flex-col gap-2 text-sm"
                aria-label="Terminal"
                [qitsEntity]="shown"
                entityKey="id"
              >
                <p
                  class="m-0 flex items-center gap-3"
                  [class.text-fg-soft]="link() === 'open' || link() === 'connecting'"
                  [class.text-danger]="link() !== 'open' && link() !== 'connecting'"
                  role="status"
                  data-link
                >
                  {{ linkLabel() }}
                  @if (link() === 'lost') {
                    <button
                      type="button"
                      class="cursor-pointer border-0 bg-transparent p-0 text-sm text-accent underline"
                      (click)="rearm()"
                    >
                      Try to attach again
                    </button>
                  }
                </p>
                <qits-terminal-screen
                  [frames]="frames()"
                  [attached]="link() === 'open'"
                  [screenClass]="terminalScreenClass"
                  [label]="title()"
                  [fieldOf]="shown"
                  [qitsField]="marks.title"
                  (data)="socket()?.send($event)"
                  (resized)="socket()?.resize($event.cols, $event.rows)"
                />
              </section>
            }
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class NodeTerminalPage {
  private readonly route = inject(ActivatedRoute);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly origins = inject(PlatformOrigins);
  private readonly openSocket = inject(WEB_SOCKET);
  private readonly document = inject(DOCUMENT);

  protected readonly leaving = outcomes('leave-node-terminal', {
    service: exit('nodes/-/services/:service'),
    node: exit('nodes/:node'),
    nodes: exit('nodes'),
  });

  protected readonly terminating = outcomes('terminate-node-terminal', {
    service: exit('nodes/-/services/:service'),
    node: exit('nodes/:node'),
    refused: stay(),
  });

  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly id = computed(() => this.params().get('terminal') ?? '');
  protected readonly service = computed(() => this.query().get('service') || null);
  private readonly queryNode = computed(() => this.query().get('node') || null);

  protected readonly read = qitsResource(NODE_TERMINAL, () => {
    const terminal = this.id();
    return this.browser && terminal ? { path: { terminal } } : undefined;
  });

  private readonly closing = qitsMutation(CLOSE_NODE_TERMINAL);

  protected readonly terminal = computed((): NodeTerminal | undefined =>
    this.read.hasValue() ? this.read.value() : undefined,
  );
  protected readonly backNode = computed(() => this.terminal()?.node || this.queryNode());
  protected readonly title = computed(() => nodeTerminalTitle(this.terminal()));
  protected readonly gone = computed(() => isMissing(this.read));
  protected readonly refusal = computed(() => {
    if (this.read.status() !== 'error') return false;
    const error = this.read.error();
    return error instanceof QitsApiError && error.status === 403;
  });
  protected readonly state = computed((): LoadState => loadState(this.read));

  protected readonly socket = signal<TerminalSocket | null>(null);
  protected readonly frames = computed(() => this.socket()?.frames() ?? EMPTY_TERMINAL_FRAMES);
  protected readonly link = computed<TerminalLink>(() => this.socket()?.status() ?? 'connecting');
  protected readonly linkLabel = computed(() => LINK_LABELS[this.link()]);

  private readonly ending = signal(false);
  protected readonly endFailed = signal(false);

  protected readonly actions = computed((): readonly Action[] =>
    this.terminal()
      ? [
          {
            label: 'Terminate',
            variant: 'muted',
            disabled: this.ending() || this.link() === 'disconnected',
            outcomes: [
              this.service() ? this.terminating.service : this.terminating.node,
              this.terminating.refused,
            ],
            callback: () => void this.terminate(),
          },
        ]
      : [],
  );

  protected readonly forbiddenText = TERMINAL_FORBIDDEN;
  protected readonly terminalScreenClass = TERMINAL_SCREEN_CLASS;
  protected readonly marks = MARKS;
  protected readonly shortId = shortId;
  protected readonly instant = formatInstant;

  private socketFor: string | null = null;

  constructor() {
    if (!this.browser) return;
    effect(() => {
      const id = this.terminal()?.id ?? null;
      untracked(() => this.attach(id));
    });
    inject(DestroyRef).onDestroy(() => this.detach());
  }

  protected ago(iso: string | undefined): string {
    return formatRelativeTime(iso);
  }

  protected rearm(): void {
    this.socket()?.rearm();
  }

  protected async terminate(): Promise<void> {
    const terminal = this.id();
    if (!terminal || this.ending()) return;
    this.ending.set(true);
    this.endFailed.set(false);
    const ended = await this.closing.run({ path: { terminal } }).then(
      () => true,
      (error: unknown) => error instanceof QitsApiError && error.status === 404,
    );
    this.ending.set(false);
    if (!ended) {
      this.terminating.refused.reach();
      this.endFailed.set(true);
      return;
    }
    this.detach();
    const service = this.service();
    if (service) {
      void this.terminating.service.go({ service });
      return;
    }
    const node = this.backNode();
    if (node) {
      void this.terminating.node.go({ node });
    }
  }

  private attach(id: string | null): void {
    if (id === this.socketFor) return;
    this.detach();
    if (!id) return;
    const socket = new TerminalSocket(
      nodeTerminalSocketUrl(this.origins.api('nodes'), id),
      this.openSocket,
      this.document,
    );
    this.socketFor = id;
    this.socket.set(socket);
    socket.connect();
  }

  private detach(): void {
    this.socket()?.close();
    this.socket.set(null);
    this.socketFor = null;
  }
}

const MARKS = {
  title: { derived: ['kind', 'node', 'shell', 'container.name'] },
  glances: { derived: ['kind', 'node'] },
  containerId: { derived: ['container.id'] },
  createdAt: { derived: ['createdAt'] },
} as const;
