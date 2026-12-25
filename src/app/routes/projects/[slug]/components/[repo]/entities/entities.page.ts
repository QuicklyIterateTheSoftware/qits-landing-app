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
import { ActivatedRoute, Router } from '@angular/router';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { map } from 'rxjs';
import { ContractsBundles } from '$core/contracts/contracts-bundles';
import { CONTRACTS_MARKS } from '$core/contracts/contracts-marks';
import { bundleOf, entityGroups, simpleName } from '$core/contracts/contracts-view';
import { tableEntities } from '$core/contracts/database-diagram';
import { parseErDiagram } from '$core/contracts/er-diagram';
import { narrowTables, STEPS, type Steps } from '$core/contracts/narrowed-tables';
import { ContractsCatalog } from '$core/ui-builder/contracts-catalog';
import { ContractsFrame } from '$patterns/contracts/contracts-frame/contracts-frame';
import { Chip } from '$ui/components/chip/chip';
import { EntityGraph } from '$ui/components/entity-graph/entity-graph';

/**
 * A repository's entity map (qits-1994), at `/projects/<slug>/repositories/<repo>/entities`: every
 * persisted entity of the service's published `entities.json` (qits-1945), grouped by marking
 * (domain, technical, projection), one row each (simple name, table, how many operations hand it
 * out, its known gap), linking to the entity's page (a declared exit, `open-listed-entity` `entity`,
 * epic qits-2000).
 *
 * The bundle is found as on the contracts pages (`bundleOf`); its map is `ContractsCatalog.readMap`,
 * the UI builder's read. A version without an `entities.json` publishes no map, which is said.
 *
 * Above the tables stands the graph of each persistence unit the bundle publishes a database diagram
 * for (`<ui-entity-graph>`, qits-5221; `ContractsBundles.readUnits`): a card per table, which opens its
 * entity's page as the name in the table does, and a line per foreign key. The address keeps what it is
 * narrowed to (`narrowTables`): `marking` (the map's), `table` (a name or a part of one) and `steps`
 * (how many foreign keys away from those found; 1 unless given). The tables below stay whole: they are
 * the same entities as text.
 *
 * Staleness (qits-1270): a release of the repository → the catalog (`ContractsCatalog.follow`); a
 * map is keyed by its version and never goes stale.
 */
