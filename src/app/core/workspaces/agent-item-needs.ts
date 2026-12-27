import { isPlatformBrowser } from '@angular/common';
import { computed, inject, PLATFORM_ID, type Signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { payloadIds } from '$core/events/refresh-on';
import type { ItemNeeds } from '$core/work/work-detail.consumes';
import { NEED_EVENTS, WORK_EVENTS, WORK_REFRESH_DEBOUNCE_MS } from '$core/work/selected-work';
import { ITEM_NEEDS } from '$core/work/work.operations';
import { mayWaitOnNeeds, type NeedsAgent } from './agent-labels';

/**
 * The item of `agent` with its needs, as far as they can say what the agent waits on (qits-2494):
 * read by the item's id, whatever project is open (qits-5418), and only while the agent neither
 * works nor declared a wait of its own ({@link mayWaitOnNeeds}). Undefined until it answered, and
 * after a failed read: then the agent shows as without needs. In the browser only; call it in an
 * injection context.
 *
 * Staleness (qits-1270): `EntityTransitioned` and `WorkNeedMet` naming the item or an item it needs.
 */
export function agentItemNeeds(
  agent: Signal<NeedsAgent | null | undefined>,
): Signal<ItemNeeds | undefined> {
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  // A string, so an agent read again reads its unchanged item no second time.
  const qualifiedId = computed(() => {
    const known = agent();
    return browser && known && mayWaitOnNeeds(known) ? known.entityId?.trim() : undefined;
  });
  const item: Signal<ItemNeeds | undefined> = computed(() =>
    read.hasValue() ? read.value() : undefined,
  );
  const read = qitsResource(
    ITEM_NEEDS,
    () => {
      const id = qualifiedId();
      return id ? { path: { qualifiedId: id } } : undefined;
    },
    {
      refreshOn: {
        names: [...WORK_EVENTS, ...NEED_EVENTS],
        when: (event) => {
          const shown = [qualifiedId(), ...(item()?.needs ?? []).map((need) => need.qualifiedId)];
          return payloadIds(event).qualifiedIds.some((id) => shown.includes(id));
        },
        debounceMs: WORK_REFRESH_DEBOUNCE_MS,
      },
    },
  );
  return item;
}
