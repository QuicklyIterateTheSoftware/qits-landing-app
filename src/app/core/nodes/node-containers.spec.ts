import {
  architectureLabel,
  canGiveUp,
  canStart,
  canStop,
  capabilityList,
  containerMemory,
  containerStateLabel,
  containerTone,
  deleteAtLabel,
  endLabel,
  healthLabel,
  orphanKey,
  orphanSize,
} from './node-containers';

describe('node containers in words', () => {
  const capabilities = {
    gateway: true,
    docker: true,
    dockerSwarm: 'manager' as const,
    dockerReportedAt: null,
    kvm: false,
    architecture: '',
  };

  it('says what a node can do, and an architecture not reported yet', () => {
    expect(capabilityList(capabilities)).toEqual([
      { label: 'gateway', on: true },
      { label: 'Docker', on: true },
      { label: 'swarm manager', on: true },
      { label: 'KVM', on: false },
    ]);
    expect(capabilityList({ ...capabilities, dockerSwarm: 'none' })[2]).toEqual({
      label: 'no swarm',
      on: false,
    });
    expect(architectureLabel(capabilities)).toBe('not reported yet');
    expect(architectureLabel({ ...capabilities, architecture: 'arm64' })).toBe('arm64');
  });

  it('tones a state, and says what a container on an away node most probably is', () => {
    expect(containerTone({ state: 'running', exitCode: null })).toBe('ok');
    expect(containerTone({ state: 'exited', exitCode: 0 })).toBe('neutral');
    expect(containerTone({ state: 'exited', exitCode: 137 })).toBe('failed');
    expect(containerTone({ state: 'node-away', exitCode: null })).toBe('failed');
    expect(containerStateLabel({ state: 'node-away', lastState: 'running' })).toBe(
      'node away (was running)',
    );
    expect(containerStateLabel({ state: 'node-away', lastState: null })).toBe('node away');
    expect(containerStateLabel({ state: 'pulling', lastState: null })).toBe('pulling');
  });

  it('says its health, how it ended and its memory', () => {
    expect(healthLabel({ health: 'none' })).toBeNull();
    expect(healthLabel({ health: 'unhealthy' })).toBe('unhealthy');
    expect(endLabel({ exitCode: null, outOfMemory: false })).toBe('');
    expect(endLabel({ exitCode: 137, outOfMemory: true })).toBe('exit 137, out of memory');
    expect(containerMemory({ memoryMb: 6144, memoryUsedBytes: null })).toBe('6144 MiB');
    expect(containerMemory({ memoryMb: 2048, memoryUsedBytes: 536870912 })).toBe(
      '512 MiB of 2048 MiB',
    );
  });

  it('offers the verbs that apply', () => {
    expect(canStart({ state: 'exited', wanted: 'running' })).toBe(true);
    expect(canStart({ state: 'gone', wanted: 'running' })).toBe(true);
    expect(canStart({ state: 'running', wanted: 'running' })).toBe(false);
    expect(canStart({ state: 'stopped', wanted: 'ended' })).toBe(false);
    expect(canStop({ wanted: 'running' })).toBe(true);
    expect(canStop({ wanted: 'stopped' })).toBe(false);
    expect(canGiveUp({ wanted: 'stopped' })).toBe(true);
    expect(canGiveUp({ wanted: 'ended' })).toBe(false);
  });

  it('says when an orphan goes, its size and its key', () => {
    expect(deleteAtLabel({ deleteAt: null })).toBe('never');
    expect(deleteAtLabel({ deleteAt: '2026-01-08T00:00:00Z' })).toBe('2026-01-08 00:00 UTC');
    expect(orphanSize({ sizeBytes: null })).toBe('–');
    expect(orphanSize({ sizeBytes: 73400320 })).toBe('70.0 MiB');
    expect(
      orphanKey({ kind: 'volume', id: 'a', node: { target: 'laptop' } } as Parameters<
        typeof orphanKey
      >[0]),
    ).toBe('laptop/volume/a');
  });
});
