// The structure tree of a tagged PDF: what each marked piece of a page is, and how the pieces
// nest (adr/0049). A page's tags are recorded on their own and joined to the tree only once the
// page is accepted, so a page that is refused leaves nothing behind.
import { PdfError } from './error';
import { textString } from './metadata';
import { formatName, formatNumber } from './syntax';

/** The most elements a document's tree holds, and the most pieces of content it marks. */
export const MOST_ELEMENTS = 500_000;
export const MOST_MARKS = 2_000_000;

type PageKid = { node: number } | { mcid: number };

interface PageNode {
  role: string;
  alt?: string;
  lang?: string;
  /** In the page's own list; -1 at the top. */
  parent: number;
  kids: PageKid[];
}

export interface PageTags {
  nodes: PageNode[];
  /** The element of each marked piece of content, by its number on the page. */
  marks: number[];
}

export interface TagRecorder {
  open(role: string, alt?: string, lang?: string): void;
  close(): void;
  /** For a piece of content: the number and role it is marked with, or nothing for an artifact. */
  leaf(): { mcid: number; role: string } | undefined;
  done(): PageTags;
}

/** Notes the tags of one page as its commands go by. */
export function recordTags(): TagRecorder {
  const nodes: PageNode[] = [];
  const marks: number[] = [];
  // The element each open tag made, or -1 for an artifact, which makes none.
  const open: number[] = [];
  let artifacts = 0;
  return {
    open(role, alt, lang) {
      if (role === 'Artifact' || artifacts > 0) {
        artifacts++;
        open.push(-1);
        return;
      }
      const parent = open.at(-1) ?? -1;
      nodes.push({
        role,
        ...(alt !== undefined && { alt }),
        ...(lang !== undefined && { lang }),
        parent,
        kids: [],
      });
      const index = nodes.length - 1;
      if (parent >= 0) (nodes[parent] as PageNode).kids.push({ node: index });
      open.push(index);
    },
    close() {
      if (open.pop() === -1) artifacts--;
    },
    leaf() {
      const index = open.at(-1);
      if (index === undefined || artifacts > 0 || index < 0) return undefined;
      const node = nodes[index] as PageNode;
      const mcid = marks.length;
      marks.push(index);
      node.kids.push({ mcid });
      return { mcid, role: node.role };
    },
    done: () => ({ nodes, marks }),
  };
}

/** An element, by its place in the tree, or a marked piece of content of its page, by number. */
type Kid = { node: number } | { mcid: number };

interface Node {
  role: string;
  alt?: string;
  lang?: string;
  /** In the whole tree; -1 under the document. */
  parent: number;
  /** The object number of the page of its first content. */
  page: number;
  kids: Kid[];
}

export interface Structure {
  /** Throws if the page's tags would take the tree past its limits. */
  check(tags: PageTags): void;
  add(tags: PageTags, page: { index: number; id: number }): void;
  /** The number of objects `write` writes. */
  count(): number;
  /** Writes the tree from object number `first` on; the root of it is `first`. */
  write(
    first: number,
    pages: number,
    put: (id: number, dict: string) => Promise<void>,
  ): Promise<void>;
}

const ref = (id: number) => `${id} 0 R`;

export function createStructure(): Structure {
  const nodes: Node[] = [];
  const top: number[] = [];
  // Per page, the element of each marked piece of content.
  const parents = new Map<number, number[]>();
  let marked = 0;

  return {
    check({ nodes: added, marks }) {
      if (nodes.length + added.length > MOST_ELEMENTS) {
        throw new PdfError(`the document has more than ${MOST_ELEMENTS} tagged elements`);
      }
      if (marked + marks.length > MOST_MARKS) {
        throw new PdfError(`the document has more than ${MOST_MARKS} marked pieces of content`);
      }
    },
    add({ nodes: added, marks }, { index, id }) {
      const offset = nodes.length;
      for (const node of added) {
        const { parent, kids, ...own } = node;
        nodes.push({
          ...own,
          parent: parent < 0 ? -1 : offset + parent,
          page: id,
          kids: kids.map((kid) => ('node' in kid ? { node: offset + kid.node } : kid)),
        });
        if (parent < 0) top.push(nodes.length - 1);
      }
      parents.set(
        index,
        marks.map((node) => offset + node),
      );
      marked += marks.length;
    },
    count: () => nodes.length + 3,
    async write(first, pages, put) {
      // The root, the document element, the parent tree, and then the elements in order.
      const [root, document, tree, base] = [first, first + 1, first + 2, first + 3];
      const idOf = (node: number) => (node < 0 ? document : base + node);
      await put(
        root,
        `/Type /StructTreeRoot /K ${ref(document)} /ParentTree ${ref(tree)} /ParentTreeNextKey ${pages}`,
      );
      await put(
        document,
        `/Type /StructElem /S /Document /P ${ref(root)} /K [${top.map((node) => ref(base + node)).join(' ')}]`,
      );
      const numbers: string[] = [];
      for (let page = 0; page < pages; page++) {
        const found = parents.get(page) ?? [];
        numbers.push(`${page} [${found.map((node) => ref(base + node)).join(' ')}]`);
      }
      await put(tree, `/Nums [${numbers.join(' ')}]`);
      for (const [i, node] of nodes.entries()) {
        // The content of an element is on its page, so a number says which piece.
        const kids = node.kids.map((kid) =>
          'node' in kid ? ref(base + kid.node) : formatNumber(kid.mcid),
        );
        const entries = [
          '/Type /StructElem',
          `/S ${formatName(node.role)}`,
          `/P ${ref(idOf(node.parent))}`,
          `/Pg ${ref(node.page)}`,
          `/K [${kids.join(' ')}]`,
          ...(node.alt !== undefined ? [`/Alt ${textString(node.alt)}`] : []),
          ...(node.lang !== undefined ? [`/Lang ${textString(node.lang)}`] : []),
        ];
        await put(base + i, entries.join(' '));
      }
    },
  };
}
