// The structure tree of a tagged PDF: what each marked piece of a page is, and how the pieces
// nest (adr/0049). A page's tags are recorded on their own and joined to the tree only once the
// page is accepted, so a page that is refused leaves nothing behind.
import { PdfError } from './error';
import { textString } from './metadata';
import { formatName, formatNumber } from './syntax';

/** The most elements a document's tree holds, and the most pieces of content it marks. */
export const MOST_ELEMENTS = 500_000;
export const MOST_MARKS = 2_000_000;

/** The most entries in one node of the number tree that maps pages to their marked content. */
const PER_LEAF = 200;

/** An element, by its place in the tree, or a marked piece of content of its page, by number. */
type Kid = { node: number } | { mcid: number };

interface PageNode {
  role: string;
  alt?: string;
  lang?: string;
  scope?: string;
  /** In the page's own list; -1 at the top. */
  parent: number;
  kids: Kid[];
}

export interface PageTags {
  nodes: PageNode[];
  /** The element of each marked piece of content, by its number on the page. */
  marks: number[];
}

export interface TagRecorder {
  open(role: string, alt?: string, lang?: string, scope?: string): void;
  close(): void;
  /** For a piece of content: the number and role it is marked with, or nothing for an artifact. */
  leaf(): { mcid: number; role: string } | undefined;
  /** The tags of the page, without the elements that hold no content. */
  done(): PageTags;
}

/** What a tree may still take. */
export interface Room {
  elements: number;
  marks: number;
}

const tooMany = (what: string, most: number) =>
  new PdfError(`the document has more than ${most} ${what}`);

/** Elements with no content, and none that has, are left out, but for the cells of a table. */
function pruned({ nodes, marks }: PageTags): PageTags {
  // A parent stands before its children, so going back finds the children first.
  const kept = new Array<boolean>(nodes.length).fill(false);
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i] as PageNode;
    // A cell may be empty and still stand where it is: the cells of a row are its columns.
    const cell = node.role === 'TD' || node.role === 'TH';
    kept[i] = cell || node.kids.some((kid) => 'mcid' in kid || kept[kid.node]);
  }
  const place = new Array<number>(nodes.length).fill(-1);
  const result: PageNode[] = [];
  for (const [i, node] of nodes.entries()) {
    if (!kept[i]) continue;
    place[i] = result.length;
    result.push({
      ...node,
      parent: node.parent < 0 ? -1 : (place[node.parent] as number),
      kids: node.kids.flatMap((kid): Kid[] => {
        if ('mcid' in kid) return [kid];
        return kept[kid.node] ? [{ node: kid.node }] : [];
      }),
    });
  }
  // The kids named an element by its old place.
  for (const node of result) {
    node.kids = node.kids.map((kid) => ('node' in kid ? { node: place[kid.node] as number } : kid));
  }
  return { nodes: result, marks: marks.map((node) => place[node] as number) };
}

