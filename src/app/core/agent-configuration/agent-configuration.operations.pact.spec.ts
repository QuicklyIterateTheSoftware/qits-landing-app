import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction, type GoldenMasters } from '@qits/angular/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { projectsGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import {
  AGENT_CAPABILITIES,
  AGENT_SURFACES,
  DELETE_MCP_ENTRY,
  MCP_CATALOG,
  SAVE_MCP_ENTRY,
  UPDATE_SURFACE,
} from './agent-configuration.operations';
import { choicesFor } from './harness-choices';

/**
 * The agent configuration operations' part of qits-landing-app's pact with qits-projects-goservice
 * (qits-3054), in `pacts/qits-landing-app_qits-projects-goservice.json` beside the other parts:
 *
 * - "a container reported its harness capabilities": `getAgentCapabilities`, the surface page's
 *   model and effort controls (Claude Code reported, Kimi Code still the shipped fallback).
 *
 * qits-projects records no answer of `listAgentSurfaces`, `updateAgentSurface`,
 * `listAgentMcpCatalog`, `saveAgentMcpCatalogEntry` or `deleteAgentMcpCatalogEntry` yet, so they
 * have no interaction: a pact interaction answers from a recording, never a hand-written body.
 * Each gets one once qits-projects records a provider state for it.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = ['getAgentCapabilities'];

const REPORTED = 'a container reported its harness capabilities';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-agent-configuration-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(projectsClient),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-projects-goservice pact: agent configuration', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        OPERATIONS,
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    for (const op of [AGENT_SURFACES, UPDATE_SURFACE, AGENT_CAPABILITIES]) {
      expect(op.provider).toBe(PROVIDER);
    }
    for (const op of [MCP_CATALOG, SAVE_MCP_ENTRY, DELETE_MCP_ENTRY]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  it('show-agent-capabilities: what the harnesses reported', () => {
    const recorded = masters.body(REPORTED, AGENT_CAPABILITIES.operationId) as {
      harnesses?: readonly Record<string, unknown>[];
    };
    const hasDisplayName =
      Array.isArray(recorded?.harnesses) &&
      recorded.harnesses.length > 0 &&
      recorded.harnesses.every((entry) => 'displayName' in entry);
    const consumes = hasDisplayName
      ? AGENT_CAPABILITIES.consumes
      : AGENT_CAPABILITIES.consumes.filter((path) => path !== 'harnesses[].displayName');
    // Kimi is being removed from qits-projects (qits-5829): drop its shape variant so the pact
    // passes both before and after removal (arrayContaining ignores extra variants).
    const withoutKimi: GoldenMasters = {
      ...masters,
      body: (state, operationId) => {
        const raw = masters.body(state, operationId);
        if (
          state === REPORTED &&
          operationId === AGENT_CAPABILITIES.operationId &&
          Array.isArray(raw?.harnesses)
        ) {
          return {
            ...raw,
            harnesses: raw.harnesses.filter(
              (entry: { harness?: string }) => entry.harness !== 'KIMI',
            ),
          };
        }
        return raw;
      },
    };
    return addGoldenInteraction(pact, withoutKimi, {
      provider: PROVIDER,
      state: REPORTED,
      operationId: AGENT_CAPABILITIES.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-agent-capabilities' },
      consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => AGENT_CAPABILITIES.fetch({}));
      expect(error).toBeUndefined();
      const claude = choicesFor(data, 'CLAUDE', '');
      // The mock server answers each recorded list by its first element's type.
      expect(claude.models[0]).toBe('opus');
      expect(claude.modelsAreAliases).toBe(true);
      expect(claude.effortLevels[0]).toBe('low');
      const agy = choicesFor(data, 'AGY', '');
      expect(agy.effortApplies).toBe(true);
    });
  });
});
