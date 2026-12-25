import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { map } from 'rxjs';
import { ContractsBundles } from '$core/contracts/contracts-bundles';
import { CONTRACTS_MARKS } from '$core/contracts/contracts-marks';
import {
  bundleOf,
  byKind,
  DTO_KINDS,
  heldIndex,
  kindNote,
  OPERATION_KINDS,
  projectionLink,
  projectionTarget,
  providerSite,
  simpleName,
  sortedDtos,
  statesRecording,
} from '$core/contracts/contracts-view';
import { tableEntities } from '$core/contracts/database-diagram';
import { parseErDiagram } from '$core/contracts/er-diagram';
import { ContractsCatalog, type ContractsSite } from '$core/ui-builder/contracts-catalog';
import type { GoldenState } from '$core/ui-builder/golden-masters';
import { ContractsFrame } from '$patterns/contracts/contracts-frame/contracts-frame';
import { Chip } from '$ui/components/chip/chip';
import { EntityGraph } from '$ui/components/entity-graph/entity-graph';

/**
 * One entity of a repository's entity map (qits-1994), at
 * `/projects/<slug>/repositories/<repo>/entities/<fully qualified class name>`: its class, table
 * and marking; why a technical one is; what a projection projects, linked to that entity's page
 * when its application's bundle is known (`projectionLink`: the application's contracts site and
 * its map, matched by simple name); its known gap; the DTOs that carry it, most direct link first,
 * each kind explained; and the operations that hand it out, each linked to the states of the same
 * bundle that record that operationId (its `golden-masters/index.json`); and its table among
 * those it is related to (`<ui-entity-graph>`, qits-5221), read from the bundle's ER diagrams
 * (qits-2014, `ContractsBundles.readUnits`; `parseErDiagram`): the persistence unit whose diagram
 * shows the entity's table (`tableEntities`) is drawn. A related table's card opens its entity's
 * page. A bundle publishing no diagram, or none that shows this entity's table, says so in a line;
 * it is not an error.
 *
 * A class the map does not list says so, with a link back to the list.
 *
 * The links are declared exits (epic qits-2000): back to the list (`leave-entity` `allEntities`),
 * the projected entity (`open-entity-relation` `projectionOf`), a related table's
 * (`open-entity-relation` `relatedTable`) and a recording state
 * (`open-entity-relation` `recordedIn`).
 *
 * Staleness (qits-1270): a release of the repository → the catalog (`ContractsCatalog.follow`); the
 * maps and the index are keyed by version and never go stale.
 */