/** Notes the tags of one page as its commands go by, within what the document may still hold. */
export function recordTags(
  room: Room = { elements: MOST_ELEMENTS, marks: MOST_MARKS },
): TagRecorder {
  const nodes: PageNode[] = [];
  const marks: number[] = [];
  // The element each open tag made, or -1 for an artifact, which makes none.
  const open: number[] = [];
  let artifacts = 0;
  return {
    open(role, alt, lang, scope) {
      if (role === 'Artifact' || artifacts > 0) {
        artifacts++;
        open.push(-1);
        return;
      }
      if (nodes.length >= room.elements) throw tooMany('tagged elements', MOST_ELEMENTS);
      const parent = open.at(-1) ?? -1;
      nodes.push({
        role,
        ...(alt !== undefined && { alt }),
        ...(lang !== undefined && { lang }),
        ...(scope !== undefined && { scope }),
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
      if (marks.length >= room.marks) throw tooMany('marked pieces of content', MOST_MARKS);
      const node = nodes[index] as PageNode;
      const mcid = marks.length;
      marks.push(index);
      node.kids.push({ mcid });
      return { mcid, role: node.role };
    },
    done: () => pruned({ nodes, marks }),
  };
}

interface Node {
  role: string;
  alt?: string;
  lang?: string;
  scope?: string;
  /** In the whole tree; -1 under the document. */
  parent: number;
  /** The object number of its page. */
  page: number;
  kids: Kid[];
}

export interface Structure {
  /** What the tree may still take. */
  room(): Room;
  /** Throws if the page's tags would take the tree past its limits. */
  check(tags: PageTags): void;
  add(tags: PageTags, page: { index: number; id: number }): void;
  /** The number of objects `write` writes for a document of this many pages. */
  count(pages: number): number;
  /** Writes the tree from object number `first` on; the root of it is `first`. */
  write(
    first: number,
    pages: number,
    put: (id: number, dict: string) => Promise<void>,
  ): Promise<void>;
}

const ref = (id: number) => `${id} 0 R`;

/** Leaves of the number tree: none while one object holds all the entries. */
const leavesFor = (pages: number) => (pages > PER_LEAF ? Math.ceil(pages / PER_LEAF) : 0);

export function createStructure(): Structure {
  const nodes: Node[] = [];
  const top: number[] = [];
  // Per page, the element of each marked piece of content.
  const parents = new Map<number, number[]>();
  let marked = 0;

  return {
    room: () => ({ elements: MOST_ELEMENTS - nodes.length, marks: MOST_MARKS - marked }),
    check({ nodes: added, marks }) {
      if (nodes.length + added.length > MOST_ELEMENTS) {
        throw tooMany('tagged elements', MOST_ELEMENTS);
      }
      if (marked + marks.length > MOST_MARKS) throw tooMany('marked pieces of content', MOST_MARKS);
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
    count: (pages) => nodes.length + 3 + leavesFor(pages),
    async write(first, pages, put) {
      // The root, the document element, the parent tree, its leaves, and then the elements.
      const [root, document, tree] = [first, first + 1, first + 2];
      const leaves = leavesFor(pages);
      const base = first + 3 + leaves;
      const idOf = (node: number) => (node < 0 ? document : base + node);
      // A note has an ID (PDF/UA), found through the ID tree (adr/0128). Padded, so the names sort.
      const noteId = (i: number) => `(note${String(i).padStart(7, '0')})`;
      const notes = [...nodes.entries()].filter(([, node]) => node.role === 'Note');
      const ids = notes.length
        ? ` /IDTree << /Names [${notes.map(([i]) => `${noteId(i)} ${ref(base + i)}`).join(' ')}] >>`
        : '';
      await put(
        root,
        `/Type /StructTreeRoot /K ${ref(document)} /ParentTree ${ref(tree)} /ParentTreeNextKey ${pages}${ids}`,
      );
      await put(
        document,
        `/Type /StructElem /S /Document /P ${ref(root)} /K [${top.map((node) => ref(base + node)).join(' ')}]`,
      );
      const entry = (page: number) => {
        const found = parents.get(page) ?? [];
        return `${page} [${found.map((node) => ref(base + node)).join(' ')}]`;
      };
      const numbers = (from: number, to: number) =>
        Array.from({ length: to - from }, (_, i) => entry(from + i)).join(' ');
      if (leaves === 0) {
        await put(tree, `/Nums [${numbers(0, pages)}]`);
      } else {
        // Page numbers in nodes of at most `PER_LEAF` entries, under one that holds them all.
        const kids: string[] = [];
        for (let leaf = 0; leaf < leaves; leaf++) {
          const [from, to] = [leaf * PER_LEAF, Math.min(pages, (leaf + 1) * PER_LEAF)];
          await put(tree + 1 + leaf, `/Limits [${from} ${to - 1}] /Nums [${numbers(from, to)}]`);
          kids.push(ref(tree + 1 + leaf));
        }
        await put(tree, `/Kids [${kids.join(' ')}]`);
      }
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
          ...(node.role === 'Note' ? [`/ID ${noteId(i)}`] : []),
          ...(node.alt !== undefined ? [`/Alt ${textString(node.alt)}`] : []),
          ...(node.lang !== undefined ? [`/Lang ${textString(node.lang)}`] : []),
          ...(node.scope !== undefined
            ? [`/A << /O /Table /Scope ${formatName(node.scope)} >>`]
            : []),
        ];
        await put(base + i, entries.join(' '));
      }
    },
  };
}
