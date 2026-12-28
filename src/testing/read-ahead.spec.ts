import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAhead, readByTheCommands } from './read-ahead';

describe('readAhead', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'read-ahead-'));
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const write = (path: string) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), path);
  };

  it('reads every file at every depth, and leaves out a directory that is not there', async () => {
    for (let i = 0; i < 100; i++) write(`refs/${i % 7}/${i}.png.ref`);
    write('pacts/a.json');
    expect(await readAhead(['refs', 'pacts', 'nowhere'].map((name) => join(root, name)))).toBe(101);
  });

  it('names what the commands read, golden masters behind a link of the package manager too', async () => {
    write('.baselines/src/a.png.ref');
    write('pacts/a.json');
    write('store/x-golden-masters/golden-masters/index.json');
    write('node_modules/@qits/angular/index.js');
    symlinkSync(
      join(root, 'store/x-golden-masters'),
      join(root, 'node_modules/@qits/x-golden-masters'),
    );
    expect(await readAhead(readByTheCommands(root))).toBe(3);
  });
});
