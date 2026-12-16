// The math golden page (2.11 M1, adr/0115): one formula per construct, laid out with Noto Sans Math and
// drawn straight to a display list.
import { join } from 'node:path';
import { parseLatex } from '../packages/core/src/index';
import type { DisplayCommand, DisplayList, Paint } from '../packages/display-list/src/index';
import { layoutMath, mathCommands, mathFont } from '../packages/engine/src/math/index';
import { loadFont } from '../packages/engine/src/text/shape';
import { createPdfWriter } from '../packages/pdf/src/index';
import { wasmPath } from './spike-scripts';

export const MATH_FONT = 'NotoSansMath-Regular.ttf';

export const MATH_FORMULAS: [latex: string, style: 'display' | 'text'][] = [
  ['x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}', 'display'],
  ['a^2+b^2=c^2,\\quad x_i^2,\\quad e^{i\\pi}+1=0', 'text'],
  ['\\sum_{i=1}^{n} i=\\frac{n(n+1)}{2}', 'display'],
  ['\\int_0^1 x^2\\,dx=\\frac{1}{3},\\quad \\oint_C F\\cdot dr', 'display'],
  ['\\lim_{n\\to\\infty}\\left(1+\\frac{1}{n}\\right)^n=e', 'display'],
  ['\\sqrt[3]{27}=3,\\quad \\sqrt{\\frac{a}{b}}', 'display'],
  [
    'A=\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix},\\quad \\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}=ad-bc',
    'display',
  ],
  ['f(x)=\\begin{cases} x^2 & x\\geq 0 \\\\ -x & x<0 \\end{cases}', 'display'],
  [
    '\\left[\\frac{\\frac{a}{b}}{\\frac{c}{d}}\\right],\\quad \\left\\{x\\in\\mathrm{R}\\right\\}',
    'display',
  ],
  ['-x+-y,\\quad \\alpha\\leq\\beta\\neq\\gamma,\\quad \\sin^2\\theta+\\cos^2\\theta=1', 'text'],
];

/** The chemistry golden page (2.11 M2, adr/0116): formulas, ions, isotopes, hydrates and arrows. */
export const CHEM_FORMULAS: [latex: string, style: 'display' | 'text'][] = [
  ['\\ce{2H2 + O2 -> 2H2O}', 'display'],
  ['\\ce{SO4^2-},\\quad \\ce{NH4+},\\quad \\ce{Fe^{III}},\\quad \\ce{[Cu(NH3)4]^2+}', 'text'],
  ['\\ce{^{14}_{6}C},\\quad \\ce{^{235}_{92}U},\\quad \\ce{CuSO4*5H2O}', 'text'],
  ['\\ce{N2 + 3H2 <=> 2NH3}', 'display'],
  ['\\ce{CaCO3 ->[\\Delta] CaO + CO2 ^}', 'display'],
  ['\\ce{2KClO3 ->[heat][MnO2] 2KCl + 3O2}', 'display'],
  ['\\ce{Ag+(aq) + Cl-(aq) -> AgCl v}', 'display'],
  ['\\ce{A <- B},\\quad \\ce{A <-> B}', 'text'],
];

const font = async () => {
  const data = new Uint8Array(
    await Bun.file(join(import.meta.dir, '../assets/fonts', MATH_FONT)).arrayBuffer(),
  );
  const loaded = loadFont({ id: MATH_FONT, data });
  const math = mathFont({ id: MATH_FONT, data }, loaded);
  if (!math) throw new Error(`${MATH_FONT} has no MATH table`);
  return { data, math };
};

export async function mathPage(formulas = MATH_FORMULAS): Promise<{
  page: DisplayList;
  fonts: { id: string; data: Uint8Array }[];
}> {
  const { data, math } = await font();
  const commands: DisplayCommand[] = [];
  const color: Paint = { kind: 'solid', color: [0.1, 0.12, 0.17] };
  let y = 40;
  for (const [latex, style] of formulas) {
    const parsed = parseLatex(latex);
    if (!parsed.ok) throw new Error(`${latex}: ${parsed.error.message}`);
    const box = layoutMath(parsed.tree, { font: math, size: 14, style });
    y += box.ascent;
    commands.push(...mathCommands(box, { fontId: MATH_FONT, x: 40, baseline: y, color }));
    y += box.descent + 18;
  }
  return {
    page: {
      pageSize: { width: 420, height: Math.ceil(y + 22) },
      commands,
      resources: { fonts: [MATH_FONT], images: [] },
    },
    fonts: [{ id: MATH_FONT, data }],
  };
}

export async function writeMathPdf(
  page: DisplayList,
  fonts: { id: string; data: Uint8Array }[],
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), {
    fonts,
    subsetter: await Bun.file(wasmPath('harfbuzz-subset.wasm')).bytes(),
  });
  await writer.addPage(page);
  await writer.finish();
  return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
}
