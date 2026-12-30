import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { QitsEntityList, qitsResource } from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import { SERVICE_EVENTS } from '$core/nodes/nodes-events';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { SERVICE_RESULTS } from '$core/nodes/nodes.operations';
import { pollServices } from '$core/nodes/poll-services';
import { loadState } from '$core/resources/load-state';
import { ServiceResult } from '$patterns/nodes/service-result/service-result';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * The results of the earlier changes of a service (qits-5769), folded: they are read once the fold is
 * opened. nodes-control keeps the last 20 with the present one, which the page shows above it and
 * which is left out here.
 *
 * Staleness (qits-1270): like the page, the live stream of the nodes, `SERVICE_EVENTS` and a poll
 * while visible, once opened.
 */
@Component({
  selector: 'app-service-results',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyText, LoadFailure, QitsEntityList, ServiceResult, Spinner],
  host: { class: 'block' },
  template: `
    <details #fold (toggle)="toggled()" data-earlier>
      <summary class="cursor-pointer text-sm text-accent">Earlier changes</summary>
      @if (opened()) {
        <div class="mt-2">
          <ui-load-failure
            message="The earlier changes could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="reload()"
          />
          <ui-spinner [state]="state()" class="min-h-12" [class.hidden]="state() === 'error'">
            @if (earlier().length) {
              <ul class="m-0 list-none p-0" aria-label="Earlier changes" [qitsEntityList]="read">
                @for (result of earlier(); track result.generation) {
                  <li class="border-t border-line-subtle py-2">
                    <app-service-result [result]="result" [read]="read" />
                  </li>
                }
              </ul>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted">There was no change before.</p>
            }
          </ui-spinner>
        </div>
      }
    </details>
  `,
})
export class ServiceResults {
  /** The service's id. */
  readonly service = input.required<string>();
  /** The generation whose result the page shows already. */
  readonly present = input.required<number | undefined>();

  private readonly fold = viewChild.required<ElementRef<HTMLDetailsElement>>('fold');
  protected readonly opened = signal(false);
  private readonly live = followNodes();

  protected readonly read = qitsResource(
    readSettled(SERVICE_RESULTS, this.live),
    () => (this.opened() ? { path: { service: this.service() } } : undefined),
    { refreshOn: nodesRefresh(this.live, SERVICE_EVENTS, 1_000) },
  );
  protected readonly state = computed(() => loadState(this.read));
  protected readonly earlier = computed(() =>
    (this.read.hasValue() ? (this.read.value() ?? []) : []).filter(
      ({ generation }) => generation !== this.present(),
    ),
  );

  constructor() {
    followChanged(this.live, this.read);
    pollServices([this.read], () => false);
  }

  /** Reads them again, once they are shown. */
  reload(): void {
    this.read.reload();
  }

  protected toggled(): void {
    this.opened.set(this.fold().nativeElement.open);
  }
}
