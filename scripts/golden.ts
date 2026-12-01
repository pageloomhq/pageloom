// bun run golden [--filter <text>] [--json]     compare with the approved snapshots
// Approval is a separate script, golden-approve.ts, which this one cannot reach.
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { type CaseResult, checkCase, orphanedCases } from '../packages/testing/src/golden';
import { rasterizePdf } from '../packages/testing/src/raster';
import { CASES, type GoldenCase } from './golden-cases';

const root = join(import.meta.dir, '..');
export const paths = { root: join(root, 'tests/golden'), output: join(root, 'out/golden') };

export const render = async (golden: GoldenCase) => rasterizePdf((await golden.build()).pdf);

export async function runGolden(
  cases: GoldenCase[],
  where: { root: string; output: string },
): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const golden of cases) {
    results.push(checkCase(golden.name, await render(golden), where));
  }
  return results;
}

function describeFailures(results: CaseResult[]): string {
  return results
    .flatMap(({ name, pages }) =>
      pages.length === 0
        ? [`✗ ${name}: has snapshots but no golden case`]
        : pages
            .filter((page) => page.status !== 'ok')
            .map((page) => {
              const count = page.differing === undefined ? '' : `, ${page.differing} pixels differ`;
              const file = page.diff ?? page.actual;
              const look = file ? `\n  look at ${relative(root, file)}` : '';
              return `✗ ${name} page ${page.page}: ${page.status}${count}${look}`;
            }),
    )
    .join('\n');
}

async function main(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { filter: { type: 'string' }, json: { type: 'boolean' } },
  });

  if (positionals.length > 0) {
    console.error(`unexpected argument: ${positionals[0]} (use --filter)`);
    return 1;
  }
  const cases = CASES.filter((golden) => golden.name.includes(values.filter ?? ''));
  // Passing because nothing ran would hide a mistyped filter.
  if (cases.length === 0) {
    console.error(`no golden case matches "${values.filter}"`);
    return 1;
  }
  const results = await runGolden(cases, paths);
  // A removed case must not leave its approved pages unchecked.
  if (values.filter === undefined) {
    const names = CASES.map((golden) => golden.name);
    for (const name of orphanedCases(paths.root, names)) {
      results.push({ name, passed: false, pages: [] });
    }
  }
  const failed = results.filter((result) => !result.passed);
  if (failed.length === 0) {
    // Silent with --json, so callers can treat empty output as success.
    if (!values.json) console.log(`golden: ${results.length} cases OK`);
    return 0;
  }
  if (values.json) console.log(JSON.stringify(failed));
  else {
    console.log(describeFailures(failed));
    console.log('approve a case only after looking at it: bun run golden:approve <name>');
  }
  return 1;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
