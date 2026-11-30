// One pass over the template collects what the rules need.
import { childPath } from '../model/limits';
import type { TemplateDocument } from '../model/types';
import { walkTemplate } from '../model/walk';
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
    sections: emptyTree(),
    components: new Map(Object.keys(template.components ?? {}).map((name) => [name, emptyTree()])),
  };

  walkTemplate(template, (node, path, scope) => {
    const use = (list: Found[], name: string, key: string) =>
      list.push({ name, path: childPath(path, key) });

    switch (node.kind) {
      case 'Block': {
        const block = node.value;
        use(index.ids, block.id, 'id');
        index.blockIds.add(block.id);
        if (block.style !== undefined) use(index.styleUses, block.style, 'style');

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

  return { ...index, componentOrder: orderComponents(index.components) };
}
