import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { exit, outcomes } from '@qits/angular';
import type { RefLink } from '$core/refs/ref-kinds';
import { AgentNames } from '$core/workspaces/agent-names';
import { QitsTextRef } from '$ui/components/work-refs/text-ref';

/**
 * Who did something, inside a text (qits-5274): an agent by its readable name (`developer`,
 * `qits-12's agent`), linked to its page, with the stored name as the tooltip; anybody else, and an
 * agent that is not known (yet), by the stored name as text. The agent is found by `agentId`
 * (`AgentNames`), never by its name.
 */
@Component({
  selector: 'app-agent-name',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsTextRef],
  host: { class: 'inline break-words' },
  template: `@if (link(); as to) {
      <qits-text-ref [text]="shown()" [link]="to" [title]="name()" />
    } @else if (agent()) {
      <span [title]="name()">{{ shown() }}</span>
    } @else {
      <ng-container>{{ name() }}</ng-container>
    }`,
})
export class AgentName {
  private readonly names = inject(AgentNames);
  private readonly opening = outcomes('open-acting-agent', {
    agent: exit('projects/:slug/releases/agents/:agentId'),
  });

  /** The name as it was stored: a person's, a service's, or that of an agent's token. */
  readonly name = input.required<string>();
  /** The agent the name belongs to; null for anybody else. */
  readonly agentId = input.required<string | null>();
  /** The slug of the project the text is about, for an agent that names none. */
  readonly project = input<string | null | undefined>(undefined);
  /** False inside a link or a button, where no link may be: the readable name is then text. */
  readonly linked = input(true);

  protected readonly agent = computed(() => {
    const id = this.agentId();
    return id ? this.names.of(id)() : undefined;
  });
  protected readonly shown = computed(() => this.agent()?.name ?? this.name());
  protected readonly link = computed((): RefLink | undefined => {
    const agent = this.agent();
    const agentId = this.agentId();
    const slug = agent?.project ?? this.project();
    return agent && agentId && slug && this.linked()
      ? { exit: this.opening.agent, params: { slug, agentId } }
      : undefined;
  });
}
