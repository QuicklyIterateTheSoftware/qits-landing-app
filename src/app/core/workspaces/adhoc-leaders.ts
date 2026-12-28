import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { QITS_SIGN_IN, qitsResource, QitsTokens } from '@qits/angular';
import { USER_SUBJECTS } from '$core/idp/user-subjects.operations';
import { isAdhoc, type AdhocLed } from './adhoc';

/** Who leads an ad-hoc agent, when neither the signed-in person nor a known name. */
export const ANOTHER_PERSON = 'another person';

/**
 * Who leads an ad-hoc agent or workspace (qits-4758), for the pages and menus that show one. The
 * service names the leader by qits-idp subject, a UUID, which is never shown: it is "you" for the
 * signed-in person (`QitsTokens.user()`), the person's username where qits-idp lists it
 * (`USER_SUBJECTS`, for admins and the delivery desk), else "another person".
 *
 * The usernames are read once, in the browser, when something that shows another person's agent
 * asks (`want`); a refused or failed read leaves the neutral words. Not read again: no event says
 * an account was renamed.
 */
@Injectable({ providedIn: 'root' })
export class AdhocLeaders {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  // Without a sign-in (a component's own spec) nobody is signed in.
  private readonly tokens = inject(QITS_SIGN_IN, { optional: true }) ? inject(QitsTokens) : null;
  private readonly wanted = signal(false);

  private readonly subjects = qitsResource(USER_SUBJECTS, () =>
    this.browser && this.wanted() ? {} : undefined,
  );

  private readonly usernames = computed(
    (): ReadonlyMap<string, string> =>
      new Map(
        (this.subjects.hasValue() ? (this.subjects.value() ?? []) : []).flatMap((person) =>
          person.subject && person.username ? [[person.subject, person.username] as const] : [],
        ),
      ),
  );

  /** Reads the usernames if one of `shown` is led by somebody else. */
  want(shown: readonly (AdhocLed | null | undefined)[]): void {
    if (shown.some((led) => led?.leader && !this.opens(led))) this.wanted.set(true);
  }

  /** Whether the signed-in person leads it. */
  leads(led: AdhocLed | null | undefined): boolean {
    return isAdhoc(led) && !!led?.leader && led.leader === this.tokens?.user();
  }

  /**
   * Whether the signed-in person may open its chat, files and terminal and prompt it: for an
   * ad-hoc one only its leader, for any other the service's roles decide.
   */
  opens(led: AdhocLed | null | undefined): boolean {
    return !isAdhoc(led) || this.leads(led);
  }

  /** Who leads it: "you", the person's username, or {@link ANOTHER_PERSON}. */
  who(led: AdhocLed | null | undefined): string {
    if (this.leads(led)) return 'you';
    return this.usernames().get(led?.leader ?? '') ?? ANOTHER_PERSON;
  }
}
