// Copies the golden masters of a service of another project into `src/testing/foreign/<repository>/`,
// byte for byte, and only the recordings this app uses (qits-5015). A repository of the project
// `qits` names no package of another project (qits-5163), so these are committed files and no
// dependency. `src/testing/foreign/README.md` says when and how to run it:
//
//   node scripts/copy-foreign-recordings.mjs <repository> <the unpacked package>
//
// Used is a state and an operation that both appear, in quotes, in the TypeScript under `src/`: the
// operations as `operationId: '…'`, the states as a string.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [repository, unpacked] = process.argv.slice(2);
if (!repository || !unpacked) {
  console.error('usage: copy-foreign-recordings.mjs <repository> <the unpacked package>');
  process.exit(1);
}
const from = join(unpacked, 'golden-masters');
const to = join('src/testing/foreign', repository, 'golden-masters');
const index = JSON.parse(readFileSync(join(from, 'index.json'), 'utf8'));

const sources = readdirSync('src', { recursive: true, withFileTypes: true })
  .filter((file) => file.isFile() && file.name.endsWith('.ts') && !file.name.endsWith('.gen.ts'))
  .map((file) => readFileSync(join(file.parentPath, file.name), 'utf8'))
  .join('\n');

const states = index.states
  .filter(({ name }) => sources.includes(`'${name}'`))
  .map((state) => ({
    ...state,
    operations: state.operations.filter(({ operationId }) =>
      sources.includes(`operationId: '${operationId}'`),
    ),
  }))
  .filter(({ operations }) => operations.length > 0);

rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
writeFileSync(join(to, 'index.json'), `${JSON.stringify({ ...index, states }, null, 2)}\n`);
const files = states.flatMap(({ operations }) => operations.flatMap(({ file }) => file ?? []));
for (const file of files) {
  mkdirSync(dirname(join(to, file)), { recursive: true });
  cpSync(join(from, file), join(to, file));
}
console.log(`${to}: ${states.length} states, ${files.length} recordings`);
