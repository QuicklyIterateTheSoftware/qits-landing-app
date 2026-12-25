import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { QitsEntity, QitsField, type QitsResourceRef } from '@qits/angular';
import type { PublicEdge, PublicPath } from '$core/deployments/deployments.consumes';
import {
  byHost,
  differences,
  edgeStatement,
  PATH_TONES,
  pathBox,
  pathKey,
  pathSentence,
  pathState,
} from '$core/deployments/public-edge';
import { PublicPathRow } from '$patterns/public/public-path/public-path';
import { Chip } from '$ui/components/chip/chip';

/**
 * What the platform's public ingress, the edge, serves (qits-5261): what it said of itself and when,
 * then the paths where it does other than what is declared and deployed, those that are down first,
 * then every path by its public host (`app-public-path`). `known` is false while the edge's state is
 * not known: then there are no differences to name.
 */
@Component({
  selector: 'app-public-edge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, PublicPathRow, QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    @let shown = edge();
    @let said = statementOf(shown);
    <section
      class="mb-6 rounded-md border px-3 py-2 text-sm"
      [class]="
        said.ok
          ? 'border-line bg-surface text-fg-soft'
          : 'border-warning-line bg-warning-soft text-fg'
      "
      aria-labelledby="edge-heading"
      data-edge
      [qitsEntity]="shown"
      entityKey="state"
      [entitySource]="source()"
    >
      <h2
        id="edge-heading"
        class="m-0 text-sm font-semibold text-fg"
        [fieldOf]="shown"
        [qitsField]="{ derived: ['state'] }"
      >
        {{ said.title }}
      </h2>
      <p
        class="mt-1 mb-0 max-w-[60rem] break-words"
        [fieldOf]="shown"
        [qitsField]="{ derived: ['state', 'askedAt', 'edgeStartedAt', 'port'] }"
      >
        {{ said.text }}
      </p>
    </section>

    @if (differing().length > 0) {
      <section class="mb-6" aria-labelledby="differences-heading" data-differences>
        <h2 id="differences-heading" class="m-0 mb-1 text-base font-semibold">Differences</h2>
        <p class="mt-0 mb-2 text-sm text-fg-soft">
          Where the edge does other than what is declared and deployed.
        </p>
        <ul class="m-0 grid list-none gap-2 p-0">
          @for (path of differing(); track key(path)) {
            <li
              class="min-w-0 rounded-md border bg-surface px-3 py-2 text-sm"
              [class]="box(stateOf(path))"
              [qitsEntity]="path"
              entityKey="url"
              [entitySource]="source()"
            >
              <p class="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                <span class="min-w-0 break-all" [fieldOf]="path" qitsField="url">{{
                  path.url
                }}</span>
                <span class="font-normal text-fg-soft" [fieldOf]="path" qitsField="application">{{
                  path.application
                }}</span>
                <ui-chip
                  [label]="stateOf(path)"
                  [tone]="tones[stateOf(path)]"
                  [fieldOf]="path"
                  [qitsField]="{ derived: ['live', 'difference', 'refused'] }"
                />
              </p>
              <p
                class="mt-1 mb-0 break-words text-fg-soft"
                [fieldOf]="path"
                [qitsField]="{
                  derived: ['live', 'liveSince', 'difference', 'differenceSince', 'refusedBy'],
                }"
              >
                {{ sentenceOf(path) }}
              </p>
            </li>
          }
        </ul>
      </section>
    }

    @for (host of hosts(); track host.host) {
      <section class="mb-6" [attr.aria-label]="host.host" [attr.data-host]="host.host">
        <h2
          class="m-0 mb-2 text-base font-semibold break-all"
          [qitsEntity]="host.paths[0]"
          entityKey="url"
          [entitySource]="source()"
          [fieldOf]="host.paths[0]"
          qitsField="host"
        >
          {{ host.host }}
        </h2>
        <ul class="m-0 grid list-none gap-2 p-0" [attr.aria-label]="'Paths of ' + host.host">
          @for (path of host.paths; track key(path)) {
            <li
              app-public-path
              [path]="path"
              [known]="known()"
              [source]="source()"
              (changed)="changed.emit()"
            ></li>
          }
        </ul>
      </section>
    } @empty {
      <p class="m-0 text-sm text-fg-muted">
        No path to show: no deployed release declares one, and the edge has reported none.
      </p>
    }
  `,
})
export class PublicEdgeView {
  readonly edge = input.required<PublicEdge>();
  /** Whether the edge's own state is known now. */
  readonly known = input.required<boolean>();
  /** The read the answer is from, for the data marks. */
  readonly source = input.required<Pick<QitsResourceRef<unknown>, 'operation'>>();
  /** A path was refused or opened again, or that failed. */
  readonly changed = output<void>();

  private readonly paths = computed(() => this.edge().paths ?? []);
  protected readonly hosts = computed(() => byHost(this.paths()));
  protected readonly differing = computed(() => differences(this.paths(), this.known()));

  protected readonly tones = PATH_TONES;
  protected readonly box = pathBox;
  protected readonly key = pathKey;
  protected readonly statementOf = edgeStatement;
  protected readonly stateOf = (path: PublicPath) => pathState(path, this.known());
  protected readonly sentenceOf = (path: PublicPath) => pathSentence(path, this.known());
}
