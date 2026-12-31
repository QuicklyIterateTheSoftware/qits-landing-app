import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { QITS_SIGN_IN, qitsResource, QitsTokens } from '@qits/angular';
import { USER_SUBJECTS } from './user-subjects.operations';

/** A person who is neither the signed-in one nor known by name. */
export const ANOTHER_PERSON = 'another person';

/** A qits-idp user subject: a canonical UUID. */
const USER_SUBJECT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` has the shape of a qits-idp user subject (a UUID). */
export function isUserSubject(value: string | null | undefined): value is string {
  return !!value && USER_SUBJECT.test(value);
}

/**
 * Names people by their qits-idp subject, a UUID: `who()` yields "you" for the signed-in person
 * (`QitsTokens.user()`), the username where qits-idp lists it (`USER_SUBJECTS`, for admins and the
 * delivery desk), else "another person"; `username()` resolves any known subject (the signed-in
 * person's too) to its username alone.
 *
 * The usernames are read once, in the browser, when a caller asks (`want` or `wantUsernames`); a
 * refused or failed read leaves no usernames. Not read again: no event says an account was renamed.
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

  private readonly usernames = computed((): ReadonlyMap<string, string> => {
    const bySubject = new Map<string, string>();
    for (const person of this.subjects.hasValue() ? (this.subjects.value() ?? []) : []) {
      if (!person.subject || !person.username) continue;
      bySubject.set(person.subject, person.username);
      if (USER_SUBJECT.test(person.subject)) {
        bySubject.set(person.subject.toLowerCase(), person.username);
      }
    }
    return bySubject;
  });

  /** Reads the usernames if one of `subjects` is somebody else. */
  want(subjects: readonly (string | null | undefined)[]): void {
    if (subjects.some((subject) => subject && !this.isMe(subject))) this.wanted.set(true);
  }

  /** Reads the usernames, including when the only subject shown is the signed-in person's. */
  wantUsernames(): void {
    this.wanted.set(true);
  }

  /** Whether `subject` is the signed-in person. */
  isMe(subject: string | null | undefined): boolean {
    return !!subject && subject === this.tokens?.user();
  }

  /** The person's username for `subject`, or undefined while unread or unknown (never "you"). */
  username(subject: string | null | undefined): string | undefined {
    if (!subject) return undefined;
    return this.usernames().get(subject) ?? this.usernames().get(subject.toLowerCase());
  }

  /** "you", the person's username, or {@link ANOTHER_PERSON}. */
  who(subject: string | null | undefined): string {
    if (this.isMe(subject)) return 'you';
    return this.username(subject) ?? ANOTHER_PERSON;
  }
}
