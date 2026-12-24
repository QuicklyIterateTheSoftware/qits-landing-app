import { computed, inject, type Signal } from '@angular/core';
import { SelectedProject } from '$core/projects/selected-project';
import type { FinishButtonState } from '$ui/components/finish-button/finish-button';
import { finishable } from './work.consumes';
import { WorkMoves } from './work-moves';
import type { WorkNode } from './work-tree';

/** The finish button's state for one node, and what its click does. */
export interface FinishControl {
  /** A VERIFIED epic or ticket of the list's own phase (not context). */
  readonly shown: Signal<boolean>;
  readonly state: Signal<FinishButtonState>;
  /** Hides the item at once and moves it to DONE later, unless undone (`WorkMoves.finishLater`). */
  finish(): void;
}

/**
 * The finish button of `node` in the Acceptance list, in the open project. Call it in an injection context
 * (a field initializer of the card that draws the button).
 */
export function finishControl(node: Signal<WorkNode>): FinishControl {
  const moves = inject(WorkMoves);
  const selected = inject(SelectedProject);
  return {
    shown: computed(() => !node().context && finishable(node().entry)),
    state: computed(() => {
      const id = node().entry.qualifiedId;
      return (id && moves.finishing()[id]) || 'idle';
    }),
    finish: () => {
      const projectId = selected.project()?.slug;
      if (projectId) moves.finishLater(projectId, node().entry);
    },
  };
}
