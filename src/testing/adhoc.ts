import type { Provider } from '@angular/core';
import { QITS_SIGN_IN, QitsTokens } from '@qits/angular';

/** The signed-in person's subject ({@link provideSignedInAs}), and somebody else's. */
export const ME = '00000000-0000-4000-8000-0000000000aa';
export const SOMEBODY = '00000000-0000-4000-8000-0000000000bb';

/** qits-idp's list of people (`listUserSubjects`), which names an ad-hoc agent's leader. */
export const SUBJECTS_URL = '/idp/api/user-subjects';

/** A sign-in whose token names `subject`; no call is made for it. */
export const provideSignedInAs = (subject = ME): Provider[] => [
  { provide: QITS_SIGN_IN, useValue: {} },
  { provide: QitsTokens, useValue: { user: () => subject } },
];

const FOX = {
  agentId: '00000000-0000-4000-8000-0000000000a1',
  workspaceRowId: 1,
  workId: '',
  entityId: null,
  wrapperBranch: 'external/fox',
  state: 'ACTIVE',
  runState: 'RUNNING',
  phase: 'READY',
  slot: 'HELD',
  kind: 'ADHOC',
  name: 'fox',
  adhoc: true,
  leader: ME,
  host: 'contract-laptop',
  waits: [],
};

/**
 * An ad-hoc agent (qits-4758), running on its leader's machine; written out, as qits-workspaces'
 * golden masters hold none in `listAgents` or `getAgent` yet. `waiting` and `stopped` make it one
 * that does not run.
 */
export const adhocAgent = (extra: object = {}): typeof FOX => ({ ...FOX, ...extra });
export const waiting = { phase: 'QUEUED', slot: 'QUEUED', host: undefined };
export const stopped = { runState: 'STOPPED', phase: null, slot: 'NONE' };
