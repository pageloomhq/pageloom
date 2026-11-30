# Feature taxonomy and extension points

Every feature fits one of four categories, each with a contract and registry. Only content placed in a
document is a block plugin. All categories follow the plugin compatibility rules (`model.md`): versioned,
namespaced, additive, proven by unchanged golden output.

| Category | What | Contract | Lives in | Examples |
|---|---|---|---|---|
| Block plugins | Content in a document | `BlockPlugin` | `packages/plugins` | Table, image, formula |
| Object tools | Actions on selected blocks, only via pure commands | `ObjectTool { id, apiVersion, appliesTo: BlockType[], commands, panel? }` | `packages/designer/tools/object` (commands in `core`) | Align, distribute, flip, image adjustments, effect presets |
| Editor tools | Editing experience; template changes only via commands | `EditorTool { id, apiVersion, keybindings, overlay?, panel? }` | `packages/designer/tools/editor` | Rulers, grid, eyedropper, thumbnails, clipboard history |
| Document tools | Whole templates or finished PDFs | `DocumentTool { id, apiVersion, run(input), panel? }` | `packages/core/tools` (templates), `packages/pdf/tools` (PDFs) | Section templates, duplication, metadata, PDF/A, PDF utilities |

## Extension points designed in now

| Hook | Now | Unlocks later |
|---|---|---|
| Paint union for fills and strokes | Solid and linear rendered; radial and pattern validated, fall back to solid with a warning | Radial gradients, patterns, gradient borders |
| Display list and writer: shadings, patterns, clip paths, transparency groups, soft masks | Clip paths, soft masks, axial and radial shadings | Gradients, masks, effects |
| Text marks `outline`, `shadow` | In schema | Text outline and shadow |
| Block `effects` with rendering policy (vector preferred; raster effects record resolution; flattened or refused in PDF/A; print warnings) | Model and policy | Shadows, glow, blur, with caution |
| Image `adjust` applied in the preparation stage (cached by settings, deterministic) | Model | Brightness, contrast, saturation, greyscale, filter presets |
| Derived assets: heavy transformations create a new asset when an image is added, never at render time | Asset pipeline | Background removal |
| `path` shapes with SVG path data; boolean operations computed in the editor, stored as the resulting path | Model and rendering | Pen tool, Bézier editing, boolean operations, SVG as editable shapes |
| Editor state store with views and history | Pages panel, history | Clipboard history, facing-pages view |
| PDF package: object-level parsing, rewriting unchanged objects, incremental updates (needed for signatures) | With parser and signatures | Pageloom PDF tools for existing PDFs: links, bookmarks, attachments, metadata, layers, redaction, font inspection and replacement, accessibility tags, comparison |

```ts
type Paint =
  | { kind: 'solid'; color: string }
  | { kind: 'linear'; angle: number; stops: { at: number; color: string }[] }
  | { kind: 'radial'; center: [number, number]; radius: number; stops: { at: number; color: string }[] }
  | { kind: 'pattern'; tile: { w: number; h: number }; content: Block[] | { assetId: string } };
type Stroke = { width: number; paint: Paint; dash?: number[]; cap?: 'butt' | 'round' | 'square'; join?: 'miter' | 'round' | 'bevel' };
type Effect =
  | { kind: 'shadow'; dx: number; dy: number; blur: number; paint: Paint; opacity: number }
  | { kind: 'glow'; radius: number; paint: Paint; opacity: number }
  | { kind: 'blur'; radius: number };
// Marks: outline?: { width: number; paint: Paint }; shadow?: { dx: number; dy: number; blur?: number; color: string }
// Image block: adjust?: { brightness?: number; contrast?: number; saturation?: number; greyscale?: boolean; preset?: string }
// Shape: { t: 'shape'; kind: 'line' | 'rect' | 'ellipse' | 'path'; d?: string; fill?: Paint; stroke?: Stroke }
// Any block: effects?: Effect[]
```

## Build placement

| Item | Category | Phase |
|---|---|---|
| Paint union, shadings, clip paths, soft masks; `effects`, `adjust`, `outline`, `shadow`, `path` in the model | Hooks | 1 |
| Page and section duplication | Document tool | 4 |
| Page and section templates | Document tool | 4 |
| Eyedropper and document colour palette | Editor tool | 4 |
| Snap to grid, grid settings | Editor tool | 4 |
| Radial gradients, pattern fills | Paint rendering | 5 |
| Text outline, unblurred shadow | Mark rendering | 5 |
| Basic image adjustments | Object tool + preparation | 5 |
| Pen tool, Bézier, boolean operations, SVG as shapes | Editor + object tools | After launch, with caution |
| Effects (blurred shadow, glow, blur) | Object tool + policy | After launch, with caution |
| Gradient borders | Stroke paint | After launch |
| Clipboard history, facing-pages view | Editor tools | After launch |
| Background removal | Document tool on assets (external model) | After launch, with caution |
| Pageloom PDF tools for existing PDFs | Separate product on the PDF package | After launch |

## Speed rules

Unused hooks and tools cost nothing (tools load on first use). Raster effects render once into a cached per-block layer, move as bitmaps while dragging and re-render only on change; quick previews skip them. Paths and SVGs are simplified for on-screen zoom. Pattern tiles render once. Image adjustments are applied once in preparation. Thumbnails render in idle time. Clipboard history is bounded. Effects-heavy and vector-heavy cases in the benchmark corpus enforce the budgets.

## Cautions

- **Effects:** raster effects bloat files and can print poorly; always record resolution, prefer vector, flatten or refuse in PDF/A, warn in the linter.
- **Background removal and other AI processing:** runs once when an asset is added, never during rendering, so output stays deterministic and cost is predictable.
- **Vector editing:** keep boolean operations in the editor; the engine only draws paths.
- **PDF tools for existing PDFs:** a separate surface (API `/v1/pdf/*` and its own screens), not part of the template editor.
