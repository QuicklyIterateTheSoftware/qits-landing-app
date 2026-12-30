import { goldenMaster } from '../../../testing/golden-masters';
import type { CapabilityCatalogue, HarnessCapability } from './agent-configuration.consumes';
import { choicesFor, effortOptions, effortToStore } from './harness-choices';

/** qits-projects' recording: Claude Code reported (aliases, three effort levels). */
const recorded = (): CapabilityCatalogue =>
  goldenMaster('a container reported its harness capabilities', 'getAgentCapabilities');

const claude = (): HarnessCapability => recorded().harnesses?.[0] ?? {};

/** A harness with enumerated models and no effort setting, derived from Claude's. */
const withNoEffort = (): CapabilityCatalogue => ({
  harnesses: [
    claude(),
    {
      ...claude(),
      harness: 'AGY',
      harnessVersion: 'agy 1.0',
      models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
      modelsEnumerated: true,
      effortSupported: false,
      effortLevels: [],
    },
  ],
});

describe('choicesFor', () => {
  it('offers Claude’s aliases and says they are not the legal values', () => {
    const choices = choicesFor(recorded(), 'CLAUDE', '');
    expect(choices.models).toEqual(['opus', 'sonnet', 'haiku']);
    expect(choices.modelsAreAliases).toBe(true);
    expect(choices.effortApplies).toBe(true);
    expect(choices.effortLevels).toEqual(['low', 'medium', 'high']);
    expect(choices.provenance).toBe('Reported by 2.1.0 (Claude Code) on image 2026.101.0.');
  });

  it('gives a harness without effort no effort control, and its enumerated models', () => {
    const choices = choicesFor(withNoEffort(), 'agy', '');
    expect(choices.effortApplies).toBe(false);
    expect(choices.effortLevels).toEqual([]);
    expect(choices.models).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash']);
    expect(choices.modelsAreAliases).toBe(false);
  });

  it('says a shipped report is the fallback set', () => {
    const catalogue = { harnesses: [{ ...claude(), shipped: true }] };
    expect(choicesFor(catalogue, 'CLAUDE', '').provenance).toMatch(/shipped fallback set/);
  });

  it('says a failed probe is the fallback set, with its detail', () => {
    const catalogue = { harnesses: [{ ...claude(), probeFailed: true, probeDetail: 'timed out' }] };
    expect(choicesFor(catalogue, 'CLAUDE', '').provenance).toBe(
      'The probe did not answer, so this is the shipped fallback set: timed out.',
    );
  });

  it('keeps both controls when nothing is known about the harness', () => {
    for (const catalogue of [undefined, null, { harnesses: [] }]) {
      const choices = choicesFor(catalogue, 'CLAUDE', '');
      expect(choices.effortApplies).toBe(true);
      expect(choices.models).toEqual([]);
      expect(choices.provenance).toMatch(/No container has reported/);
    }
  });

  it('keeps a chosen model the report does not list', () => {
    expect(choicesFor(recorded(), 'CLAUDE', 'claude-opus-4-1').models).toEqual([
      'opus',
      'sonnet',
      'haiku',
      'claude-opus-4-1',
    ]);
    expect(choicesFor(recorded(), 'CLAUDE', 'opus').models).toEqual(['opus', 'sonnet', 'haiku']);
  });
});

describe('effortOptions', () => {
  it('keeps a stored level the report does not list', () => {
    expect(effortOptions(choicesFor(recorded(), 'CLAUDE', ''), 'max')).toEqual([
      'low',
      'medium',
      'high',
      'max',
    ]);
  });
});

describe('effortToStore', () => {
  it('stores no effort for a harness without one', () => {
    expect(effortToStore(choicesFor(withNoEffort(), 'AGY', ''), 'high')).toBe('');
    expect(effortToStore(choicesFor(recorded(), 'CLAUDE', ''), 'high')).toBe('high');
  });
});
