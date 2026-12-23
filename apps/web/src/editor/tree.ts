// The template as the Outline panel shows it, and where blocks stand: in which section, on which canvas.
import { type Block, type TemplateDocument, walkTemplate } from '@pageloom/core';
import { t } from '../i18n';
import { perTemplate } from './template-index';

export interface OutlineNode {
  id: string;
  type: string;
  label: string;
  children: OutlineNode[];
}

export interface Place {
  /** Index of the section holding the block. */
  section: number;
  /** The canvas the block stands on directly, if any. */
  canvas?: string;
  /** Its index among the canvas's items. */
  index?: number;
  /** Header, footer, underlay or overlay, rather than the body. */
  area: 'body' | 'header' | 'footer' | 'underlay' | 'overlay' | 'component';
  /** The component holding the block, for `component`. */
  component?: string;
}

export interface Tree {
  sections: { id: string; label: string; blocks: OutlineNode[] }[];
  places: Map<string, Place>;
  /** Blocks standing directly on a canvas. */
  canvasItems: Set<string>;
  /** Canvas items inside a group (a canvas standing on a canvas): picked with their group. */
  grouped: Set<string>;
  /** Locked canvas items and every block in them: not picked or moved on the page. */
  locked: Set<string>;
}

const TYPE_LABELS: Record<string, string> = {
  paragraph: t('ed.tree.text', 'Text'),
  heading: t('ed.tree.heading', 'Heading'),
  list: t('ed.tree.list', 'List'),
  table: t('ed.tree.table', 'Table'),
  stack: t('ed.tree.stack', 'Stack'),
  row: t('ed.tree.row', 'Row'),
  grid: t('ed.tree.grid', 'Grid'),
  columns: t('ed.tree.columns', 'Columns'),
  canvas: t('ed.tree.designCanvas', 'Design canvas'),
  image: t('ed.tree.image', 'Image'),
  formula: t('ed.tree.formula', 'Formula'),
  qr: t('ed.tree.qrCode', 'QR code'),
  barcode: t('ed.tree.barcode', 'Barcode'),
  shape: t('ed.tree.shape', 'Shape'),
  signature: t('ed.tree.signature', 'Signature'),
  formField: t('ed.tree.formField', 'Form field'),
  chart: t('ed.tree.chart', 'Chart'),
  code: t('ed.tree.code', 'Code'),
  keyValue: t('ed.tree.keyValueList', 'Key-value list'),
  address: t('ed.tree.address', 'Address'),
  repeat: t('ed.tree.repeat', 'Repeat'),
  if: t('ed.tree.condition', 'Condition'),
  component: t('ed.tree.component', 'Component'),
  toc: t('ed.tree.contents', 'Contents'),
  pageBreak: t('ed.tree.pageBreak', 'Page break'),
  horizontalRule: t('ed.tree.line', 'Line'),
  sectionBreak: t('ed.tree.sectionBreak', 'Section break'),
};

export const typeLabel = (type: string) => TYPE_LABELS[type] ?? type;

/** A short preview of a block's own text, if it has any. */
function snippet(block: Block): string {
  if (block.t === 'component') return (block as { ref: string }).ref;
  const runs = (block as { runs?: { r: string; text?: string; path?: string }[] }).runs;
  if (!runs) return '';
  const text = runs
    .map((run) => (run.r === 'text' ? run.text : run.r === 'field' ? `{{${run.path ?? ''}}}` : ''))
    .join('')
    .trim();
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}

export const buildTree = perTemplate(readTree);

function readTree(template: TemplateDocument): Tree {
  const places = new Map<string, Place>();
  const canvasItems = new Set<string>();
  const grouped = new Set<string>();
  const locked = new Set<string>();
  const canvases = new Map<string, { children: { locked?: boolean }[] }>();
  const nodes = new Map<string, OutlineNode>();
  const sections: Tree['sections'] = template.sections.map((section, index) => ({
    id: section.id,
    label: t('ed.tree.section', 'Section {n}', { n: index + 1 }),
    blocks: [],
  }));
  // The node of the nearest block around each trail position.
  const stack: { trail: string; node: OutlineNode }[] = [];

  walkTemplate(template, (node, _path, _scope, trail) => {
    if (node.kind !== 'Block') return;
    const key = trail.join('/');
    while (stack.length > 0 && !key.startsWith(`${stack.at(-1)?.trail}/`)) stack.pop();
    const block = node.value;
    const text = snippet(block);
    const outline: OutlineNode = {
      id: block.id,
      type: block.t,
      label: text
        ? t('ed.tree.text2', '{typeLabel}: {text}', { typeLabel: typeLabel(block.t), text })
        : typeLabel(block.t),
      children: [],
    };
    if (!nodes.has(block.id)) nodes.set(block.id, outline);

    const [root, sectionIndex, area] = trail as (string | number)[];
    const inComponent = root === 'components';
    const parent = stack.at(-1);
    const onCanvas =
      parent?.node.type === 'canvas' &&
      trail.at(-1) === 'block' &&
      typeof trail.at(-2) === 'number';
    const place: Place = {
      section: inComponent ? -1 : (sectionIndex as number),
      area: inComponent
        ? 'component'
        : area === 'header' || area === 'footer' || area === 'underlay' || area === 'overlay'
          ? area
          : 'body',
      ...(inComponent && { component: sectionIndex as unknown as string }),
      ...(onCanvas && { canvas: parent.node.id, index: trail.at(-2) as number }),
    };
    if (!places.has(block.id)) places.set(block.id, place);
    if (block.t === 'canvas') canvases.set(block.id, block as never);
    if (onCanvas) {
      canvasItems.add(block.id);
      if (canvasItems.has(parent.node.id)) grouped.add(block.id);
      if (canvases.get(parent.node.id)?.children[trail.at(-2) as number]?.locked)
        locked.add(block.id);
    }
    if (stack.some((entry) => locked.has(entry.node.id))) locked.add(block.id);

    if (parent) parent.node.children.push(outline);
    else if (!inComponent && place.area === 'body')
      sections[sectionIndex as number]?.blocks.push(outline);
    stack.push({ trail: key, node: outline });
  });
  return { sections, places, canvasItems, grouped, locked };
}

/** The first design canvas in a section's body, where design mode adds blocks. */
export function sectionCanvas(template: TemplateDocument, section: number): string | undefined {
  return template.sections[section]?.body.find((block) => block.t === 'canvas')?.id;
}

/** The blocks standing in the same list as `id`, in order; null for a canvas's items. */
export function siblings(template: TemplateDocument, id: string): Block[] | null {
  const visit = (value: unknown): Block[] | null => {
    if (Array.isArray(value)) {
      if (value.some((item) => item?.id === id && typeof item.t === 'string')) return value;
      for (const item of value) {
        const found = visit(item);
        if (found) return found;
      }
      return null;
    }
    if (!value || typeof value !== 'object') return null;
    for (const child of Object.values(value)) {
      const found = child && typeof child === 'object' ? visit(child) : null;
      if (found) return found;
    }
    return null;
  };
  return visit(template.sections) ?? visit(template.components);
}
