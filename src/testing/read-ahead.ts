import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** How many files are read at a time: the disk may answer them in any order. */
const AT_A_TIME = 32;

/**
 * Reads every file under `directories` once, so that the machine holds them in memory and a later
 * read does not wait for its disk (ticket qits-5541). Returns how many files it read. A directory that
 * is not there, or a file that goes away, is left out: whoever needs it says so.
 */
export async function readAhead(directories: readonly string[]): Promise<number> {
  const files = directories
    .filter((directory) => existsSync(directory))
    .flatMap((directory) =>
      readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name)),
    );
  let next = 0;
  let read = 0;
  const reader = async () => {
    while (next < files.length) {
      const file = files[next++];
      try {
        await readFile(file);
        read++;
      } catch {
        // Gone since the listing.
      }
    }
  };
  await Promise.all(Array.from({ length: AT_A_TIME }, reader));
  return read;
}

/**
 * What the browser tests' commands read while the tests run: the references of the pictures and
 * freezes, the pacts, and the golden masters.
 */
export function readByTheCommands(root: string): string[] {
  const packages = join(root, 'node_modules/@qits');
  const goldenMasters = existsSync(packages)
    ? readdirSync(packages).filter((name) => name.endsWith('-golden-masters'))
    : [];
  return [
    join(root, '.baselines'),
    join(root, 'pacts'),
    join(root, 'src/testing/foreign'),
    ...goldenMasters.map((name) => join(packages, name, '/')),
  ];
}
