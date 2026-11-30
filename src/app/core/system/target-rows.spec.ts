import {
  draftOf,
  loginCommandOf,
  loginOf,
  loginTone,
  dockerSize,
  memoryLine,
  nodeMemoryLine,
  optionalSlots,
  reserveBytes,
  reserveLine,
  reserveValid,
  slotCount,
  slotLines,
  slotsInUse,
  targetPatch,
} from './target-rows';

/** The slots of `a connected target with leases`' recorded target. */
const LAB = {
  slotsTotal: 6,
  reservations: { ci: 2, workspace: 2, desk: 1, agent: 0 },
  maximums: { ci: null, workspace: 3, desk: null, agent: null },
  used: { ci: 1, workspace: 1, desk: 0, agent: 0 },
};

describe('a target’s card lines (qits-2351)', () => {
  it('lists each slot type’s use, reservation and ceiling', () => {
    expect(slotLines(LAB as never)).toEqual([
      { type: 'ci', used: 1, reserved: 2, maximum: '—' },
      { type: 'workspace', used: 1, reserved: 2, maximum: '3' },
      { type: 'desk', used: 0, reserved: 1, maximum: '—' },
      { type: 'agent', used: 0, reserved: 0, maximum: '—' },
    ]);
    expect(slotLines({} as never).map((line) => line.used)).toEqual([0, 0, 0, 0]);
  });

  it('counts the slots in use against the total', () => {
    expect(slotsInUse(LAB as never)).toBe('2/6 slots in use');
    expect(slotsInUse({ ...LAB, used: { ...LAB.used, agent: 2 } } as never)).toBe(
      '4/6 slots in use',
    );
  });

  it('reads a harness’s sign-in, UNKNOWN when unsaid, and its tone', () => {
    const row = { login: { claude: 'PRESENT', kimi: 'ABSENT' } } as never;
    expect(loginOf(row, 'claude')).toBe('PRESENT');
    expect(loginOf(row, 'other')).toBe('UNKNOWN');
    expect(loginTone('PRESENT')).toBe('ok');
    expect(loginTone('ABSENT')).toBe('failed');
    expect(loginTone('UNKNOWN')).toBe('waiting');
  });

  it('picks each harness’s manual command', () => {
    const row = { loginCommand: 'docker run claude', kimiLoginCommand: null } as never;
    expect(loginCommandOf(row, 'claude')).toBe('docker run claude');
    expect(loginCommandOf(row, 'kimi')).toBeUndefined();
  });

  it('says the node’s memory only when the runner reported some', () => {
    expect(memoryLine({ memory: null } as never)).toBeUndefined();
    expect(
      memoryLine({
        memory: {
          nodeOomKills: null,
          kernelOomKills: null,
          memoryMaxBytes: null,
          reportedAt: null,
        },
      } as never),
    ).toBeUndefined();
    expect(
      memoryLine({
        memory: { nodeOomKills: 1, kernelOomKills: 5, memoryMaxBytes: 8 * 1024 ** 3 },
      } as never),
    ).toBe('1 OOM kill on the node · 5 OOM kills on the host · limit 8.00 GiB');
  });

  it('says the host’s memory, swap and pressure, each only when reported (qits-2939)', () => {
    expect(nodeMemoryLine({ memory: null } as never)).toBeUndefined();
    expect(
      nodeMemoryLine({
        memory: {
          memoryTotalBytes: null,
          memoryAvailableBytes: null,
          swapTotalBytes: null,
          swapFreeBytes: null,
          memoryPressureFullAvg300: null,
          nodeMemoryReserveBytes: 2 * 1024 ** 3,
        },
      } as never),
    ).toBeUndefined();
    expect(
      nodeMemoryLine({
        memory: {
          memoryTotalBytes: 16 * 1024 ** 3,
          memoryAvailableBytes: 9.2 * 1024 ** 3,
          swapTotalBytes: 4 * 1024 ** 3,
          swapFreeBytes: 3 * 1024 ** 3,
          memoryPressureFullAvg300: 0.43,
        },
      } as never),
    ).toBe('16.0 GiB total · 9.20 GiB available · swap 1.00 GiB of 4.00 GiB · pressure 0.4%');
    expect(nodeMemoryLine({ memory: { swapTotalBytes: 0, swapFreeBytes: 0 } } as never)).toBe(
      'no swap',
    );
    // Swap needs both figures; pressure alone still says something.
    expect(
      nodeMemoryLine({
        memory: { swapTotalBytes: 4 * 1024 ** 3, memoryPressureFullAvg300: 0 },
      } as never),
    ).toBe('pressure 0.0%');
  });

  it('says the node memory reserve and whose it is (qits-2939)', () => {
    expect(reserveLine({ memory: null } as never)).toBeUndefined();
    expect(
      reserveLine({
        memory: { nodeMemoryReserveBytes: 9 * 1024 ** 3, nodeMemoryReserveSource: 'TARGET' },
      } as never),
    ).toBe('Node memory reserve 9.00 GiB (this target’s own)');
    expect(
      reserveLine({
        memory: { nodeMemoryReserveBytes: 2 * 1024 ** 3, nodeMemoryReserveSource: 'GLOBAL' },
      } as never),
    ).toBe('Node memory reserve 2.00 GiB (global default)');
    // A service that does not say whose yet.
    expect(reserveLine({ memory: { nodeMemoryReserveBytes: 2 * 1024 ** 3 } } as never)).toBe(
      'Node memory reserve 2.00 GiB',
    );
  });

  it('reads a typed node memory reserve as docker does (qits-2939)', () => {
    expect(reserveBytes('9g')).toBe(9 * 1024 ** 3);
    expect(reserveBytes(' 9G ')).toBe(9 * 1024 ** 3);
    expect(reserveBytes('512MiB')).toBe(512 * 1024 ** 2);
    expect(reserveBytes('1.5 gb')).toBe(1.5 * 1024 ** 3);
    expect(reserveBytes('2048')).toBe(2048);
    expect(reserveBytes('2048b')).toBe(2048);
    expect(reserveBytes('')).toBeUndefined();
    expect(reserveBytes('nine')).toBeUndefined();
    expect(reserveBytes('-1g')).toBeUndefined();
    expect(reserveBytes('9x')).toBeUndefined();
    expect(reserveBytes('99999999p')).toBeUndefined();
    expect(reserveValid('')).toBe(true);
    expect(reserveValid('9g')).toBe(true);
    expect(reserveValid('9 gigs')).toBe(false);
  });

  it('writes bytes as the shortest exact docker size', () => {
    expect(dockerSize(9 * 1024 ** 3)).toBe('9g');
    expect(dockerSize(1536 * 1024 ** 2)).toBe('1536m');
    expect(dockerSize(3 * 1024)).toBe('3k');
    expect(dockerSize(1000)).toBe('1000');
    expect(dockerSize(0)).toBe('0');
  });

  it('reads typed slot counts from 0 to 1024', () => {
    expect(slotCount('')).toBe(0);
    expect(slotCount(' 3 ')).toBe(3);
    expect(slotCount('1024')).toBe(1024);
    expect(slotCount('1025')).toBeUndefined();
    expect(slotCount('-1')).toBeUndefined();
    expect(slotCount('2.5')).toBeUndefined();
    expect(optionalSlots('')).toBeUndefined();
    expect(optionalSlots('5')).toBe(5);
    expect(optionalSlots('x')).toBe(false);
  });
});

