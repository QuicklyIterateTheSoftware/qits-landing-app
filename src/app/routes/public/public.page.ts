import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { EDGE_READ_FORBIDDEN } from '$core/deployments/public-edge';
import { PublicEdgeRead } from '$core/deployments/public-edge-read';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { PublicEdgeView } from '$patterns/public/public-edge/public-edge';
import type { Action } from '$ui/components/action-button/action';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * The Public UI's page, at `/public` (qits-5261): what the platform's public ingress, the edge,
 * serves to everyone, by public host. The edge's own state is the subject. What is declared and
 * deployed only marks where the two differ: a path that is down or that nothing declares is listed
 * first, under Differences, and stands out in its host's list (`app-public-edge`).
 *
 * The edge may not be there, not answer or be too old to be asked. The page says which, and when it
 * gave its last good answer, whose figures stay shown; no path is said to be live or down then. The
 * same holds when qits-deployments itself cannot be read again: the last read stays.
 *
 * What it reads, and what keeps it fresh: `PublicEdgeRead`.
 */
@Component({
  selector: 'app-public-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadFailure, PageLayoutComponent, PublicEdgeView, Spinner],
  providers: [PublicEdgeRead],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[80rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout title="Public" [actions]="actions">
        <p class="mt-0 mb-4 max-w-[60rem] text-sm text-fg-soft">
          What the public ingress (the edge) serves to everyone outside the private network, as it
          reports it.
        </p>

        @if (edge.forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ forbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            class="mb-4"
            [message]="
              edge.last()
                ? 'qits-deployments could not be asked. What follows is its last answer; whether a path is live now is not known.'
                : 'What is public could not be read.'
            "
            [class.hidden]="!edge.failed()"
            (retry)="edge.reload()"
          />
          <ui-spinner
            class="min-h-16"
            [state]="edge.state()"
            [class.hidden]="edge.state() === 'error'"
          >
            @if (edge.last(); as answer) {
              <app-public-edge
                [edge]="answer"
                [known]="edge.known()"
                [source]="edge.resource"
                (changed)="edge.reload()"
              />
            }
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class PublicPage {
  protected readonly edge = inject(PublicEdgeRead);
  protected readonly forbiddenText = EDGE_READ_FORBIDDEN;

  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.edge.reload() },
  ];
}
