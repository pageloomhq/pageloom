// A compact outline of a template (build item 5.4, adr/0171): sections and their blocks with IDs,
// types, a short label and the data fields they use. The AI assistant and the MCP server read this
// instead of the whole JSON.
import type { Block, Run, TemplateDocument } from '../model/types';

export type OutlineBlock = {
  id: string;
  t: string;
  /** Heading level, list kind and similar, when the block has one. */
  level?: number;
  /** The start of its text, with fields as `{{path}}`. */
  text?: string;
  /** Data paths it binds or shows. */
  fields?: string[];
  children?: OutlineBlock[];
};

export type Outline = {
  sections: { id: string; blocks: OutlineBlock[] }[];
  components: string[];
  /** Top-level data fields the schema names. */
  dataFields: string[];
};

const MOST_TEXT = 80;

function runsText(runs: readonly Run[], fields: Set<string>): string {
  let text = '';
  for (const run of runs) {
    if (run.r === 'text') text += run.text;
    else if (run.r === 'field') {
      fields.add(run.path);
      text += `{{${run.path}}}`;
    } else if (run.r === 'break') text += ' ';
    else if (run.r === 'formula') text += '[formula]';
    else if (run.r === 'ruby') text += run.base;
    else if (run.r === 'pageNumber') text += '{{page}}';
    if (text.length > MOST_TEXT) break;
  }
  return text.length > MOST_TEXT ? `${text.slice(0, MOST_TEXT - 1)}…` : text;
}

function childBlocks(block: Block): Block[] {
  const b = block as unknown as Record<string, unknown>;
  const out: Block[] = [];
  for (const key of ['children', 'else']) {
    if (Array.isArray(b[key])) out.push(...(b[key] as Block[]).filter((c) => c && 't' in c));
  }
  if (Array.isArray(b.items)) for (const item of b.items as Block[][]) out.push(...item);
  return out;
}

function outlineBlock(block: Block, depth: number): OutlineBlock {
  const b = block as unknown as Record<string, unknown>;
  const fields = new Set<string>();
  const entry: OutlineBlock = { id: block.id, t: block.t };
  if (typeof b.level === 'number') entry.level = b.level;
  if (Array.isArray(b.runs)) entry.text = runsText(b.runs as Run[], fields);
  for (const key of ['binding', 'field', 'when']) {
    if (typeof b[key] === 'string') fields.add(b[key] as string);
  }
  if (fields.size > 0) entry.fields = [...fields];
  const children = depth < 4 ? childBlocks(block) : [];
  if (children.length > 0) entry.children = children.map((c) => outlineBlock(c, depth + 1));
  return entry;
}

export function templateOutline(template: TemplateDocument): Outline {
  const schema = template.dataSchema as { properties?: Record<string, unknown> } | undefined;
  return {
    sections: template.sections.map((section) => ({
      id: section.id,
      blocks: section.body.map((block) => outlineBlock(block, 0)),
    })),
    components: Object.keys(template.components ?? {}),
    dataFields: Object.keys(schema?.properties ?? {}),
  };
}

/** One block by ID, whole, wherever it is; null when there is none. */
export function findBlockById(template: TemplateDocument, id: string): Block | null {
  const stack: Block[] = template.sections.flatMap((s) => s.body);
  for (const blocks of Object.values(template.components ?? {})) stack.push(...blocks);
  while (stack.length > 0) {
    const block = stack.pop() as Block;
    if (block.id === id) return block;
    stack.push(...childBlocks(block));
  }
  return null;
}
