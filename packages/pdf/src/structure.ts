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

/**
 * An element, by its place in the tree, a marked piece of content of its page, by number, or an
 * annotation of its page (a link), by its place in the page's list (adr/0174).
 */
type Kid = { node: number } | { mcid: number } | { annotation: number };

/** What an element says of itself beyond its role. */
export interface ElementInfo {
  alt?: string | undefined;
  lang?: string | undefined;
  scope?: string | undefined;
  colSpan?: number | undefined;
  rowSpan?: number | undefined;
}

interface PageNode extends ElementInfo {
  role: string;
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
  open(role: string, info?: ElementInfo): void;
  close(): void;
  /**
   * For the page's annotation of this number, a link: a Link element in the open one that holds
   * it. False where it lies in an artifact or outside every element, so it stays untagged.
   */
  link(annotation: number): boolean;
  /**
   * For the page's annotation of this number, a form field: a Form element in the innermost element
   * that is not an artifact, or at the top. A field is content even where its box is drawn as
   * decoration (adr/0176). A radio button says the choice it stands for as its `alt` (adr/0231).
   */
  field(annotation: number, alt?: string): void;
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
    kept[i] = cell || node.kids.some((kid) => !('node' in kid) || kept[kid.node]);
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
        if (!('node' in kid)) return [kid];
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
  /** An element that holds one annotation, in `parent` (-1: at the top). */
  const element = (role: string, parent: number, annotation: number, alt?: string) => {
    if (nodes.length >= room.elements) throw tooMany('tagged elements', MOST_ELEMENTS);
    nodes.push({ role, parent, kids: [{ annotation }], ...(alt !== undefined && { alt }) });
    if (parent >= 0) (nodes[parent] as PageNode).kids.push({ node: nodes.length - 1 });
  };
  return {
    open(role, info = {}) {
      if (role === 'Artifact' || artifacts > 0) {
        artifacts++;
        open.push(-1);
        return;
      }
      if (nodes.length >= room.elements) throw tooMany('tagged elements', MOST_ELEMENTS);
      const parent = open.at(-1) ?? -1;
      const node: PageNode = { role, parent, kids: [] };
      if (info.alt !== undefined) node.alt = info.alt;
      if (info.lang !== undefined) node.lang = info.lang;
      if (info.scope !== undefined) node.scope = info.scope;
      if (info.colSpan !== undefined) node.colSpan = info.colSpan;
      if (info.rowSpan !== undefined) node.rowSpan = info.rowSpan;
      nodes.push(node);
      const index = nodes.length - 1;
      if (parent >= 0) (nodes[parent] as PageNode).kids.push({ node: index });
      open.push(index);
    },
    close() {
      if (open.pop() === -1) artifacts--;
    },
    link(annotation) {
      const parent = open.at(-1);
      if (parent === undefined || parent < 0 || artifacts > 0) return false;
      element('Link', parent, annotation);
      return true;
    },
    field(annotation, alt) {
      const parent = open.findLast((index) => index >= 0) ?? -1;
      element('Form', parent, annotation, alt);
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

/** An annotation of a page in the tree: its object, and its key in the parent tree. */
type TreeKid = { node: number } | { mcid: number } | { objr: number };

interface Node extends ElementInfo {
  role: string;
  /** In the whole tree; -1 under the document. */
  parent: number;
  /** The object number of its page. */
  page: number;
  kids: TreeKid[];
}

/** A page joined to the tree: its key, and the keys of its tagged annotations by their place. */
export interface PageKeys {
  key: number;
  annotations: Map<number, number>;
}

export interface Structure {
  /** What the tree may still take. */
  room(): Room;
  /** Throws if the page's tags would take the tree past its limits. */
  check(tags: PageTags): void;
  /**
   * Joins a page whose object is `id` and whose annotations are the objects `annotations`, in order.
   * Pages and tagged annotations take keys of the parent tree from one count, in the order joined.
   */
  add(tags: PageTags, page: { id: number; annotations: readonly number[] }): PageKeys;
  /** The number of objects `write` writes. */
  count(): number;
  /** Writes the tree from object number `first` on; the root of it is `first`. */
  write(first: number, put: (id: number, dict: string) => Promise<void>): Promise<void>;
}

const ref = (id: number) => `${id} 0 R`;

/** Leaves of the number tree: none while one object holds all the entries. */
const leavesFor = (keys: number) => (keys > PER_LEAF ? Math.ceil(keys / PER_LEAF) : 0);

export function createStructure(): Structure {
  const nodes: Node[] = [];
  const top: number[] = [];
  // By key: a page's element of each marked piece of content, or the element of an annotation.
  const entries: ({ page: number[] } | { annotation: number })[] = [];
  let marked = 0;

  return {
    room: () => ({ elements: MOST_ELEMENTS - nodes.length, marks: MOST_MARKS - marked }),
    check({ nodes: added, marks }) {
      if (nodes.length + added.length > MOST_ELEMENTS) {
        throw tooMany('tagged elements', MOST_ELEMENTS);
      }
      if (marked + marks.length > MOST_MARKS) throw tooMany('marked pieces of content', MOST_MARKS);
    },
    add({ nodes: added, marks }, { id, annotations }) {
      const offset = nodes.length;
      const key = entries.length;
      entries.push({ page: marks.map((node) => offset + node) });
      const keys = new Map<number, number>();
      for (const node of added) {
        const { parent, kids, ...own } = node;
        nodes.push({
          ...own,
          parent: parent < 0 ? -1 : offset + parent,
          page: id,
          kids: kids.map((kid): TreeKid => {
            if ('node' in kid) return { node: offset + kid.node };
            if ('mcid' in kid) return kid;
            const object = annotations[kid.annotation];
            if (object === undefined) throw new PdfError('a tag names a link the page lacks');
            keys.set(kid.annotation, entries.length);
            entries.push({ annotation: nodes.length });
            return { objr: object };
          }),
        });
        if (parent < 0) top.push(nodes.length - 1);
      }
      marked += marks.length;
      return { key, annotations: keys };
    },
    count: () => nodes.length + 3 + leavesFor(entries.length),
    async write(first, put) {
      // The root, the document element, the parent tree, its leaves, and then the elements.
      const [root, document, tree] = [first, first + 1, first + 2];
      const leaves = leavesFor(entries.length);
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
        `/Type /StructTreeRoot /K ${ref(document)} /ParentTree ${ref(tree)} /ParentTreeNextKey ${entries.length}${ids}`,
      );
      await put(
        document,
        `/Type /StructElem /S /Document /P ${ref(root)} /K [${top.map((node) => ref(base + node)).join(' ')}]`,
      );
      const entry = (key: number) => {
        const found = entries[key] as { page: number[] } | { annotation: number };
        if ('annotation' in found) return `${key} ${ref(base + found.annotation)}`;
        return `${key} [${found.page.map((node) => ref(base + node)).join(' ')}]`;
      };
      const numbers = (from: number, to: number) =>
        Array.from({ length: to - from }, (_, i) => entry(from + i)).join(' ');
      const total = entries.length;
      if (leaves === 0) {
        await put(tree, `/Nums [${numbers(0, total)}]`);
      } else {
        // Keys in nodes of at most `PER_LEAF` entries, under one that holds them all.
        const kids: string[] = [];
        for (let leaf = 0; leaf < leaves; leaf++) {
          const [from, to] = [leaf * PER_LEAF, Math.min(total, (leaf + 1) * PER_LEAF)];
          await put(tree + 1 + leaf, `/Limits [${from} ${to - 1}] /Nums [${numbers(from, to)}]`);
          kids.push(ref(tree + 1 + leaf));
        }
        await put(tree, `/Kids [${kids.join(' ')}]`);
      }
      for (const [i, node] of nodes.entries()) {
        // The content of an element is on its page, so a number says which piece.
        const kids = node.kids.map((kid) =>
          'node' in kid
            ? ref(base + kid.node)
            : 'mcid' in kid
              ? formatNumber(kid.mcid)
              : `<< /Type /OBJR /Obj ${ref(kid.objr)} /Pg ${ref(node.page)} >>`,
        );
        const table = [
          ...(node.scope !== undefined ? [`/Scope ${formatName(node.scope)}`] : []),
          ...(node.colSpan !== undefined && node.colSpan > 1 ? [`/ColSpan ${node.colSpan}`] : []),
          ...(node.rowSpan !== undefined && node.rowSpan > 1 ? [`/RowSpan ${node.rowSpan}`] : []),
        ];
        const fields = [
          '/Type /StructElem',
          `/S ${formatName(node.role)}`,
          `/P ${ref(idOf(node.parent))}`,
          `/Pg ${ref(node.page)}`,
          `/K [${kids.join(' ')}]`,
          ...(node.role === 'Note' ? [`/ID ${noteId(i)}`] : []),
          ...(node.alt !== undefined ? [`/Alt ${textString(node.alt)}`] : []),
          ...(node.lang !== undefined ? [`/Lang ${textString(node.lang)}`] : []),
          ...(table.length > 0 ? [`/A << /O /Table ${table.join(' ')} >>`] : []),
        ];
        await put(base + i, fields.join(' '));
      }
    },
  };
}
