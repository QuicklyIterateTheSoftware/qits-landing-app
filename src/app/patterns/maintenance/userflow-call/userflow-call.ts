import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import { QitsBadge } from '$ui/components/badge/badge';
import type { CallDto } from '../../../api/maintenance';
import { stateSlug } from '$core/maintenance/userflow-traces';

/**
 * One call of a userflow trace (`li[app-userflow-call]`, qits-3318), as qits-maintenance's
 * `listUserflowTraces` answers it, and everything below it: the Traces page hands each root call
 * of an interaction to one, and the call draws its own children with the same component.
 *
 * A call shows its method, provider and operationId (its path on hover), who makes it when it is a
 * reaction to an event (`reaction`: "<consumer> reacts"), the gateway it goes `via` when one is
 * named, and its provider states, each linking the provider's contract state page
 * (`open-userflow-trace-link` `state`: `components/<provider>/contracts/<state slug>`, the slug
 * the golden-master index gives the state's name, `stateSlug`). Below it: the events it publishes,
 * each linking the project's Events page filtered by its name (`events`: `events?name=<event>`),
 * with the calls that react to it; and the calls it makes in turn. Marks:
 *
 * - `cycle`, on a call or an event already on the path from the interaction: the service names it
 *   once more and does not follow it;
 * - `events not recorded`, on a call whose provider's golden masters do not record what it
 *   publishes (`eventsRecorded: false`): its empty `publishes` means unknown, never none;
 * - `unresolved`, on a call the service could not follow (a jar or index it could not read, or
 *   the depth cap), with the service's reason under it.
 *
 * The call is the entity (`qitsEntity` by `operationId`), an event its own (by `event`); each value
 * is its field or the fields it derives from (qits-2141).
 */
@Component({
  selector: 'li[app-userflow-call]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsBadge, QitsEntity, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    @let c = call();
    <div class="flex flex-col gap-1" [qitsEntity]="c" entityKey="operationId" data-call>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
        <span
          class="font-mono text-xs font-semibold text-fg-soft"
          [fieldOf]="c"
          qitsField="method"
          >{{ c.method }}</span
        >
        <span class="font-semibold break-all text-fg" [fieldOf]="c" qitsField="provider">{{
          c.provider
        }}</span>
        <span
          class="font-mono break-all text-fg"
          [attr.title]="c.path"
          [fieldOf]="c"
          qitsField="operationId"
          >{{ c.operationId }}</span
        >
        @if (reaction()) {
          <span class="text-xs text-fg-muted" [fieldOf]="c" [qitsField]="marks.consumer"
            >{{ c.consumer }} reacts</span
          >
        }
        @if (c.via) {
          <span class="text-xs text-fg-muted" [fieldOf]="c" [qitsField]="marks.via"
            >via {{ c.via }}</span
          >
        }
        @if (c.cycle) {
          <qits-badge
            label="cycle"
            tone="warning"
            title="Already on the path from the interaction: named again, not followed"
            [fieldOf]="c"
            [qitsField]="marks.cycle"
            data-cycle
          />
        }
        @if (c.eventsRecorded === false) {
          <qits-badge
            label="events not recorded"
            tone="neutral"
            title="The provider's golden masters do not record what it publishes"
            [fieldOf]="c"
            [qitsField]="marks.eventsRecorded"
            data-events-not-recorded
          />
        }
        @if (c.unresolved) {
          <qits-badge
            label="unresolved"
            tone="danger"
            [fieldOf]="c"
            [qitsField]="marks.unresolved"
            data-unresolved
          />
        }
      </div>
      @if (c.unresolved) {
        <p
          class="m-0 text-xs wrap-anywhere text-danger"
          [fieldOf]="c"
          qitsField="unresolved"
          data-unresolved-reason
        >
          {{ c.unresolved }}
        </p>
      }
      @if (c.states?.length) {
        <p class="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-fg-muted">
          <span [fieldOf]="c" [qitsField]="marks.states">{{
            c.states?.length === 1 ? 'state' : 'states'
          }}</span>
          @for (state of c.states; track state) {
            <a
              class="text-accent no-underline hover:underline"
              [qitsExit]="opening.state"
              [exitParams]="{ slug: slug(), repo: c.provider ?? '', state: stateSlug(state) }"
              [fieldOf]="c"
              [qitsField]="marks.states"
              >{{ state }}</a
            >
          }
        </p>
      }
      @if (c.publishes?.length) {
        <ul
          class="m-0 flex list-none flex-col gap-1 border-l-2 border-line py-0.5 pl-3"
          [attr.aria-label]="'Events ' + c.operationId + ' publishes'"
        >
          @for (event of c.publishes; track event.event) {
            <li class="flex flex-col gap-1" [qitsEntity]="event" entityKey="event" data-event>
              <span class="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span class="text-xs text-fg-muted">publishes</span>
                <a
                  class="font-mono font-semibold text-accent no-underline hover:underline"
                  [qitsExit]="opening.events"
                  [exitParams]="{ slug: slug() }"
                  [exitQueryParams]="{ name: event.event }"
                  [fieldOf]="event"
                  qitsField="event"
                  >{{ event.event }}</a
                >
                @if (event.cycle) {
                  <qits-badge
                    label="cycle"
                    tone="warning"
                    title="Already on the path from the interaction: named again, not followed"
                    [fieldOf]="event"
                    [qitsField]="marks.cycle"
                    data-cycle
                  />
                }
                @if (!event.reactions?.length) {
                  <span
                    class="text-xs text-fg-muted"
                    [fieldOf]="event"
                    [qitsField]="marks.reactions"
                    >nobody reacts</span
                  >
                }
              </span>
              @if (event.reactions?.length) {
                <ul
                  class="m-0 flex list-none flex-col gap-2 border-l-2 border-line py-0.5 pl-3"
                  [attr.aria-label]="'Reactions to ' + event.event"
                >
                  @for (reacting of event.reactions; track $index) {
                    <li app-userflow-call [call]="reacting" [slug]="slug()" [reaction]="true"></li>
                  }
                </ul>
              }
            </li>
          }
        </ul>
      }
      @if (c.calls?.length) {
        <ul
          class="m-0 flex list-none flex-col gap-2 border-l-2 border-line py-0.5 pl-3"
          [attr.aria-label]="'Calls ' + c.operationId + ' makes'"
        >
          @for (child of c.calls; track $index) {
            <li app-userflow-call [call]="child" [slug]="slug()"></li>
          }
        </ul>
      }
    </div>
  `,
})
export class UserflowCall {
  /** The call, as the service answered it, with everything below it. */
  readonly call = input.required<CallDto>();
  /** The open project's slug, the links' param. */
  readonly slug = input.required<string>();
  /** Whether the call reacts to an event: then who makes it is named. */
  readonly reaction = input(false);

  /** A provider state's page, an event's Events page (qits-3318). App-wide: outside `routes/`. */
  protected readonly opening = outcomes('open-userflow-trace-link', {
    state: exit('projects/:slug/components/:repo/contracts/:state'),
    events: exit('projects/:slug/events'),
  });

  protected readonly stateSlug = stateSlug;

  /** The marks over values derived from the call or the event (class constants, as the rule reads). */
  protected readonly marks = MARKS;
}

const MARKS = {
  consumer: { derived: ['consumer'] },
  via: { derived: ['via'] },
  cycle: { derived: ['cycle'] },
  eventsRecorded: { derived: ['eventsRecorded'] },
  unresolved: { derived: ['unresolved'] },
  states: { derived: ['states'] },
  reactions: { derived: ['reactions'] },
} as const;
