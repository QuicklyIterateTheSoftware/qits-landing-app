import { inject, Injectable } from '@angular/core';
import { People } from '$core/idp/people';
import { isAdhoc, type AdhocLed } from './adhoc';

/**
 * Who leads an ad-hoc agent or workspace (qits-4758), for the pages and menus that show one. The
 * service names the leader by qits-idp subject, which `People` turns into "you", a username or
 * "another person"; it reads the usernames when something that shows another person's agent asks
 * (`want`).
 */
@Injectable({ providedIn: 'root' })
export class AdhocLeaders {
  private readonly people = inject(People);

  /** Reads the usernames if one of `shown` is led by somebody else. */
  want(shown: readonly (AdhocLed | null | undefined)[]): void {
    this.people.want(shown.flatMap((led) => (led?.leader && !this.opens(led) ? led.leader : [])));
  }

  /** Whether the signed-in person leads it. */
  leads(led: AdhocLed | null | undefined): boolean {
    return isAdhoc(led) && this.people.isMe(led?.leader);
  }

  /**
   * Whether the signed-in person may open its chat, files and terminal and prompt it: for an
   * ad-hoc one only its leader, for any other the service's roles decide.
   */
  opens(led: AdhocLed | null | undefined): boolean {
    return !isAdhoc(led) || this.leads(led);
  }

  /** Who leads it: "you", the person's username, or "another person". */
  who(led: AdhocLed | null | undefined): string {
    return this.leads(led) ? 'you' : this.people.who(led?.leader);
  }
}
