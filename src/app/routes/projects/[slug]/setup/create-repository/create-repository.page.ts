import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { exit, outcomes, qitsMutation, stay } from '@qits/angular';
import { SelectedProject } from '$core/projects/selected-project';
import {
  createRefusal,
  createRepositoryParams,
  formProblem,
  REPOSITORY_TYPES,
  wrapperPreview,
  type CreateMode,
  type NewRepository,
} from '$core/repositories/new-repository';
import { CREATE_REPOSITORY } from '$core/repositories/repositories.operations';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/** The input classes the form's fields share. */
const FIELD =
  'h-8 w-full max-w-md rounded-md border border-line-strong bg-surface px-2 text-sm text-fg';

/**
 * A new repository for the open project, at `/projects/<slug>/setup/create-repository` (qits-3054,
 * from qits-projects-frontend), reached from Setup and from the Components page. It is either
 * created blank on the platform's git host (a name) or attached from an existing clone url, which
 * is cloned onto the git host once and kept as its backup target; either way the project's wrapper
 * commits it as a submodule. The form takes the type, the name or url, and an optional component
 * (the unit a service, its frontend and its daemon share), and previews the wrapper path.
 *
 * Add it to the project sends the githost's `CREATE_REPOSITORY` with the name (qits-3841), and
 * opens the Components page (`create-repository` `created`); a refusal keeps the form and shows the
 * service's reason (`detail`, `refused`). The githost creates blank repositories only, so attaching
 * says so and cannot be sent (`ATTACH_UNOFFERED`). Cancel goes back to Setup
 * (`cancel-repository-create`).
 *
 * Reads nothing of its own; the project's id comes from `SelectedProject`.
 */