@Component({
  selector: 'app-entity-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, ContractsFrame, EntityGraph, QitsExit],
  host: { class: 'block' },
  template: `
    <app-contracts-frame
      [heading]="entity() ? name(entity()!.entity) : 'Entity'"
      [headingMarks]="headingMarks()"
      [slug]="slug()"
      [repo]="repo()"
      [lookup]="lookup()"
    >
      @let read = mapRead();
      @switch (read?.status) {
        @case ('error') {
          <p class="map-error m-0 text-sm text-danger">
            Could not read the entity map of {{ siteLabel() }}.
          </p>
        }
        @case ('none') {
          <p class="no-map m-0 text-sm text-fg-soft">{{ siteLabel() }} publishes no entity map.</p>
        }
        @case ('loaded') {
          @if (entity(); as e) {
            <div
              class="flex flex-col gap-6 text-sm"
              [attr.data-qits-source]="marks.source"
              [attr.data-qits-item]="marks.entity(e)"
            >
              <section class="flex flex-col gap-2">
                <p class="m-0">
                  <a
                    class="back text-xs font-semibold"
                    [qitsExit]="leaving.allEntities"
                    [exitParams]="{ slug: slug(), repo: repo() }"
                    [exitCurrent]="null"
                    >← All entities</a
                  >
                </p>
                <dl class="facts m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt class="text-fg-muted">Class</dt>
                  <dd class="fqn m-0 font-mono break-all" data-qits-field="entity">
                    {{ e.entity }}
                  </dd>
                  <dt class="text-fg-muted">Table</dt>
                  <dd class="m-0 font-mono" data-qits-field="table">{{ e.table ?? '—' }}</dd>
                  <dt class="text-fg-muted">Marking</dt>
                  <dd class="marking m-0" data-qits-field="marking">{{ e.marking }}</dd>
                  @if (e.marking === 'technical') {
                    <dt class="text-fg-muted">Reason</dt>
                    <dd class="reason m-0" data-qits-field="reason">{{ e.reason ?? '—' }}</dd>
                  }
                  @if (e.marking === 'projection') {
                    <dt class="text-fg-muted">Projection of</dt>
                    <dd class="projection m-0 font-mono" data-qits-field="projectionOf">
                      @if (projection(); as p) {
                        <a
                          [qitsExit]="relating.projectionOf"
                          [exitParams]="{ slug: slug(), repo: p.repository, entity: p.entity }"
                          >{{ e.projectionOf }}</a
                        >
                      } @else {
                        {{ e.projectionOf ?? '—' }}
                      }
                    </dd>
                  }
                  @if (e.knownGap; as gap) {
                    <dt class="text-fg-muted">Known gap</dt>
                    <dd class="m-0" data-qits-field="knownGap">
                      <ui-chip class="gap" tone="waiting" [label]="gap" />
                    </dd>
                  }
                </dl>
              </section>

              <section class="er-diagram">
                <h2 class="m-0 mb-1 text-base font-semibold">Related tables</h2>
                @let g = graph();
                @switch (g.status) {
                  @case ('loaded') {
                    <p class="unit m-0 mb-2 text-xs text-fg-soft">
                      @if (g.alone) {
                        No foreign key leads to or from this table.
                      } @else {
                        A line leads from a foreign key to the table it points at. A dashed one may
                        be empty.
                      }
                      Persistence unit <span class="font-mono">{{ g.unit }}</span
                      >.
                    </p>
                    <ui-entity-graph
                      data-qits-derived="table"
                      [tables]="g.tables"
                      [relations]="g.relations"
                      [about]="g.table"
                      [linked]="g.linked"
                      [link]="related"
                    />
                    <ng-template #related let-table let-title="title">
                      <a
                        class="truncate text-fg no-underline after:absolute after:inset-0 hover:underline"
                        [qitsExit]="relating.relatedTable"
                        [exitParams]="{
                          slug: slug(),
                          repo: repo(),
                          entity: g.entityOf.get(table) ?? '',
                        }"
                        [title]="title"
                        >{{ table }}</a
                      >
                    </ng-template>
                  }
                  @case ('absent') {
                    <p class="no-graph m-0 text-fg-soft">
                      There is no graph for this entity: no database diagram of this version shows
                      its table.
                    </p>
                  }
                  @case ('none') {
                    <p class="no-diagram m-0 text-fg-soft">
                      No database diagram is published for this entity.
                    </p>
                  }
                  @case ('error') {
                    <p class="diagram-error m-0 text-danger">
                      Could not read the database diagram.
                    </p>
                  }
                  @default {
                    <p class="m-0 text-fg-soft">Reading the database diagram…</p>
                  }
                }
              </section>

              <section>
                <h2 class="m-0 mb-1 text-base font-semibold">DTOs</h2>
                @for (dto of dtos(); track dto.type) {
                  <div class="dto border-b border-line-subtle py-1.5">
                    <p class="m-0 flex flex-wrap items-center gap-1.5" data-qits-derived="dtos">
                      <span class="font-mono text-xs font-semibold break-all">{{ dto.type }}</span>
                      <ui-chip class="kind" [label]="dto.kind" />
                      @if (dto.via; as via) {
                        <span class="via text-xs text-fg-soft"
                          >via <span class="font-mono">{{ via }}</span></span
                        >
                      }
                    </p>
                    @if (dtoNote(dto.kind); as note) {
                      <p class="note m-0 text-xs text-fg-soft">{{ note }}</p>
                    }
                    @if (dto.site; as site) {
                      <p
                        class="m-0 font-mono text-xs break-all text-fg-muted"
                        data-qits-derived="dtos"
                      >
                        {{ site }}
                      </p>
                    }
                  </div>
                } @empty {
                  <p class="m-0 text-fg-soft">No operation hands out a DTO of it.</p>
                }
              </section>

              <section>
                <h2 class="m-0 mb-1 text-base font-semibold">Operations</h2>
                @for (op of operations(); track op.operationId + op.method + op.path) {
                  <div class="operation border-b border-line-subtle py-1.5">
                    <p
                      class="m-0 flex flex-wrap items-center gap-1.5 font-mono text-xs"
                      data-qits-derived="operations"
                    >
                      <span class="font-semibold">{{ op.operationId }}</span>
                      <span class="rounded bg-surface-muted px-1 font-semibold">{{
                        op.method
                      }}</span>
                      <span class="break-all">{{ op.path }}</span>
                      @if (op.kind; as kind) {
                        <ui-chip class="kind font-sans" [label]="kind" />
                      }
                    </p>
                    @if (op.dto; as dto) {
                      <p
                        class="m-0 font-mono text-xs break-all text-fg-soft"
                        data-qits-derived="operations"
                      >
                        {{ dto }}
                      </p>
                    }
                    @if (operationNote(op.kind); as note) {
                      <p class="note m-0 text-xs text-fg-soft">{{ note }}</p>
                    }
                    @let recorded = recordedBy(op.operationId);
                    @if (recorded === null) {
                      <p class="m-0 text-xs text-fg-muted">{{ indexNote() }}</p>
                    } @else if (recorded.length) {
                      <p class="states m-0 flex flex-wrap gap-x-2 text-xs">
                        <span class="text-fg-muted">Recorded in</span>
                        @for (s of recorded; track s.slug) {
                          <a
                            [attr.data-qits-item]="marks.state(s)"
                            data-qits-field="name"
                            [qitsExit]="relating.recordedIn"
                            [exitParams]="{ slug: slug(), repo: repo(), state: s.slug }"
                            >{{ s.name }}</a
                          >
                        }
                      </p>
                    } @else {
                      <p class="m-0 text-xs text-fg-muted">No state records it.</p>
                    }
                  </div>
                } @empty {
                  <p class="m-0 text-fg-soft">No operation hands it out.</p>
                }
              </section>
            </div>
          } @else {
            <p class="unknown m-0 text-sm text-fg-soft">
              No such entity in {{ mapApplication() }} {{ site()?.version }}.
              <a
                class="back font-semibold"
                [qitsExit]="leaving.allEntities"
                [exitParams]="{ slug: slug(), repo: repo() }"
                [exitCurrent]="null"
                >All entities</a
              >
            </p>
          }
        }
        @default {
          <p class="m-0 text-sm text-fg-soft">Reading the entity map…</p>
        }
      }
    </app-contracts-frame>
  `,
})
export class EntityPage {
  private readonly entityMaps = inject(ContractsCatalog);
  private readonly bundles = inject(ContractsBundles);
  private readonly route = inject(ActivatedRoute);

