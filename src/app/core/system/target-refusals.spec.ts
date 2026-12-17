import { QitsApiError, QitsOfflineError } from '@qits/angular';
import {
  explainTargetRefusal,
  isCeilingRefusal,
  isReleaseMemoryRefusal,
  isReserveRefusal,
  isSlotsSettingRefusal,
  isSlotsRefusal,
  RELEASE_MEMORY_EXCEEDS_MEMORY,
  SLOTS_EXCEED_MEMORY,
  targetRefusalOf,
  targetRefusalText,
} from './target-refusals';

const OPERATION = {
  provider: 'qits-system-goservice',
  operationId: 'deleteTarget',
  method: 'DELETE',
} as const;

/** A refusal as qits-system answers it, the body of `a declared target`'s 409 recordings. */
const refused = (status: number, body?: unknown) => new QitsApiError(status, body, OPERATION);

describe('targetRefusalOf (qits-2351)', () => {
  it('reads the status, code and message of an error answer', () => {
    expect(
      targetRefusalOf(
        refused(409, { code: 'TARGET_UNAVAILABLE', message: 'Target lab is not connected' }),
      ),
    ).toEqual({ status: 409, code: 'TARGET_UNAVAILABLE', message: 'Target lab is not connected' });
  });

  it('keeps no field the body does not carry as text', () => {
    expect(targetRefusalOf(refused(403, null))).toEqual({
      status: 403,
      code: undefined,
      message: undefined,
    });
    expect(targetRefusalOf(refused(500, { code: 7, message: ' ' }))).toEqual({
      status: 500,
      code: undefined,
      message: undefined,
    });
  });

  it('says an offline write was never sent, and anything else had no answer', () => {
    expect(targetRefusalOf(new QitsOfflineError('offline'))).toEqual({ status: 0, offline: true });
    expect(targetRefusalOf(new Error('network'))).toEqual({ status: 0 });
  });
});

