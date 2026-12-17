// harfbuzzjs ships the HarfBuzz subsetter without a JavaScript wrapper, so this calls its C API.
import { PdfError } from '../error';

type Ptr = number;
interface SubsetExports {
  memory: { buffer: ArrayBuffer };
  _initialize(): void;
  malloc(size: number): Ptr;
  free(ptr: Ptr): void;
  hb_blob_create(data: Ptr, length: number, mode: number, user: Ptr, destroy: Ptr): Ptr;
  hb_blob_destroy(blob: Ptr): void;
  hb_blob_get_data(blob: Ptr, length: Ptr): Ptr;
  hb_blob_get_length(blob: Ptr): number;
  hb_face_create(blob: Ptr, index: number): Ptr;
  hb_face_destroy(face: Ptr): void;
  hb_face_reference_blob(face: Ptr): Ptr;
  hb_set_add(set: Ptr, value: number): void;
  hb_subset_input_create_or_fail(): Ptr;
  hb_subset_input_destroy(input: Ptr): void;
  hb_subset_input_glyph_set(input: Ptr): Ptr;
  hb_subset_input_set(input: Ptr, type: number): Ptr;
  hb_subset_input_set_flags(input: Ptr, flags: number): void;
  hb_subset_or_fail(face: Ptr, input: Ptr): Ptr;
}

const MEMORY_MODE_WRITABLE = 2;
const FLAG_RETAIN_GIDS = 0x2;
const FLAG_NOTDEF_OUTLINE = 0x40;
const FLAG_NO_LAYOUT_CLOSURE = 0x200;
const SETS_DROP_TABLE_TAG = 3;
// Glyphs are already shaped, so a PDF never reads the layout tables.
const DROPPED_TABLES = ['GDEF', 'GPOS', 'GSUB'];

const tag = (name: string) => [...name].reduce((n, c) => (n << 8) | c.charCodeAt(0), 0) >>> 0;

// Compiling the module is most of the cost of a call; it is kept per wasm file and only the instance
// is new each time.
const compiled = new WeakMap<Uint8Array, Promise<WebAssembly.Module>>();

function moduleOf(wasm: Uint8Array): Promise<WebAssembly.Module> {
  let module = compiled.get(wasm);
  if (!module) {
    module = WebAssembly.compile(wasm);
    compiled.set(wasm, module);
    // A failed compile is tried again next time.
    module.catch(() => compiled.delete(wasm));
  }
  return module;
}

/**
 * Keeps the outlines of the given glyphs (and .notdef) without renumbering them.
 * `wasm` is the content of `harfbuzzjs/dist/harfbuzz-subset.wasm`.
 */
export async function subsetFont(
  wasm: Uint8Array,
  font: Uint8Array,
  glyphIds: Iterable<number>,
): Promise<Uint8Array> {
  // A new instance per call keeps no state between documents.
  const instance = await WebAssembly.instantiate(await moduleOf(wasm), {});
  const hb = instance.exports as unknown as SubsetExports;
  hb._initialize();

  const source = hb.malloc(font.length);
  if (source === 0) throw new PdfError('not enough memory to subset the font');
  new Uint8Array(hb.memory.buffer).set(font, source);
  const blob = hb.hb_blob_create(source, font.length, MEMORY_MODE_WRITABLE, 0, 0);
  const face = hb.hb_face_create(blob, 0);
  hb.hb_blob_destroy(blob);

  const input = hb.hb_subset_input_create_or_fail();
  if (input === 0) throw new PdfError('font subsetting failed');
  hb.hb_subset_input_set_flags(
    input,
    FLAG_RETAIN_GIDS | FLAG_NOTDEF_OUTLINE | FLAG_NO_LAYOUT_CLOSURE,
  );
  const glyphs = hb.hb_subset_input_glyph_set(input);
  for (const glyphId of glyphIds) hb.hb_set_add(glyphs, glyphId);
  const dropped = hb.hb_subset_input_set(input, SETS_DROP_TABLE_TAG);
  for (const name of DROPPED_TABLES) hb.hb_set_add(dropped, tag(name));

  const subset = hb.hb_subset_or_fail(face, input);
  hb.hb_subset_input_destroy(input);
  hb.hb_face_destroy(face);
  if (subset === 0) throw new PdfError('font subsetting failed');

  const result = hb.hb_face_reference_blob(subset);
  const length = hb.hb_blob_get_length(result);
  const data = hb.hb_blob_get_data(result, 0);
  // Copy: the view would die with the instance's memory.
  const out = new Uint8Array(hb.memory.buffer).slice(data, data + length);
  hb.hb_blob_destroy(result);
  hb.hb_face_destroy(subset);
  hb.free(source);
  if (out.length === 0) throw new PdfError('font subsetting failed');
  return out;
}
