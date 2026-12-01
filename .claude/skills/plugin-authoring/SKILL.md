---
name: plugin-authoring
description: Adding or changing a block plugin (validate, measure, layout, fragment, draw), compatibility rules, /new-block.
---

# Authoring block plugins

**Only content placed in a document is a block plugin.** Actions on blocks are object tools, editing aids are
editor tools, and whole-template or PDF operations are document tools (`docs/design/extensions.md`); never
make those into block plugins.

Every block type is a plugin in `packages/plugins/src/<name>/`. Plugins never change the core model:
the core only knows `{ id, t, ...props }`; the plugin owns everything else. Block list and planned
plugins: `docs/design/model.md` (Block plugins section).

## Folder layout

```
packages/plugins/src/<name>/
├── index.ts          registers the plugin (exports a BlockPlugin)
├── schema.ts         TypeBox props schema, defaults, version, migrations
├── validate.ts       config and data checks
├── measure.ts        min and max widths (intrinsic sizes)
├── layout.ts         LayoutBox with break opportunities and keep rules
├── fragment.ts       splitting at a break opportunity (only if the block can split)
├── draw.ts           display-list commands for a laid-out box
├── a11y.ts           structure tag and alternative text
├── lint.ts           plugin-specific linter rules
├── html.ts           optional: mapping from HTML elements
├── panel.tsx         editor panel (Phase 4+; designer only, never imported by the engine)
├── README.md         what it does, props, behaviour across pages, examples
└── *.test.ts         unit and property tests
tests/golden/blocks/<name>/   template.json, data.json, approved snapshots
```

## The contract

The contract is defined in `docs/design/contracts.md` section 5 (and in code in `@pageloom/engine`):
**validate → measure → layout → fragment → draw**. Plugins report boxes, break opportunities and keep rules;
only the paginator decides where pages break.

```ts
// B is the block as stored (built-in blocks keep their properties beside `t`); C is what boxes are drawn from
interface BlockPlugin<B extends StoredBlock, C = unknown> {
  apiVersion: 1; type: string; version: number;
  schema: TSchema; defaults: Omit<B, keyof BlockBase | 't'>; migrate?(block: unknown, from: number): B;
  validate(block: B, ctx): ValidationIssue[];
  dataPaths(block: B): string[];
  resources?(block: B, data): ResourceRequest[];        // images, PDF pages and every string it will set
  measure(block: B, ctx, constraints): { min: number; max: number; height?: number };
  layout(block: B, ctx, width): LayoutBox<C>;
  fragment?(box: LayoutBox<C>, at: BreakOpportunity, ctx): [LayoutBox<C>, LayoutBox<C>];
  draw(box: LayoutBox<C>, ctx): void;                   // own graphics only, as DisplayCommands
  tags(block: B): StructureRole;
  lint?(block: B, doc): LintIssue[];
  fromHtml?(element, ctx): B | null;
}
```

- `draw` sees only the box: `layout` puts what it paints in `content` (plain data). The engine draws text lines
  and child boxes.
- Methods are synchronous; resources are loaded from `resources()` first. Field and page-number runs arrive as
  text runs.
- Put rows to repeat on later pages in the box's `repeat`; `fragment` leaves them out of later parts.

## Rules

- **Portable:** everything except `panel.tsx` must run in the browser worker and on the server: no React,
  `node:*`, `bun:*`, network or file access. Images, styles, text layout and data arrive through `ctx`.
- **Deterministic:** no clock, randomness or unordered iteration; serial numbers and times come from the
  platform via `ctx`.
- **Units in points;** money as integer minor units; text always measured and shaped by the text engine
  (`ctx.text`), never by guessing widths.
- **Display list only:** `draw` emits `@pageloom/display-list` commands; never writes PDF operators or touches canvas.
- **No global pagination:** never decide page breaks; report break opportunities with costs and keep rules.
- **Splitting:** decide explicitly: never splits (no `fragment`; the paginator moves it whole, scales or warns), or implements `fragment`
  that respects keep rules and minimum sizes. Add render-report warnings for anything adjusted.
- **Safe input:** Markdown, HTML, LaTeX and expressions go through the shared converters and evaluator;
  never `eval`, never RegExp on user patterns.
- **Accessibility:** every visible block returns a tag; images and icons need alt text or `decorative`.
- **Props changes** bump `version` and add `migrate` with a stored fixture of the old props.
- **Speed:** measuring is cacheable by (props, data values, constraints); no work in `draw` that belongs in `measure` or `layout`.
- **Editor panel** (Phase 4+): plain-language labels, defaults that look good, validation messages from the schema.

## Compatibility rules (existing templates must never change)

| Situation | Rule |
|---|---|
| New plugin | Purely additive; no edits to other plugins; the full golden suite must stay byte-identical |
| Needs shared engine changes | Treat as an engine change: compatibility profile, template corpus diff, published templates stay pinned |
| Changing an existing plugin's props | Bump `version`, add `migrate` from every older version, store a fixture per old shape, prove migrated templates render identically |
| Removing or renaming | Deprecate first (hidden from Add panel, linter warning), keep rendering for published versions, remove only in a major engine version with a migration |
| Older engine meets newer plugin | Published versions record `requires` (minimum engine and plugin versions); older engines refuse clearly; the editor shows unknown blocks as placeholders |
| HTML mappings | Declare a priority; conflicts resolved by the explicit precedence list, with import tests |
| New lint rules | Warnings only until reviewed against the corpus |
| Names | Built-in names reserved; third-party plugins use `x-vendor/name` |
| Speed and size | Plugin benchmarks and bundle budgets in CI; panels lazy-loaded |
| Contract changes | `BlockPlugin.apiVersion`; breaking changes bump it and ship an adapter |

```ts
requires: { engine: '1.6.0', plugins: { table: 3, icon: 1, 'x-acme/rating': 2 } }   // on every published version
```

## Steps for a new block

1. Write `README.md` first: purpose, props, behaviour at page breaks, examples. Get approval.
2. `schema.ts` with defaults and tests (canonical round trip, strictness).
3. `validate.ts`, `measure.ts`, `layout.ts`, `fragment.ts`, `draw.ts`, `a11y.ts` with unit and property tests
   (never overflows its box, fragmenting never loses content).
4. Golden tests in `tests/golden/blocks/<name>/`: normal case, long data, at a page boundary, three scripts.
5. `lint.ts`, `dataPaths`, optional `fromHtml`.
6. Register in `packages/plugins/src/registry.ts`; add it to `docs/design/model.md` and the template schema docs.
7. Confirm the whole golden suite is unchanged (byte-identical) except the new block's own tests.
8. `/check`, then commit as `feat(plugins): <name> block (<build-plan ID>)`.