describe('targetPatch (qits-2351)', () => {
  const row = {
    description: 'the lab box',
    reservations: { ci: 2, workspace: 2, desk: 1, agent: 0 },
  };

  it('opens the draft with what the target has', () => {
    expect(draftOf(row)).toEqual({
      description: 'the lab box',
      reservations: { ci: '2', workspace: '2', desk: '1', agent: '0' },
      nodeMemoryReserve: '',
    });
  });

  it('sends only what changed, as `a declared target`’s recorded patch', () => {
    const draft = draftOf(row);
    expect(
      targetPatch(row, {
        ...draft,
        description: 'the lab box, rebuilt',
        reservations: { ...draft.reservations, desk: '0' },
      }),
    ).toEqual({ description: 'the lab box, rebuilt', reservations: { desk: 0 } });
    expect(targetPatch(row, { ...draft, description: '' })).toEqual({ description: '' });
  });

  it('edits an agent reservation like any other slot type', () => {
    const draft = draftOf(row);
    expect(
      targetPatch(row, { ...draft, reservations: { ...draft.reservations, agent: '2' } }),
    ).toEqual({ reservations: { agent: 2 } });
  });

  it('sends nothing when nothing changed, and refuses a count that is no slot count', () => {
    const draft = draftOf(row);
    expect(targetPatch(row, draft)).toBeUndefined();
    expect(targetPatch(row, { ...draft, reservations: { ...draft.reservations, ci: 'x' } })).toBe(
      false,
    );
  });
});

describe('targetPatch’s node memory reserve (qits-2939)', () => {
  const reservations = { ci: 2, workspace: 2, desk: 1, agent: 0 };
  /** `a connected target with leases`: the global default. */
  const global = {
    description: 'the lab box',
    reservations,
    memory: { nodeMemoryReserveBytes: 2 * 1024 ** 3, nodeMemoryReserveSource: 'GLOBAL' },
  } as never;
  /** `a target with its own memory reserve`: 9 GiB of its own. */
  const own = {
    description: 'the lab box',
    reservations,
    memory: { nodeMemoryReserveBytes: 9 * 1024 ** 3, nodeMemoryReserveSource: 'TARGET' },
  } as never;

  it('opens with the target’s own reserve as a docker size, empty on the global default', () => {
    expect(draftOf(own).nodeMemoryReserve).toBe('9g');
    expect(draftOf(global).nodeMemoryReserve).toBe('');
  });

  it('sends a typed reserve, trimmed, as `a connected target`’s recorded patch', () => {
    expect(targetPatch(global, { ...draftOf(global), nodeMemoryReserve: ' 9g ' })).toEqual({
      nodeMemoryReserve: '9g',
    });
    expect(targetPatch(own, { ...draftOf(own), nodeMemoryReserve: '12g' })).toEqual({
      nodeMemoryReserve: '12g',
    });
  });

  it('clears the own reserve with null, as `a target with its own memory reserve`’s patch', () => {
    expect(targetPatch(own, { ...draftOf(own), nodeMemoryReserve: ' ' })).toEqual({
      nodeMemoryReserve: null,
    });
  });

  it('sends nothing for an unchanged reserve, or an empty one on the global default', () => {
    expect(targetPatch(own, draftOf(own))).toBeUndefined();
    expect(targetPatch(own, { ...draftOf(own), nodeMemoryReserve: ' 9g' })).toBeUndefined();
    expect(targetPatch(global, draftOf(global))).toBeUndefined();
    expect(
      targetPatch(global, { ...draftOf(global), description: 'rebuilt', nodeMemoryReserve: '' }),
    ).toEqual({ description: 'rebuilt' });
  });

  it('refuses a reserve that is no docker size', () => {
    expect(targetPatch(global, { ...draftOf(global), nodeMemoryReserve: '9 gigs' })).toBe(false);
  });
});
