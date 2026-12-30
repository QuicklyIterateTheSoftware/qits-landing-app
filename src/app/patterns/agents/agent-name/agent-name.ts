import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { exit, outcomes } from '@qits/angular';
import { isUserSubject, People } from '$core/idp/people';
import type { RefLink } from '$core/refs/ref-kinds';
import { AgentNames } from '$core/workspaces/agent-names';
import { QitsTextRef } from '$ui/components/work-refs/text-ref';

/**
 * Who did something, inside a text (qits-5274): an agent by its readable name (`developer`,
 * `qits-12's agent`), linked to its page, with its identifier or else the stored name as the tooltip;
 * a person stored by their qits-idp user UUID by their username (`People`, never "you"), linked to
 * their page (`people/:userId`), with the UUID as the tooltip; anybody else, and an agent that is
 * not known (yet), by the stored name as text. The agent is found by `agentId` (`AgentNames`),
 * never by its name.
 */
@Component({
  selector: 'app-agent-name',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsTextRef],
  host: { class: 'inline break-words' },
  template: `@if (link(); as to) {
      <qits-text-ref [text]="shown()" [link]="to" [title]="tooltip()" />
    } @else if (agent()) {
      <span [title]="tooltip()">{{ shown() }}</span>
    } @else if (person(); as username) {
      <span [title]="name()">{{ username }}</span>
    } @else {
      <ng-container>{{ name() }}</ng-container>
    }`,
})
export class AgentName {
  private readonly names = inject(AgentNames);
  private readonly people = inject(People);
  private readonly opening = outcomes('open-acting-agent', {
    agent: exit('agents/:agentId'),
  });
  private readonly openingPerson = outcomes('open-acting-person', {
    person: exit('people/:userId'),
  });

  /** The name as it was stored: a person's, a service's, or that of an agent's token. */
  readonly name = input.required<string>();
  /** The agent the name belongs to; null for anybody else. */
  readonly agentId = input.required<string | null>();
  /** False inside a link or a button, where no link may be: the readable name is then text. */
  readonly linked = input(true);

  constructor() {
    effect(() => {
      if (!this.agentId() && isUserSubject(this.name())) {
        this.people.wantUsernames();
      }
    });
  }

  protected readonly agent = computed(() => {
    const id = this.agentId();
    return id ? this.names.of(id)() : undefined;
  });
  protected readonly person = computed(() => {
    if (this.agentId()) return undefined;
    const stored = this.name();
    return isUserSubject(stored) ? this.people.username(stored) : undefined;
  });
  protected readonly shown = computed(() => this.agent()?.name ?? this.person() ?? this.name());
  protected readonly tooltip = computed(() => this.agent()?.identifier ?? this.name());
  protected readonly link = computed((): RefLink | undefined => {
    if (!this.linked()) return undefined;
    const agent = this.agent();
    const agentId = this.agentId();
    if (agent && agentId) {
      return { exit: this.opening.agent, params: { agentId } };
    }
    const stored = this.name();
    if (!agentId && isUserSubject(stored)) {
      return { exit: this.openingPerson.person, params: { userId: stored } };
    }
    return undefined;
  });
}
