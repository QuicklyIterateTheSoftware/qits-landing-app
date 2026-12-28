import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { QITS_SIGN_IN, qitsResource, QitsTokens } from '@qits/angular';
import { USER_SUBJECTS } from './user-subjects.operations';

/** A person who is neither the signed-in one nor known by name. */
export const ANOTHER_PERSON = 'another person';

/**
 * Names people by their qits-idp subject, a UUID, which is never shown: "you" for the signed-in
 * person (`QitsTokens.user()`), the username where qits-idp lists it (`USER_SUBJECTS`, for admins and
 * the delivery desk), else "another person".
 *
 * The usernames are read once, in the browser, when something that shows another person asks
 * (`want`); a refused or failed read leaves the neutral words. Not read again: no event says an
 * account was renamed.
 */
@Injectable({ providedIn: 'root' })
export class People {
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

  /** Reads the usernames if one of `subjects` is somebody else. */
  want(subjects: readonly (string | null | undefined)[]): void {
    if (subjects.some((subject) => subject && !this.isMe(subject))) this.wanted.set(true);
  }

  /** Whether `subject` is the signed-in person. */
  isMe(subject: string | null | undefined): boolean {
    return !!subject && subject === this.tokens?.user();
  }

  /** "you", the person's username, or {@link ANOTHER_PERSON}. */
  who(subject: string | null | undefined): string {
    if (this.isMe(subject)) return 'you';
    return this.usernames().get(subject ?? '') ?? ANOTHER_PERSON;
  }
}
