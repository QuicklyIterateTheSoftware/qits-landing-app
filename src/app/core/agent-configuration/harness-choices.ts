import type { CapabilityCatalogue, HarnessCapability } from './agent-configuration.consumes';
import { harnessName } from './harness-names';

/** One harness option offered by the surface form, driven by `AGENT_CAPABILITIES` (qits-5187). */
export interface HarnessOption {
  readonly harness: string;
  readonly label: string;
}

/** What the model and effort controls look like for one harness and one chosen model. */
export interface HarnessChoices {
  /** The models to offer. Not the legal values: the model field takes any text. */
  readonly models: readonly string[];
  /** True when the harness cannot list its models, so `models` are shipped aliases. */
  readonly modelsAreAliases: boolean;
  /** Whether an effort control is drawn at all. False for a harness with no effort setting. */
  readonly effortApplies: boolean;
  /** The effort levels to offer; empty when `effortApplies` is false. */
  readonly effortLevels: readonly string[];
  /** One sentence on where these lists came from, or null when there is nothing to say. */
  readonly provenance: string | null;
}

/**
 * What is known about a harness the catalogue says nothing about: both controls stay and take what
 * is typed. Hiding the effort control would claim the harness has none.
 */
const UNREPORTED: HarnessChoices = {
  models: [],
  modelsAreAliases: true,
  effortApplies: true,
  effortLevels: [],
  provenance:
    'No container has reported what this harness offers yet, so nothing is listed. Both values are still sent exactly as they are typed.',
};

/**
 * Harness → what the model and effort controls are. Claude Code lists its effort levels and no
 * models; Kimi Code lists its models and has no effort setting. `chosenModel` stays in the offered
 * list, so a value the report does not list is not lost.
 */
export function choicesFor(
  catalogue: CapabilityCatalogue | null | undefined,
  harness: string,
  chosenModel: string,
): HarnessChoices {
  const report = capabilityFor(catalogue, harness);
  if (!report) return UNREPORTED;
  const effortApplies = report.effortSupported === true;
  return {
    models: dedupe([...(report.models ?? []), ...(chosenModel ? [chosenModel] : [])]),
    modelsAreAliases: report.modelsEnumerated !== true,
    effortApplies,
    effortLevels: effortApplies ? (report.effortLevels ?? []) : [],
    provenance: provenanceOf(report),
  };
}

/**
 * The harnesses to offer in a surface's `<select>`, in the order the backend's capability catalogue
 * returns them (qits-5187). Always keeps `current` in the list so a surface is never blanked if the
 * capability read failed or does not list it yet.
 */
export function harnessOptionsFor(
  catalogue: CapabilityCatalogue | null | undefined,
  current: string,
): readonly HarnessOption[] {
  const seen = new Set<string>();
  const out: HarnessOption[] = [];
  for (const entry of catalogue?.harnesses ?? []) {
    const value = (entry.harness ?? '').trim();
    if (!value) continue;
    const key = value.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ harness: value, label: entry.displayName?.trim() || harnessName(value) });
  }
  const wanted = current.trim();
  if (wanted && !seen.has(wanted.toUpperCase())) {
    out.push({ harness: wanted, label: harnessName(wanted) });
  }
  return out;
}

/** A harness's display name from the capability catalogue when present, else the fallback map. */
export function harnessDisplayName(
  catalogue: CapabilityCatalogue | null | undefined,
  harness: string,
): string {
  return capabilityFor(catalogue, harness)?.displayName?.trim() || harnessName(harness);
}

/** The report for one harness, or null when the catalogue holds none. Case-insensitive. */
export function capabilityFor(
  catalogue: CapabilityCatalogue | null | undefined,
  harness: string,
): HarnessCapability | null {
  const wanted = harness.trim().toUpperCase();
  return (
    catalogue?.harnesses?.find((entry) => (entry.harness ?? '').trim().toUpperCase() === wanted) ??
    null
  );
}

/**
 * The effort levels to offer, with a stored value kept in the list: dropping it would show
 * "nothing chosen", and the next save would clear a value nobody chose to clear.
 */
export function effortOptions(choices: HarnessChoices, current: string): readonly string[] {
  return dedupe([...choices.effortLevels, ...(current ? [current] : [])]);
}

/**
 * The effort a save sends: none for a harness with no effort setting, as its page shows no control
 * for it.
 */
export function effortToStore(choices: HarnessChoices, current: string): string {
  return choices.effortApplies ? current : '';
}

function provenanceOf(report: HarnessCapability): string | null {
  if (report.shipped) {
    return 'No container has reported yet, so this is the shipped fallback set. It refreshes the first time a container on a new image starts.';
  }
  if (report.probeFailed) {
    const detail = report.probeDetail?.trim();
    return `The probe did not answer, so this is the shipped fallback set${detail ? `: ${detail}` : ''}.`;
  }
  const version = report.harnessVersion?.trim();
  const image = report.imageVersion?.trim();
  if (!version && !image) return null;
  return `Reported by ${version || 'the harness'}${image ? ` on image ${image}` : ''}.`;
}

function dedupe(values: readonly string[]): readonly string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}