@Component({
  selector: 'app-entities-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, ContractsFrame, EntityGraph, QitsExit],
  host: { class: 'block' },
  template: `
    <app-contracts-frame heading="Entities" [slug]="slug()" [repo]="repo()" [lookup]="lookup()">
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
          <div class="flex flex-col gap-5 text-sm" [attr.data-qits-source]="marks.source">
            <section class="graph flex flex-col gap-2">
              @if (units(); as shown) {
                @if (choices().tables.length) {
                  <form
                    class="flex flex-wrap items-end gap-x-3 gap-y-2 text-xs text-fg-soft"
                    aria-label="Narrow the graph"
                    (submit)="$event.preventDefault()"
                  >
                    <label class="flex flex-col gap-0.5">
                      Table
                      <input
                        type="search"
                        class="h-8 w-56 rounded-md border border-line-strong px-2 text-sm text-fg"
                        placeholder="Name or a part of it"
                        autocomplete="off"
                        [attr.list]="listId"
                        [value]="narrowing().search"
                        (input)="narrow({ table: value($event) })"
                      />
                      <datalist [id]="listId">
                        @for (name of choices().tables; track name) {
                          <option [value]="name"></option>
                        }
                      </datalist>
                    </label>
                    <label class="flex flex-col gap-0.5">
                      And what is related to it
                      <select
                        class="h-8 rounded-md border border-line-strong px-2 text-sm text-fg disabled:text-fg-faint"
                        [disabled]="!narrowing().search"
                        (change)="narrow({ steps: value($event) })"
                      >
                        @for (step of steps; track step) {
                          <option [value]="step" [selected]="step === narrowing().steps">
                            {{ stepNames[step] }}
                          </option>
                        }
                      </select>
                    </label>
                    @if (choices().markings.length > 1) {
                      <label class="flex flex-col gap-0.5">
                        Marking
                        <select
                          class="h-8 rounded-md border border-line-strong px-2 text-sm text-fg"
                          (change)="narrow({ marking: value($event) })"
                        >
                          <option value="" [selected]="!narrowing().marking">Any</option>
                          @for (marking of choices().markings; track marking) {
                            <option [value]="marking" [selected]="marking === narrowing().marking">
                              {{ marking }}
                            </option>
                          }
                        </select>
                      </label>
                    }
                    @if (narrowed()) {
                      <button
                        type="button"
                        class="h-8 cursor-pointer rounded-md border border-line bg-surface px-2 text-sm text-fg-soft hover:bg-surface-muted"
                        (click)="narrow({ table: '', steps: '', marking: '' })"
                      >
                        Show all
                      </button>
                    }
                  </form>
                }
                @for (unit of shown; track unit.unit) {
                  @switch (unit.status) {
                    @case ('loaded') {
                      <p class="unit m-0 text-xs text-fg-soft" role="status">
                        Persistence unit <span class="font-mono">{{ unit.unit }}</span
                        >: {{ unit.count }}. A line leads from a foreign key to the table it points
                        at; a dashed one may be empty.
                      </p>
                      @if (unit.tables.length) {
                        <ui-entity-graph
                          data-qits-derived="entities"
                          [tables]="unit.tables"
                          [relations]="unit.relations"
                          [centre]="unit.centre"
                          [marked]="unit.found"
                          [linked]="unit.linked"
                          [link]="table"
                        />
                        <ng-template #table let-name let-title="title">
                          <a
                            class="truncate text-fg no-underline after:absolute after:inset-0 hover:underline"
                            [qitsExit]="opening.entity"
                            [exitParams]="{
                              slug: slug(),
                              repo: repo(),
                              entity: unit.entityOf.get(name) ?? '',
                            }"
                            [title]="title"
                            >{{ name }}</a
                          >
                        </ng-template>
                      }
                    }
                    @case ('empty') {
                      <p class="no-graph m-0 text-fg-soft">
                        There is no graph for the persistence unit
                        <span class="font-mono">{{ unit.unit }}</span
                        >: its database diagram shows no table.
                      </p>
                    }
                    @case ('none') {
                      <p class="no-diagram m-0 text-fg-soft">
                        No database diagram is published for the persistence unit
                        <span class="font-mono">{{ unit.unit }}</span
                        >.
                      </p>
                    }
                    @case ('error') {
                      <p class="diagram-error m-0 text-danger">
                        Could not read the database diagram of the persistence unit
                        <span class="font-mono">{{ unit.unit }}</span
                        >.
                      </p>
                    }
                    @default {
                      <p class="m-0 text-fg-soft">Reading the database diagram…</p>
                    }
                  }
                }
              } @else if (unitsRead()?.status === 'none') {
                <p class="no-diagram m-0 text-fg-soft">
                  This version publishes no database diagram, so there is no graph of its tables.
                </p>
              } @else if (unitsRead()?.status === 'error') {
                <p class="diagram-error m-0 text-danger">Could not read the database diagram.</p>
              } @else {
                <p class="m-0 text-fg-soft">Reading the database diagram…</p>
              }
            </section>
            @for (group of groups(); track group.marking) {
              <section class="marking">
                <h2
                  class="m-0 mb-1 text-base font-semibold capitalize"
                  data-qits-derived="entities"
                >
                  {{ group.marking }}
                  <span class="text-xs font-normal text-fg-soft">{{ group.entities.length }}</span>
                </h2>
                <table class="w-full border-collapse text-left">
                  <thead>
                    <tr class="border-b border-line text-xs text-fg-soft">
                      <th class="py-1 pr-3 font-semibold">Entity</th>
                      <th class="py-1 pr-3 font-semibold">Table</th>
                      <th class="py-1 text-right font-semibold">Operations</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (e of group.entities; track e.entity) {
                      <tr
                        class="entity border-b border-line-subtle align-top"
                        [attr.data-qits-item]="marks.entity(e)"
                      >
                        <td class="py-1 pr-3">
                          <span class="flex flex-wrap items-center gap-1.5">
                            <a
                              class="font-semibold"
                              data-qits-derived="entity"
                              [qitsExit]="opening.entity"
                              [exitParams]="{ slug: slug(), repo: repo(), entity: e.entity }"
                              >{{ name(e.entity) }}</a
                            >
                            @if (e.knownGap; as gap) {
                              <ui-chip
                                class="gap"
                                tone="waiting"
                                data-qits-derived="knownGap"
                                [label]="'Known gap ' + gap"
                              />
                            }
                          </span>
                        </td>
                        <td class="py-1 pr-3 font-mono text-xs" data-qits-field="table">
                          {{ e.table ?? '—' }}
                        </td>
                        <td class="py-1 text-right tabular-nums" data-qits-derived="operations">
                          {{ e.operations.length }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </section>
            } @empty {
              <p class="m-0 text-fg-soft">The map lists no entity.</p>
            }
          </div>
        }
        @default {
          <p class="m-0 text-sm text-fg-soft">Reading the entity map…</p>
        }
      }
    </app-contracts-frame>
  `,
})
export class EntitiesPage {
  private readonly entityMaps = inject(ContractsCatalog);
  private readonly bundles = inject(ContractsBundles);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly routeParams = toSignal(
    this.route.paramMap.pipe(
      map((params) => ({ slug: params.get('slug') ?? '', repo: params.get('repo') ?? '' })),
    ),
    { initialValue: { slug: '', repo: '' } },
  );
  protected readonly slug = computed(() => this.routeParams().slug);
  protected readonly repo = computed(() => this.routeParams().repo);

