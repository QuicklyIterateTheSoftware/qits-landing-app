import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { surfaceName } from '$core/agent-configuration/surface-names';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';

/**
 * Skills and subagents for one surface, at `/agent-configuration/surfaces/<surface>/skills`
 * (qits-3054, from qits-projects-frontend): reserved and empty on purpose. Nobody has designed what
 * a per-surface skill or subagent is yet; the page fixes where they will live (under the surface)
 * and is reached from the surface's page. It reads nothing.
 */
@Component({
  selector: 'app-agent-surface-skills-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageLayoutComponent, QitsExit],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[60rem] px-6 pt-8 pb-12">
      <p class="mt-0 mb-2 text-sm">
        <a
          class="text-accent underline-offset-2 hover:underline"
          [qitsExit]="leaving.surface"
          [exitParams]="{ surface: surface() }"
          >← {{ name().title }}</a
        >
      </p>
      <app-page-layout title="Skills and subagents">
        <p class="mt-0 mb-2">
          <code class="text-xs text-fg-muted">{{ surface() }}</code>
        </p>
        <p class="m-0 max-w-3xl text-sm text-fg-soft" data-not-built>
          Not built yet. This page fixes where per-surface skills and subagents will live; there is
          nothing to configure here until somebody designs what one is.
        </p>
      </app-page-layout>
    </div>
  `,
})
export class AgentSurfaceSkillsPage {
  /** ← the surface: its page. */
  protected readonly leaving = outcomes('leave-agent-surface-skills', {
    surface: exit('agent-configuration/surfaces/:surface'),
  });

  protected readonly surface = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('surface') ?? '')),
    { initialValue: '' },
  );

  protected readonly name = computed(() => surfaceName(this.surface()));
}
