// One pass over the template collects what the rules need.
import { childPath } from '../model/limits';
import type { Block, BuiltInBlock, Format, TableProps, TemplateDocument } from '../model/types';
import { walkBlock, walkTemplate } from '../model/walk';
import { type ComponentOrder, orderComponents } from './component-order';

/** A name or ID found at a path. */
export type Found = { name: string; path: string };

/** A use of a component, at a block depth within the component or section holding it. */
export type ComponentUse = Found & { depth: number };

/** The blocks of one component, or of all sections together. */
export type BlockTree = {
  blocks: number;
  /** The most blocks inside one another. */
  depth: number;
  uses: ComponentUse[];
};

export type TemplateIndex = {
  template: TemplateDocument;
  /** Section and block IDs, which share one namespace. */
  ids: Found[];
  blockIds: Set<string>;
  styleUses: Found[];
  fontUses: Found[];
  targetUses: Found[];
  /** Links other than `#blockId`. */
  links: Found[];
  /** Images with no alternative text. */
  unnamedImages: string[];
  /** Footnotes outside the body of a section, or inside another footnote (adr/0128). */
  misplacedFootnotes: string[];
  /** The text of every condition and key; computed values are in the template itself. */
  expressions: (Found & { overItems?: boolean })[];
  /** The data paths read inside a repeat, where a bare name is the item's. */
  itemPaths: Found[];
  /** The formats of fields and columns. */
  formats: { format: Format; path: string }[];
  componentOrder: ComponentOrder;
  sections: BlockTree;
  components: Map<string, BlockTree>;
};

const emptyTree = (): BlockTree => ({ blocks: 0, depth: 0, uses: [] });