  private readonly routeParams = toSignal(
    this.route.paramMap.pipe(
      map((params) => ({
        slug: params.get('slug') ?? '',
        repo: params.get('repo') ?? '',
        entity: params.get('entity') ?? '',
      })),
    ),
    { initialValue: { slug: '', repo: '', entity: '' } },
  );
  protected readonly slug = computed(() => this.routeParams().slug);
  protected readonly repo = computed(() => this.routeParams().repo);

  protected readonly leaving = outcomes('leave-entity', {
    allEntities: exit('projects/:slug/components/:repo/entities'),
  });
  protected readonly relating = outcomes('open-entity-relation', {
    projectionOf: exit('projects/:slug/components/:repo/entities/:entity'),
    relatedTable: exit('projects/:slug/components/:repo/entities/:entity'),
    recordedIn: exit('projects/:slug/components/:repo/contracts/:state'),
  });

  protected readonly lookup = computed(() => bundleOf(this.entityMaps.catalog(), this.repo()));

  protected readonly site = computed(() => {
    const lookup = this.lookup();
    return lookup.status === 'loaded' ? lookup.site : null;
  });

  protected readonly siteLabel = computed(() => {
    const site = this.site();
    return site ? `${site.site} ${site.version}` : '';
  });

  protected readonly mapRead = computed(() => {
    const site = this.site();
    return site ? this.entityMaps.mapRead(site) : undefined;
  });

  /**
   * The map's application, for the line naming a class it does not list. Read here and not from
   * the projected `@let read` in that nested block (qits-2504; `ContractsFrame`).
   */
  protected readonly mapApplication = computed(() => {
    const read = this.mapRead();
    return read?.status === 'loaded' ? read.map.application : '';
  });

  /** The data marks of the entity shown (qits-2146; `contracts-marks.ts`). */
  protected readonly marks = CONTRACTS_MARKS;

  /** The heading's marks: the entity's simple name, once the map has it. */
  protected readonly headingMarks = computed(() => {
    const entity = this.entity();
    return entity
      ? { source: this.marks.source, item: this.marks.entity(entity), derived: 'entity' }
      : undefined;
  });

