import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { QITS_MERMAID_LOADER, type QitsMermaid } from './mermaid-diagram';

/**
 * Installs the real `import('mermaid')` loader behind `QITS_MERMAID_LOADER`.
 *
 * Kept separate from `mermaid-diagram.ts` so specs that import `QITS_MERMAID_LOADER` or
 * `QitsMermaidDiagram` with a stub never pull in mermaid's chunk.
 */
export function provideQitsMermaid(): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: QITS_MERMAID_LOADER,
      useValue: async () => (await import('mermaid')).default as unknown as QitsMermaid,
    },
  ]);
}