@Component({
  selector: 'app-create-repository-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, PageLayoutComponent],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[60rem] px-6 pt-8 pb-12">
      <app-page-layout title="New repository">
        <form class="flex flex-col gap-4" (submit)="$event.preventDefault(); create()">
          <div class="flex flex-wrap gap-1" role="group" aria-label="How the repository is added">
            @for (option of modes; track option.mode) {
              <button
                type="button"
                class="cursor-pointer rounded-md border border-line-strong bg-surface px-3 py-1 text-sm text-fg-soft hover:bg-surface-muted aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent"
                [attr.aria-pressed]="mode() === option.mode"
                [attr.data-qits-state]="'create-repository-' + option.mode"
                (click)="mode.set(option.mode)"
              >
                {{ option.label }}
              </button>
            }
          </div>
          <p class="m-0 max-w-3xl text-sm text-fg-soft" data-explain>
            @if (mode() === 'blank') {
              A new repository on the platform’s git host, seeded from the skeleton and committed
              into the project’s wrapper as <code>{{ preview() }}</code
              >.
            } @else {
              An existing repository, cloned onto the platform’s git host and committed into the
              project’s wrapper as <code>{{ preview() }}</code
              >. Its url stays its backup target.
            }
          </p>

          <label class="flex flex-col gap-1 text-sm text-fg">
            Type
            <select
              class="{{ field }}"
              name="archetype"
              [value]="archetype()"
              (change)="archetype.set($any(text($event)))"
            >
              <option value="" [selected]="archetype() === ''">Pick a type</option>
              @for (type of types; track type.archetype) {
                <option [value]="type.archetype" [selected]="archetype() === type.archetype">
                  {{ type.label }}
                </option>
              }
            </select>
          </label>

          @if (mode() === 'blank') {
            <label class="flex flex-col gap-1 text-sm text-fg">
              Name
              <input
                class="{{ field }}"
                type="text"
                name="name"
                placeholder="qits-widgets"
                autocomplete="off"
                spellcheck="false"
                [value]="name()"
                (input)="name.set(text($event))"
              />
              <span class="text-xs text-fg-muted">
                Letters, digits, dots, dashes and underscores. It is also the name the git host
                serves.
              </span>
            </label>
          } @else {
            <label class="flex flex-col gap-1 text-sm text-fg">
              Clone url
              <input
                class="{{ field }}"
                type="text"
                name="url"
                placeholder="https://github.com/QuicklyIterate/qits-widgets.git"
                autocomplete="off"
                spellcheck="false"
                [value]="url()"
                (input)="url.set(text($event))"
              />
              <span class="text-xs text-fg-muted">
                Read once to bring the code in. Its last segment becomes the repository’s name.
              </span>
            </label>
          }

          <label class="flex flex-col gap-1 text-sm text-fg">
            Component
            <input
              class="{{ field }}"
              type="text"
              name="component"
              placeholder="qits-widgets"
              autocomplete="off"
              spellcheck="false"
              [value]="component()"
              (input)="component.set(text($event))"
            />
            <span class="text-xs text-fg-muted">
              Optional. The unit this repository is part of, shared by a service, its frontend and
              its daemon. Empty: the project decides.
            </span>
          </label>

          @if (problem(); as problem) {
            <p class="m-0 text-xs text-fg-muted" data-problem>{{ problem }}</p>
          }
          <div class="flex flex-wrap gap-2">
            <ui-action-button [action]="cancelAction()" />
            <ui-action-button [action]="createAction()" />
          </div>
          @if (refusal(); as refusal) {
            <p class="m-0 text-sm text-danger" role="alert" data-refusal>{{ refusal }}</p>
          }
        </form>
      </app-page-layout>
    </div>
  `,
})
export class CreateRepositoryPage {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly field = FIELD;
  protected readonly types = REPOSITORY_TYPES;
  protected readonly modes: readonly { readonly mode: CreateMode; readonly label: string }[] = [
    { mode: 'blank', label: 'Create it blank' },
    { mode: 'attach', label: 'Attach an existing one' },
  ];

  /** Add it to the project: the Components page, or the form kept with the refusal. */
  protected readonly creation = outcomes('create-repository', {
    created: exit('projects/:slug/components'),
    refused: stay(),
  });

  /** Cancel: back to Setup. */
  protected readonly cancelling = outcomes('cancel-repository-create', {
    back: exit('projects/:slug/setup'),
  });

  private readonly creating = qitsMutation(CREATE_REPOSITORY);

  protected readonly mode = signal<CreateMode>('blank');
  protected readonly archetype = signal<NewRepository['archetype']>('');
  protected readonly name = signal('');
  protected readonly url = signal('');
  protected readonly component = signal('');
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);

  private readonly form = computed((): NewRepository => ({
    mode: this.mode(),
    archetype: this.archetype(),
    name: this.name(),
    url: this.url(),
    component: this.component(),
  }));

  protected readonly preview = computed(() => wrapperPreview(this.form()));
  protected readonly problem = computed(() => formProblem(this.form()));

  protected readonly createAction = computed((): Action => ({
    label: this.busy() ? 'Adding…' : 'Add it to the project',
    variant: 'success',
    disabled: this.busy() || this.problem() !== null,
    callback: () => void this.create(),
    outcomes: [this.creation.created, this.creation.refused],
  }));

  protected readonly cancelAction = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => void this.cancelling.back.go({ slug: this.selected.slug() ?? '' }),
    outcomes: [this.cancelling.back],
  }));

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected async create(): Promise<void> {
    const projectId = this.selected.project()?.id;
    if (!this.browser || !projectId || this.busy() || this.problem() !== null) return;
    this.busy.set(true);
    this.refusal.set(null);
    const refusal = await this.creating.run(createRepositoryParams(projectId, this.form())).then(
      () => null,
      (error: unknown) => createRefusal(error),
    );
    this.busy.set(false);
    if (refusal !== null) {
      this.creation.refused.reach();
      this.refusal.set(refusal);
      return;
    }
    void this.creation.created.go({ slug: this.selected.slug() ?? '' });
  }
}