describe('explainTargetRefusal (qits-2351)', () => {
  it.each([
    ['TARGET_NAME_TAKEN', 'A target with this name exists.'],
    ['RESERVATIONS_EXCEED_TOTAL', 'The reservations add up to more slots than the target has.'],
    ['MAXIMUM_BELOW_RESERVATION', 'A slot type’s maximum is below its reservation.'],
    ['TARGET_BUSY', 'This target still holds a lease that has not ended.'],
    ['TARGET_UNAVAILABLE', 'The target’s runner is not connected.'],
    ['SIGN_IN_RUNNING', 'A sign-in for this harness is already running.'],
    ['SIGN_IN_NOT_AWAITING_CODE', 'The sign-in is not waiting for a code any more.'],
    ['SIGN_IN_NOT_FOUND', 'This sign-in is gone: start again.'],
    ['UNKNOWN_MIRROR', 'qits-system has no reset for this mirror.'],
  ])('says %s in its own sentence', (code, sentence) => {
    expect(explainTargetRefusal({ status: 409, code, message: 'raw' }, 'do it')).toBe(sentence);
  });

  it('says SLOTS_EXCEED_MEMORY in the service’s own words, which name the limit (qits-2581)', () => {
    const message =
      'target workstation holds at most 3 CI lease(s) of 6 GiB (29.2 GiB less the 8 GiB builder), not 6';
    const refusal = { status: 400, code: SLOTS_EXCEED_MEMORY, message };
    expect(isSlotsRefusal(refusal)).toBe(true);
    expect(explainTargetRefusal(refusal, 'save the target')).toBe(message);
    expect(
      explainTargetRefusal({ status: 400, code: SLOTS_EXCEED_MEMORY }, 'save the target'),
    ).toBe('The target’s memory can never hold these slot settings.');
    expect(isSlotsRefusal({ status: 409, code: 'RESERVATIONS_EXCEED_TOTAL' })).toBe(false);
  });

  it('says an unreadable node memory reserve in the service’s own words (qits-2939)', () => {
    const message =
      'A node memory reserve is a docker size (plain bytes, or b/k/m/g in any case, such as 10g),' +
      ' or null for the global reserve; not "9p"';
    const refusal = { status: 400, message };
    expect(isReserveRefusal(refusal)).toBe(true);
    expect(explainTargetRefusal(refusal, 'save the target')).toBe(message);
    expect(
      isReserveRefusal({ status: 400, message: 'A description is at most 200 characters' }),
    ).toBe(false);
    expect(isReserveRefusal({ status: 400, code: SLOTS_EXCEED_MEMORY, message })).toBe(false);
    expect(isReserveRefusal({ status: 409, message })).toBe(false);
  });

  it('says a slots setting out of range in the service’s own words (qits-2940)', () => {
    const message = 'A slots setting is between 0 and 1024, or null for none, not 2000';
    const refusal = { status: 400, message };
    expect(isSlotsSettingRefusal(refusal)).toBe(true);
    expect(explainTargetRefusal(refusal, 'save the target')).toBe(message);
    const typed =
      'A slots setting is a whole number between 0 and 1024, or null for none; not "two"';
    expect(explainTargetRefusal({ status: 400, message: typed }, 'save the target')).toBe(typed);
    expect(isSlotsSettingRefusal({ status: 400, code: SLOTS_EXCEED_MEMORY, message })).toBe(false);
    expect(isSlotsSettingRefusal({ status: 409, message })).toBe(false);
    expect(
      isSlotsSettingRefusal({ status: 400, message: 'A description is at most 200 characters' }),
    ).toBe(false);
  });

  it('says a refusal under the ceiling when it is about the ceiling a Save sent (qits-2940)', () => {
    const setting = { status: 400, message: 'A slots setting is between 0 and 1024, not 2000' };
    const total = {
      status: 409,
      code: 'RESERVATIONS_EXCEED_TOTAL',
      message: "The reservations sum to 2, above the 1 slot(s) of target lab's total",
    };
    expect(isCeilingRefusal(setting, false)).toBe(true);
    expect(isCeilingRefusal(total, true)).toBe(true);
    // Reservations raised with the ceiling untouched: said on the card, as before.
    expect(isCeilingRefusal(total, false)).toBe(false);
    expect(explainTargetRefusal(total, 'save the target')).toBe(
      'The reservations add up to more slots than the target has.',
    );
    expect(isCeilingRefusal({ status: 400, code: SLOTS_EXCEED_MEMORY }, true)).toBe(false);
  });

  it('says refused release memory in the service’s own words, which name the limit (qits-3532)', () => {
    const above = {
      status: 400,
      code: RELEASE_MEMORY_EXCEEDS_MEMORY,
      message:
        'Target lab holds at most 7000 MB of release memory (its memory less its node memory reserve), not 8000',
    };
    expect(isReleaseMemoryRefusal(above)).toBe(true);
    expect(explainTargetRefusal(above, 'save the target')).toBe(above.message);
    expect(explainTargetRefusal({ status: 400, code: RELEASE_MEMORY_EXCEEDS_MEMORY }, 'save')).toBe(
      'The target’s memory cannot hold this much release memory.',
    );
    const unreadable = {
      status: 400,
      message: 'A release memory is a whole number of MB, or null for none; not "8g"',
    };
    expect(isReleaseMemoryRefusal(unreadable)).toBe(true);
    expect(explainTargetRefusal(unreadable, 'save the target')).toBe(unreadable.message);
    expect(isReleaseMemoryRefusal({ status: 400, message: 'A node memory reserve is …' })).toBe(
      false,
    );
    expect(isReleaseMemoryRefusal({ status: 403 })).toBe(false);
  });

  it('says a 403 needs an admin role', () => {
    expect(explainTargetRefusal({ status: 403 }, 'delete the target')).toBe(
      'This needs an admin role.',
    );
  });

  it('says a 503 is commissioning being unavailable, in the service’s words when given', () => {
    expect(explainTargetRefusal({ status: 503 }, 'declare the target')).toBe(
      'Commissioning targets is unavailable right now.',
    );
    expect(
      explainTargetRefusal({ status: 503, message: 'RUNNER_PLANE_UNCONFIGURED' }, 'declare'),
    ).toBe('Commissioning targets is unavailable right now — RUNNER_PLANE_UNCONFIGURED.');
  });

  it('says anything else generically, with the status and the message', () => {
    expect(explainTargetRefusal({ status: 400, message: 'slots outside 0..1024' }, 'rotate')).toBe(
      'Could not rotate — 400 slots outside 0..1024.',
    );
    expect(explainTargetRefusal({ status: 500, code: 'OTHER' }, 'save')).toBe(
      'Could not save — 500.',
    );
    expect(explainTargetRefusal({ status: 0 }, 'save')).toBe(
      'Could not save — the service is unreachable.',
    );
    expect(explainTargetRefusal({ status: 0, offline: true }, 'save')).toBe(
      'Could not save — this browser is offline; nothing was sent.',
    );
  });

  it('reads and says a failed run at once', () => {
    expect(targetRefusalText(refused(409, { code: 'TARGET_BUSY' }), 'delete the target')).toBe(
      'This target still holds a lease that has not ended.',
    );
  });
});
