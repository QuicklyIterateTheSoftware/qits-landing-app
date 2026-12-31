import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { QitsDomainEvent } from '@qits/angular';
import { FakeLiveStreams } from '../../../testing/live-release';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { DEVICE_EVENTS, NODES_EVENTS, SERVICE_EVENTS } from './nodes-events';
import { followNodes, nodesRefresh, type FollowedNodes } from './nodes-live';

describe('followNodes (nodes-104)', () => {
  let streams: FakeLiveStreams;
  let nodes: FollowedNodes;
  beforeEach(() => {
    streams = new FakeLiveStreams();
    TestBed.configureTestingModule({ providers: [streams.provider, provideTestPlatformOrigins()] });
    nodes = TestBed.runInInjectionContext(() => followNodes());
    TestBed.tick();
  });

  /** Which of `names` a read that follows the nodes counts now. */
  const counted = (names: readonly string[]) => {
    const { when } = nodesRefresh(nodes, names);
    return names.filter((name) => when!({ name } as QitsDomainEvent));
  };

  it('shares one connection, and tells the ids of the nodes that changed', () => {
    const second = TestBed.runInInjectionContext(() => followNodes());
    expect(second()).toBe(nodes());
    expect(streams.opened.map(({ url }) => url)).toEqual(['/nodes/api/live?of=nodes']);
    const told: (readonly string[])[] = [];
    nodes()!.live.changed.subscribe((ids) => told.push(ids));
    streams.open()[0].tell({ kind: 'ready' }, { kind: 'nodes', ids: ['a', 'b'] }, { kind: 'ping' });
    expect(told).toEqual([['a', 'b']]);
  });

  it('takes the place of the events that say the same, and of no other', () => {
    streams.open()[0].tell({ kind: 'ready' });
    expect(counted(NODES_EVENTS)).toEqual([]);
    expect(counted(DEVICE_EVENTS)).toEqual(['DeviceRemoved', 'PeerRevoked']);
    expect(counted(SERVICE_EVENTS)).toEqual(['DeploymentActive', 'DeploymentFailed']);
  });

  it.each(['node', 'container', 'service'])(
    'counts all events after a frame of the kind %s: an older nodes-control knows no such stream',
    (kind) => {
      streams.open()[0].tell({ kind, id: 'x', row: {} }, { kind: 'ready' });
      expect(nodes()!.mode()).toBe('away');
      expect(streams.open()).toHaveLength(0);
      expect(counted(NODES_EVENTS)).toEqual([...NODES_EVENTS]);
    },
  );

  it.each([400, 503])('counts all events after a refusal with %i', (status) => {
    streams.open()[0].fail(status);
    expect(counted(DEVICE_EVENTS)).toEqual([...DEVICE_EVENTS]);
  });
});

describe('followNodes gating (qits-6098)', () => {
  it('opens no live stream while inactive and opens it once active', () => {
    const streams = new FakeLiveStreams();
    TestBed.configureTestingModule({ providers: [streams.provider, provideTestPlatformOrigins()] });
    const active = signal(false);
    const followed = TestBed.runInInjectionContext(() => followNodes(active));
    TestBed.tick();
    expect(followed()).toBeUndefined();
    expect(streams.opened).toHaveLength(0);

    active.set(true);
    TestBed.tick();
    expect(followed()).toBeDefined();
    expect(streams.opened.map(({ url }) => url)).toEqual(['/nodes/api/live?of=nodes']);
  });
});
