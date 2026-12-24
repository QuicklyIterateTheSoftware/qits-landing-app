import {
  artifactsMirrorLine,
  ceilingValid,
  draftOf,
  gitMirrorLine,
  harnessLoginsOf,
  imageMirrorLine,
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
  slotsTotalLine,
  targetPatch,
} from './target-rows';

/** The slots of `a connected target with leases`' recorded target. */
const LAB = {
  slotsTotal: 6,
  reservations: { workspace: 2, desk: 1 },
  maximums: { workspace: 3, desk: null },
  used: { workspace: 1, desk: 0 },
};

describe('a target’s card lines (qits-2351)', () => {
  it('lists each slot type’s use, reservation and ceiling', () => {
    expect(slotLines(LAB as never)).toEqual([
      { type: 'workspace', used: 1, reserved: 2, maximum: '3' },
      { type: 'desk', used: 0, reserved: 1, maximum: '—' },
    ]);
    expect(slotLines({} as never).map((line) => line.used)).toEqual([0, 0]);
  });

  it('counts the slots in use against the total', () => {
    expect(slotsInUse(LAB as never)).toBe('1/6 slots in use');
    expect(slotsInUse({ ...LAB, used: { ...LAB.used, desk: 2 } } as never)).toBe(
      '3/6 slots in use',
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
    expect(loginCommandOf(row, 'agy')).toBeUndefined();
    const agy = { loginCommand: 'docker run claude', agyLoginCommand: 'docker run agy' } as never;
    expect(loginCommandOf(agy, 'agy')).toBe('docker run agy');
  });

  it('reads harnessLogins dynamically from the backend when present', () => {
    const row = {
      harnessLogins: [
        {
          harness: 'claude',
          displayName: 'Claude',
          state: 'PRESENT',
          loginCommand: 'docker claude',
        },
        {
          harness: 'codex',
          displayName: 'Codex CLI',
          state: 'ABSENT',
          loginCommand: 'docker codex',
        },
      ],
    } as never;
    expect(harnessLoginsOf(row)).toEqual([
      { harness: 'claude', displayName: 'Claude', state: 'PRESENT', loginCommand: 'docker claude' },
      { harness: 'codex', displayName: 'Codex CLI', state: 'ABSENT', loginCommand: 'docker codex' },
    ]);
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
    reservations: { workspace: 2, desk: 1 },
  };

  it('opens the draft with what the target has', () => {
    expect(draftOf(row)).toEqual({
      description: 'the lab box',
      reservations: { workspace: '2', desk: '1' },
      slots: '',
      nodeMemoryReserve: '',
      gitMirror: false,
      artifactsMirror: false,
      imageMirror: false,
      releaseMemory: '',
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

  it('sends nothing when nothing changed, and refuses a count that is no slot count', () => {
    const draft = draftOf(row);
    expect(targetPatch(row, draft)).toBeUndefined();
    expect(
      targetPatch(row, { ...draft, reservations: { ...draft.reservations, workspace: 'x' } }),
    ).toBe(false);
  });
});

describe('targetPatch’s node memory reserve (qits-2939)', () => {
  const reservations = { workspace: 2, desk: 1 };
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

describe('a target’s slots total and which figure it is (qits-2940)', () => {
  it('says the effective total, its source and the three figures, `–` for none', () => {
    // `a target sized by its memory`'s getTarget and recalculateTargetSlots.
    expect(
      slotsTotalLine({
        slotsTotal: 3,
        slots: { setting: null, byMemory: 3, reported: 6, source: 'MEMORY' },
      } as never),
    ).toBe('3 slots · by memory (setting –, memory 3, runner 6)');
    // Its patchTarget {"slots":2}.
    expect(
      slotsTotalLine({
        slotsTotal: 2,
        slots: { setting: 2, byMemory: 3, reported: 6, source: 'SETTING' },
      } as never),
    ).toBe('2 slots · by the setting (setting 2, memory 3, runner 6)');
    // `a target with a slots setting`'s patchTarget {"slots":null}: no memory reported.
    expect(
      slotsTotalLine({
        slotsTotal: 6,
        slots: { setting: null, byMemory: null, reported: 6, source: 'REPORTED' },
      } as never),
    ).toBe('6 slots · as the runner reports (setting –, memory –, runner 6)');
    expect(
      slotsTotalLine({
        slotsTotal: 1,
        slots: { setting: 1, byMemory: null, reported: null, source: 'SETTING' },
      } as never),
    ).toBe('1 slot · by the setting (setting 1, memory –, runner –)');
  });

  it('says nothing from a service that sends no figures, and leaves the in-use line alone', () => {
    expect(slotsTotalLine({ slotsTotal: 6 } as never)).toBeUndefined();
    expect(slotsTotalLine({ slotsTotal: 6, slots: null } as never)).toBeUndefined();
    // Without a source the figures still show.
    expect(slotsTotalLine({ slotsTotal: 0, slots: { reported: null } } as never)).toBe(
      '0 slots (setting –, memory –, runner –)',
    );
    expect(slotsInUse({ ...LAB, slotsTotal: 3 })).toBe('1/3 slots in use');
  });
});

describe('targetPatch’s slots ceiling (qits-2940)', () => {
  const reservations = { workspace: 1, desk: 0 };
  /** `a target sized by its memory`: no setting, the memory holds 3. */
  const sized = {
    description: 'the lab box',
    reservations,
    slots: { setting: null, byMemory: 3, reported: 6, source: 'MEMORY' },
  } as never;
  /** A target with a ceiling of 2 (`a target sized by its memory` after its patch). */
  const capped = {
    description: 'the lab box',
    reservations,
    slots: { setting: 2, byMemory: 3, reported: 6, source: 'SETTING' },
  } as never;

  it('opens with the setting, empty while there is none', () => {
    expect(draftOf(capped).slots).toBe('2');
    expect(draftOf(sized).slots).toBe('');
    expect(draftOf({ description: '', reservations } as never).slots).toBe('');
  });

  it('sends a typed ceiling, as `a target sized by its memory`’s recorded patch', () => {
    expect(targetPatch(sized, { ...draftOf(sized), slots: ' 2 ' })).toEqual({ slots: 2 });
    expect(targetPatch(capped, { ...draftOf(capped), slots: '0' })).toEqual({ slots: 0 });
  });

  it('clears the setting with null, as `a target with a slots setting`’s recorded patch', () => {
    expect(targetPatch(capped, { ...draftOf(capped), slots: ' ' })).toEqual({ slots: null });
  });

  it('sends nothing for an unchanged ceiling, or an empty one with no setting', () => {
    expect(targetPatch(capped, draftOf(capped))).toBeUndefined();
    expect(targetPatch(capped, { ...draftOf(capped), slots: '02' })).toBeUndefined();
    expect(targetPatch(sized, draftOf(sized))).toBeUndefined();
    expect(targetPatch(sized, { ...draftOf(sized), description: 'rebuilt', slots: '' })).toEqual({
      description: 'rebuilt',
    });
  });

  it('sends the ceiling beside the other changes', () => {
    const draft = draftOf(sized);
    expect(
      targetPatch(sized, {
        ...draft,
        reservations: { ...draft.reservations, workspace: '2' },
        slots: '4',
      }),
    ).toEqual({ reservations: { workspace: 2 }, slots: 4 });
  });

  it('refuses a ceiling that is no whole number from 0 to 1024', () => {
    expect(targetPatch(sized, { ...draftOf(sized), slots: '1025' })).toBe(false);
    expect(targetPatch(sized, { ...draftOf(sized), slots: 'two' })).toBe(false);
    expect(targetPatch(sized, { ...draftOf(sized), slots: '-1' })).toBe(false);
    expect(ceilingValid('')).toBe(true);
    expect(ceilingValid('1024')).toBe(true);
    expect(ceilingValid('2.5')).toBe(false);
  });
});

describe('a target’s git mirror (qits-3019)', () => {
  const reservations = { workspace: 2, desk: 1 };
  /** `a target without a node mirror`: `gitMirror` false, as every recorded list holds it. */
  const without = { description: 'the lab box', reservations, gitMirror: false };
  /** `a target keeping a node mirror`: `gitMirror` true. */
  const keeping = { description: 'the lab box', reservations, gitMirror: true };

  it('says whether the target keeps a git mirror, nothing from a service that does not say', () => {
    expect(gitMirrorLine(keeping)).toBe(
      'Git mirror: on · leases clone and fetch from the node’s mirror',
    );
    expect(gitMirrorLine(without)).toBe('Git mirror: off · leases clone from qits-githost');
    expect(gitMirrorLine({})).toBeUndefined();
  });

  it('opens the switch as the target keeps it, off from a service that does not say', () => {
    expect(draftOf(keeping).gitMirror).toBe(true);
    expect(draftOf(without).gitMirror).toBe(false);
    expect(draftOf({ description: '', reservations }).gitMirror).toBe(false);
  });

  it('turns it on, as `a target without a node mirror`’s recorded patch', () => {
    expect(targetPatch(without, { ...draftOf(without), gitMirror: true })).toEqual({
      gitMirror: true,
    });
  });

  it('turns it off, as `a target keeping a node mirror`’s recorded patch', () => {
    expect(targetPatch(keeping, { ...draftOf(keeping), gitMirror: false })).toEqual({
      gitMirror: false,
    });
  });

  it('sends nothing for an unchanged switch, and the switch beside the other changes', () => {
    expect(targetPatch(keeping, draftOf(keeping))).toBeUndefined();
    expect(targetPatch(without, draftOf(without))).toBeUndefined();
    expect(
      targetPatch(without, { ...draftOf(without), description: 'rebuilt', gitMirror: true }),
    ).toEqual({ description: 'rebuilt', gitMirror: true });
  });
});

describe('a target’s artifacts mirror (qits-3004)', () => {
  const reservations = { workspace: 2, desk: 1 };
  /** `a target without an artifacts mirror`: `artifactsMirror` false. */
  const without = { description: 'the lab box', reservations, artifactsMirror: false };
  /** `a target keeping an artifacts mirror`: `artifactsMirror` true. */
  const keeping = { description: 'the lab box', reservations, artifactsMirror: true };

  it('says whether the node mirror caches artifacts, nothing from a service that does not say', () => {
    expect(artifactsMirrorLine(keeping)).toBe(
      'Artifacts mirror: on · builds, workspaces and CI here read maven and npm through the node’s cache',
    );
    expect(artifactsMirrorLine(without)).toBe(
      'Artifacts mirror: off · packages are read from qits-artifacts',
    );
    expect(artifactsMirrorLine({})).toBeUndefined();
  });

  it('opens the switch as the target keeps it, off from a service that does not say', () => {
    expect(draftOf(keeping).artifactsMirror).toBe(true);
    expect(draftOf(without).artifactsMirror).toBe(false);
    expect(draftOf({ description: '', reservations }).artifactsMirror).toBe(false);
  });

  it('turns it on, as `a target without an artifacts mirror`’s recorded patch', () => {
    expect(targetPatch(without, { ...draftOf(without), artifactsMirror: true })).toEqual({
      artifactsMirror: true,
    });
  });

  it('turns it off, as `a target keeping an artifacts mirror`’s recorded patch', () => {
    expect(targetPatch(keeping, { ...draftOf(keeping), artifactsMirror: false })).toEqual({
      artifactsMirror: false,
    });
  });

  it('sends nothing for an unchanged switch, and both switches in the same patch', () => {
    expect(targetPatch(keeping, draftOf(keeping))).toBeUndefined();
    expect(targetPatch(without, draftOf(without))).toBeUndefined();
    const row = { ...without, gitMirror: false };
    expect(targetPatch(row, { ...draftOf(row), gitMirror: true, artifactsMirror: true })).toEqual({
      gitMirror: true,
      artifactsMirror: true,
    });
  });
});

describe('a target’s image mirror (qits-3005)', () => {
  const reservations = { workspace: 2, desk: 1 };
  /** `a target without an image mirror`: `imageMirror` false. */
  const without = { description: 'the lab box', reservations, imageMirror: false };
  /** `a target keeping an image mirror`: `imageMirror` true. */
  const keeping = { description: 'the lab box', reservations, imageMirror: true };

  it('says whether the node mirror caches container images, nothing from a service that does not say', () => {
    expect(imageMirrorLine(keeping)).toBe(
      'Image mirror: on · the builder here pulls base images through the node’s cache',
    );
    expect(imageMirrorLine(without)).toBe(
      'Image mirror: off · base images are pulled from the platform',
    );
    expect(imageMirrorLine({})).toBeUndefined();
  });

  it('opens the switch as the target keeps it, off from a service that does not say', () => {
    expect(draftOf(keeping).imageMirror).toBe(true);
    expect(draftOf(without).imageMirror).toBe(false);
    expect(draftOf({ description: '', reservations }).imageMirror).toBe(false);
  });

  it('turns it on, as `a target without an image mirror`’s recorded patch', () => {
    expect(targetPatch(without, { ...draftOf(without), imageMirror: true })).toEqual({
      imageMirror: true,
    });
  });

  it('turns it off, as `a target keeping an image mirror`’s recorded patch', () => {
    expect(targetPatch(keeping, { ...draftOf(keeping), imageMirror: false })).toEqual({
      imageMirror: false,
    });
  });

  it('sends nothing for an unchanged switch, and all three switches in the same patch', () => {
    expect(targetPatch(keeping, draftOf(keeping))).toBeUndefined();
    expect(targetPatch(without, draftOf(without))).toBeUndefined();
    const row = { ...without, gitMirror: false, artifactsMirror: false };
    expect(
      targetPatch(row, {
        ...draftOf(row),
        gitMirror: true,
        artifactsMirror: true,
        imageMirror: true,
      }),
    ).toEqual({
      gitMirror: true,
      artifactsMirror: true,
      imageMirror: true,
    });
  });
});

describe('targetPatch: release memory (qits-3532)', () => {
  const reservations = { workspace: 0, desk: 0 };
  const none = { description: '', reservations, releaseMemory: null };
  const offering = {
    description: '',
    reservations,
    releaseMemory: { total: 8000, used: 4000, free: 4000 },
  };

  it('opens with the MB the target offers, empty while it offers none', () => {
    expect(draftOf(offering as never).releaseMemory).toBe('8000');
    expect(draftOf(none as never).releaseMemory).toBe('');
  });

  it('sends a valid figure that changed, in MB', () => {
    expect(
      targetPatch(none as never, { ...draftOf(none as never), releaseMemory: ' 8000 ' }),
    ).toEqual({ releaseMemory: 8000 });
    expect(
      targetPatch(offering as never, { ...draftOf(offering as never), releaseMemory: '6000' }),
    ).toEqual({ releaseMemory: 6000 });
  });

  it('clears it with an explicit null when emptied or set to 0', () => {
    for (const typed of ['', ' ', '0']) {
      expect(
        targetPatch(offering as never, { ...draftOf(offering as never), releaseMemory: typed }),
      ).toEqual({ releaseMemory: null });
    }
  });

  it('sends nothing when it did not change', () => {
    expect(targetPatch(offering as never, draftOf(offering as never))).toBeUndefined();
    expect(
      targetPatch(none as never, { ...draftOf(none as never), releaseMemory: '0' }),
    ).toBeUndefined();
  });

  it('refuses a figure that is no whole number of MB, 0 or more', () => {
    for (const typed of ['-1', '8 GB', '1.5', '2147483648']) {
      expect(targetPatch(none as never, { ...draftOf(none as never), releaseMemory: typed })).toBe(
        false,
      );
    }
  });
});

describe('ad-hoc agents (qits-4758)', () => {
  it('counts none of them in a target’s slots', () => {
    const used = { ...LAB.used, adhoc: 3 };
    expect(slotsInUse({ ...LAB, used } as never)).toBe(slotsInUse(LAB as never));
  });
});