  protected readonly opening = outcomes('open-listed-entity', {
    entity: exit('projects/:slug/components/:repo/entities/:entity'),
  });

  /** The data marks of the map's entities (qits-2146; `contracts-marks.ts`). */
  protected readonly marks = CONTRACTS_MARKS;

  protected readonly lookup = computed(() => bundleOf(this.entityMaps.catalog(), this.repo()));

  private readonly site = computed(() => {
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

  protected readonly groups = computed(() => {
    const read = this.mapRead();
    return read?.status === 'loaded' ? entityGroups(read.map) : [];
  });

  protected readonly unitsRead = computed(() => {
    const site = this.site();
    return site ? this.bundles.unitsRead(site) : undefined;
  });

  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /** What the address narrows the graph to. */
  protected readonly narrowing = computed(() => ({
    marking: this.query().get('marking') ?? '',
    search: this.query().get('table') ?? '',
    steps: STEPS.find((step) => step === this.query().get('steps')) ?? DEFAULT_STEPS,
  }));

  protected readonly narrowed = computed(
    () => !!this.narrowing().marking || !!this.narrowing().search,
  );

  protected readonly steps = STEPS;
  protected readonly stepNames = STEP_NAMES;
  protected readonly listId = 'entity-graph-tables';

  /** Each unit's whole diagram, as read. */
  private readonly diagrams = computed(() => {
    const read = this.unitsRead();
    if (read?.status !== 'loaded') return null;
    const map = this.mapRead();
    const parsed = read.units.map(({ diagram }) =>
      diagram.status === 'loaded' ? parseErDiagram(diagram.definition) : null,
    );
    const entityOf = tableEntities(
      map?.status === 'loaded' ? map.map.entities : [],
      parsed.map((diagram) => diagram?.tables ?? []),
    );
    return read.units.map(({ unit, diagram: { status } }, index) => {
      const diagram = parsed[index];
      if (status !== 'loaded') return { unit, status };
      if (!diagram?.tables.length) return { unit, status: 'empty' } as const;
      return { unit, status, diagram, entityOf: entityOf[index] };
    });
  });

  /** The marking of each entity, by its class name. */
  private readonly markings = computed(() => {
    const read = this.mapRead();
    return new Map(
      read?.status === 'loaded' ? read.map.entities.map((e) => [e.entity, e.marking]) : [],
    );
  });

  /** What the graph can be narrowed to: every table, and the markings of the map in its order. */
  protected readonly choices = computed(() => {
    const loaded = (this.diagrams() ?? []).flatMap((unit) =>
      unit.status === 'loaded' ? [unit] : [],
    );
    const tables = loaded.flatMap(({ diagram }) => diagram.tables.map(({ name }) => name));
    const used = new Set(
      loaded.flatMap(({ entityOf }) =>
        [...entityOf.values()].map((entity) => this.markings().get(entity)),
      ),
    );
    return {
      tables,
      markings: this.groups().flatMap(({ marking }) => (used.has(marking) ? [marking] : [])),
    };
  });

  /** Each unit as the graph shows it, narrowed. */
  protected readonly units = computed(() => {
    const narrowing = this.narrowing();
    return this.diagrams()?.map((unit) => {
      if (unit.status !== 'loaded') return unit;
      const { diagram, entityOf } = unit;
      const { tables, relations, found } = narrowTables(
        diagram,
        narrowing,
        ({ name }) => this.markings().get(entityOf.get(name) ?? '') ?? null,
      );
      const all = diagram.tables.length;
      const [only] = found.size === 1 ? found : [];
      return {
        ...unit,
        tables,
        relations,
        found,
        centre: only,
        linked: new Set(entityOf.keys()),
        count:
          tables.length === all
            ? `${all} ${all === 1 ? 'table' : 'tables'}`
            : `${tables.length} of ${all} tables`,
      };
    });
  });

  constructor() {
    const browser = isPlatformBrowser(inject(PLATFORM_ID));
    if (browser) this.entityMaps.load();
    effect(() => {
      const site = this.site();
      if (browser && site) {
        untracked(() => {
          this.entityMaps.readMap(site);
          this.bundles.readUnits(site);
        });
      }
    });
    this.entityMaps.follow(() => this.repo() || undefined, inject(DestroyRef));
  }

  protected name(entity: string): string {
    return simpleName(entity);
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  /** Narrows the graph through the address; an empty text narrows by it no more. */
  protected narrow(to: {
    readonly table?: string;
    readonly steps?: string;
    readonly marking?: string;
  }): void {
    const queryParams = Object.fromEntries(
      Object.entries(to).map(([key, text]) => [key, text || null]),
    );
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}

const DEFAULT_STEPS: Steps = '1';

const STEP_NAMES: Readonly<Record<Steps, string>> = {
  '0': 'nothing else',
  '1': '1 foreign key away',
  '2': 'up to 2 foreign keys away',
  all: 'everything connected',
};
