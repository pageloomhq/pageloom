// bun run golden:approve <name>
// Replaces one case's snapshots with its pages as rendered now. Only a person who has looked at
// the pages should run this.
import { join, relative } from 'node:path';
import { approveCase } from '../packages/testing/src/golden';
import { paths, render } from './golden';
import { CASES } from './golden-cases';

async function main(args: string[]): Promise<number> {
  const [name, ...more] = args;
  const golden = CASES.find((candidate) => candidate.name === name);
  if (!golden || more.length > 0) {
    console.error(`name one case to approve: ${CASES.map((c) => c.name).join(', ')}`);
    return 1;
  }
  for (const path of approveCase(golden.name, await render(golden), paths.root)) {
    console.log(`approved ${relative(join(import.meta.dir, '..'), path)}`);
  }
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