  protected readonly entity = computed(() => {
    const read = this.mapRead();
    const fqn = this.routeParams().entity;
    return read?.status === 'loaded'
      ? (read.map.entities.find((e) => e.entity === fqn) ?? null)
      : null;
  });

  protected readonly dtos = computed(() => sortedDtos(this.entity()?.dtos ?? []));

  protected readonly operations = computed(() =>
    byKind(this.entity()?.operations ?? [], OPERATION_KINDS, (op) => op.operationId),
  );

  private readonly sites = computed((): readonly ContractsSite[] => {
    const catalog = this.entityMaps.catalog();
    return catalog?.status === 'loaded' ? catalog.sites : [];
  });

  /** The site of the application a projection projects, whose map `projectionLink` reads. */
  private readonly projectionSite = computed(() => {
    const target = projectionTarget(this.entity()?.projectionOf ?? null);
    return target ? providerSite(this.sites(), target.application) : null;
  });

  protected readonly projection = computed(() =>
    projectionLink(this.entity()?.projectionOf ?? null, this.sites(), (site) =>
      this.entityMaps.mapRead(site),
    ),
  );

  private readonly indexRead = computed(() => {
    const site = this.site();
    return site ? this.bundles.indexRead(site) : undefined;
  });

  /** The bundle's persistence units, each with its ER diagram. */
  private readonly unitsRead = computed(() => {
    const site = this.site();
    return site ? this.bundles.unitsRead(site) : undefined;
  });

  /**
   * The tables and foreign keys of the unit whose diagram shows the entity's own table; `absent`
   * when every diagram is read and none does. A unit that cannot be read matters only while the
   * entity is in none of the others.
   */
  protected readonly graph = computed(() => {
    const read = this.unitsRead();
    if (read?.status !== 'loaded') return { status: read?.status ?? 'loading' } as const;
    const map = this.mapRead();
    const units = read.units.flatMap(({ unit, diagram }) =>
      diagram.status === 'loaded' ? [{ unit, ...parseErDiagram(diagram.definition) }] : [],
    );
    const entities = tableEntities(
      map?.status === 'loaded' ? map.map.entities : [],
      units.map(({ tables }) => tables),
    );
    const own = this.routeParams().entity;
    for (const [index, { unit, tables, relations }] of units.entries()) {
      const entityOf = entities[index];
      const table = [...entityOf].find(([, entity]) => entity === own)?.[0];
      if (!table) continue;
      return {
        status: 'loaded',
        unit,
        table,
        tables,
        relations,
        entityOf,
        linked: new Set([...entityOf.keys()].filter((name) => name !== table)),
        alone: !relations.some(({ from, to }) => from === table || to === table),
      } as const;
    }
    const left = new Set(read.units.map(({ diagram }) => diagram.status));
    if (left.has('loading')) return { status: 'loading' } as const;
    if (left.has('error')) return { status: 'error' } as const;
    return { status: left.has('loaded') ? 'absent' : 'none' } as const;
  });

  /** Why no operation names its states: the index is being read, or could not be. */
  protected readonly indexNote = computed(() =>
    this.indexRead()?.status === 'error'
      ? 'Could not read the golden masters, so which states record it is not known.'
      : 'Reading the golden masters…',
  );

  constructor() {
    const browser = isPlatformBrowser(inject(PLATFORM_ID));
    if (browser) this.entityMaps.load();
    effect(() => {
      const site = this.site();
      if (browser && site) {
        untracked(() => {
          this.entityMaps.readMap(site);
          this.bundles.readIndex(site);
          this.bundles.readUnits(site);
        });
      }
    });
    effect(() => {
      const site = this.projectionSite();
      if (browser && site) untracked(() => this.entityMaps.readMap(site));
    });
    this.entityMaps.follow(() => this.repo() || undefined, inject(DestroyRef));
  }

  /** The states that record `operationId`; null until the index is read. */
  protected recordedBy(operationId: string): readonly GoldenState[] | null {
    // A version publishing no golden masters (qits-3877) records the operation in no state.
    const index = heldIndex(this.indexRead());
    return index ? statesRecording(index, operationId) : null;
  }

  protected name(entity: string): string {
    return simpleName(entity);
  }

  protected dtoNote(kind: string): string | null {
    return kindNote(DTO_KINDS, kind);
  }

  protected operationNote(kind: string | null): string | null {
    return kindNote(OPERATION_KINDS, kind);
  }
}
