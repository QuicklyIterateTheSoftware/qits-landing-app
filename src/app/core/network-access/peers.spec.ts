import { describe, expect, it } from 'vitest';
import {
  ADD_FORBIDDEN,
  addDeviceRefusal,
  DEVICE_NAME_RULE,
  isDeviceName,
  PEER_FILTERS,
  REMOVE_FORBIDDEN,
} from './peers';

describe('peers helpers', () => {
  it('offers all, mine and removed filters', () => {
    expect(PEER_FILTERS).toEqual(['all', 'mine', 'removed']);
  });

  it('validates device names as DNS labels', () => {
    expect(isDeviceName('phone')).toBe(true);
    expect(isDeviceName('pixel-8-pro')).toBe(true);
    expect(isDeviceName('a')).toBe(true);
    expect(isDeviceName('')).toBe(false);
    expect(isDeviceName('-bad')).toBe(false);
    expect(isDeviceName('bad-')).toBe(false);
    expect(isDeviceName('Bad_Name')).toBe(false);
    expect(isDeviceName('a'.repeat(64))).toBe(false);
    expect(DEVICE_NAME_RULE).toContain('DNS label');
  });

  it('formats device refusals', () => {
    expect(addDeviceRefusal(undefined, 403)).toBe(ADD_FORBIDDEN);
    expect(addDeviceRefusal(undefined, 403, REMOVE_FORBIDDEN)).toBe(REMOVE_FORBIDDEN);
    expect(addDeviceRefusal({ message: 'name already taken' }, 409)).toBe('name already taken');
    expect(addDeviceRefusal(undefined, 500)).toBe('The service refused it (HTTP 500).');
    expect(addDeviceRefusal(undefined, undefined)).toBe('The service is unreachable.');
  });
});
