import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { ProjectScope } from '$core/projects/project-scope';

/**
 * Which project a row or card is of, by its slug (qits-5892): shown while the page shows several
 * projects (`ProjectScope.showsProject`), hidden by class where it shows one. The caller marks it
 * with the entity's field, as any other text of the row.
 */
@Component({
  selector: 'app-project-tag',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class:
      'max-w-40 shrink-0 truncate rounded border border-line bg-surface-muted px-1.5 text-xs text-fg-soft',
    '[class.hidden]': '!shown()',
    '[class.inline-block]': 'shown()',
    '[attr.title]': 'slug()',
    'data-project': '',
  },
  template: `<span class="sr-only">Project </span>{{ slug() }}`,
})
export class ProjectTag {
  /** The project's slug; null or undefined where it is not known, and then nothing shows. */
  readonly slug = input.required<string | null | undefined>();

  private readonly scope = inject(ProjectScope);

  protected readonly shown = computed(() => !!this.slug() && this.scope.showsProject());
}