export function indexTemplate(template: TemplateDocument): TemplateIndex {
  const index: Omit<TemplateIndex, 'componentOrder'> = {
    template,
    ids: template.sections.map((section, i) => ({ name: section.id, path: `sections[${i}].id` })),
    blockIds: new Set(),
    styleUses: [],
    fontUses: [],
    targetUses: [],
    links: [],
    unnamedImages: [],
    misplacedFootnotes: [],
    formats: [],
    itemPaths: [],
    expressions: template.sections.flatMap(({ when }, i) =>
      when === undefined ? [] : [{ name: when, path: `sections[${i}].when` }],
    ),
    sections: emptyTree(),
    components: new Map(Object.keys(template.components ?? {}).map((name) => [name, emptyTree()])),
  };

  // Blocks already noted as standing inside a repeat, so that nested repeats add no work.
  const inside = new Set<Block>();
  // The components used inside a repeat, whose blocks are then inside it too.
  const repeated = new Set<string>();
  /** Notes what a block inside a repeat reads, which its items answer. */
  const insideRepeat = (top: Block, at: string) => {
    walkBlock(top, (node, within) => {
      const path = within ? `${at}.${within}` : at;
      if (node.kind === 'Run' && node.value.r === 'field') {
        index.itemPaths.push({ name: node.value.path, path: childPath(path, 'path') });
      }
      if (node.kind !== 'Block') return;
      inside.add(node.value);
      if (node.value.t === 'component') {
        repeated.add((node.value as Extract<BuiltInBlock, { t: 'component' }>).ref);
      }
      const block = node.value as Partial<Extract<BuiltInBlock, { t: 'if' }>> & {
        t: string;
        binding?: string;
        styleWhen?: { when: string }[];
      };
      if (block.binding !== undefined) {
        index.itemPaths.push({ name: block.binding, path: childPath(path, 'binding') });
      }
      if (block.t === 'if' && block.when !== undefined) {
        const name = block.when;
        index.expressions.push({ name, path: childPath(path, 'when'), overItems: true });
      }
      for (const [i, { when }] of (block.styleWhen ?? []).entries()) {
        const at = childPath(path, `styleWhen[${i}].when`);
        index.expressions.push({ name: when, path: at, overItems: true });
      }
    });
  };

  walkTemplate(template, (node, path, scope, trail) => {
    const use = (list: Found[], name: string, key: string) =>
      list.push({ name, path: childPath(path, key) });

    switch (node.kind) {
      case 'Block': {
        const block = node.value;
        use(index.ids, block.id, 'id');
        index.blockIds.add(block.id);
        if (block.style !== undefined) use(index.styleUses, block.style, 'style');
        for (const [i, rule] of (block.styleWhen ?? []).entries()) {
          use(index.expressions, rule.when, `styleWhen[${i}].when`);
        }
        const conditions = block as { when?: string; where?: string } & Partial<
          Record<'sortBy' | 'groupBy', string>
        >;
        const keys =
          block.t === 'if'
            ? (['when'] as const)
            : block.t === 'repeat'
              ? (['where', 'sortBy', 'groupBy'] as const)
              : [];
        for (const key of keys) {
          const written = conditions[key];
          // A repeat's own conditions and keys are worked out for each of its items.
          const overItems = block.t === 'repeat';
          if (written !== undefined) {
            index.expressions.push({ name: written, path: childPath(path, key), overItems });
          }
        }
        if (block.t === 'repeat' && !inside.has(block)) {
          const { children } = block as Extract<BuiltInBlock, { t: 'repeat' }>;
          for (const [i, child] of children.entries()) {
            insideRepeat(child, childPath(path, `children[${i}]`));
          }
        }
        // An empty description, `alt: ""`, marks a picture as decorative (adr/0161).
        const alt = (block as { alt?: string }).alt;
        if (block.t === 'image' && alt !== '' && !alt?.trim()) {
          index.unnamedImages.push(path);
        }
        if (block.t === 'table') {
          const { columns = [], rowStyleWhen = [] } = block as TableProps;
          for (const [i, rule] of rowStyleWhen.entries()) {
            use(index.expressions, rule.when, `rowStyleWhen[${i}].when`);
          }
          for (const [i, { format }] of columns.entries()) {
            if (format === undefined) continue;
            index.formats.push({ format, path: childPath(path, `columns[${i}].format`) });
          }
        }

        const tree =
          scope.component === undefined
            ? index.sections
            : (index.components.get(scope.component) as BlockTree);
        const depth = scope.depth + 1;
        tree.blocks += 1;
        tree.depth = Math.max(tree.depth, depth);
        if (block.t === 'component') {
          const { ref } = block as Extract<typeof block, { t: 'component' }>;
          tree.uses.push({ name: ref, path: childPath(path, 'ref'), depth });
        }
        break;
      }
      case 'Run': {
        const run = node.value;
        if (run.r === 'ref') use(index.targetUses, run.target, 'target');
        if (run.r === 'footnote') {
          const outside = trail.some(
            (key) =>
              key === 'header' || key === 'footer' || key === 'underlay' || key === 'overlay',
          );
          const nested = trail.filter((key) => key === 'runs').length > 1;
          if (outside || nested) index.misplacedFootnotes.push(path);
        }
        if (run.r === 'field' && run.format !== undefined) {
          index.formats.push({ format: run.format, path: childPath(path, 'format') });
        }
        break;
      }
      default: {
        const { font, link } = node.value;
        if (font !== undefined) use(index.fontUses, font, 'font');
        if (link?.startsWith('#')) use(index.targetUses, link.slice(1), 'link');
        else if (link !== undefined) use(index.links, link, 'link');
      }
    }
  });

  // A set grows as it is walked, so components used by these are reached too, each once.
  for (const name of repeated) {
    const used = Object.hasOwn(template.components ?? {}, name) ? template.components?.[name] : [];
    for (const [i, block] of (used ?? []).entries()) {
      insideRepeat(block, childPath(childPath('components', name), `[${i}]`));
    }
  }

  return { ...index, componentOrder: orderComponents(index.components) };
}
