# Data, binding and validation

Customers send plain JSON (API or form-fill page). Every shape binds to a block; one validator checks it everywhere before rendering or billing.

## Data shapes

| Shape | Example | Bound to |
|---|---|---|
| Text, number, boolean | `customer.name` | `field` run or block property |
| Dates and money | `invoice.dueDate`, `totals.total` | `field` with format: locale date, currency, amount in words |
| Nested objects | `customer.address.city` | Dot paths |
| List of values | `tags: ["Export", "Priority"]` | `list`, or joined `field` |
| List of objects | `items: [{ sku, qty, price }]` | `table` or `repeat` |
| Groups with rows | `orders[].items[]` | `repeat` containing a `table` |
| Matrix data | `scores: [[90, 85], [70, 95]]` | `table` by position |
| Columns from data | `months: ["Jan", "Feb"]` | table `columnsFrom` |
| Images | `"asset:ast_8f2k"`, URL or base64 | `image` block or run |
| Formulas | `"\\frac{x^2-1}{x+1}"` | `formula` block or run |
| Rich text | `"<p><b>Thanks</b></p>"` | paragraph from the safe HTML subset |
| Addresses | `customer.address` | `address` block, country-aware |
| Missing values | `discount: null` | `if` hides, or a default shows |

## Expressions (jsep parser, our own evaluator, never JavaScript)

- Arithmetic and logic: `qty * price`, `total > 0 and paid`.
- Totals: `sum(items, qty * price)`, `count`, `min`, `max`, `avg`.
- Lists: `where`, `sortBy`, `groupBy` with subtotals.
- Position: `$index`, `$first`, `$last`, `$count`. Scope: `$parent`, `$root`.
- Template calculations: `computed` names usable anywhere.
- Formatting through `Intl`; amount in words in many languages.

## Data schema and validation

- Derived from bindings, then enriched: types, required, list limits, rules. Built so far (adr/0137): `dataSchema` is a JSON Schema subset (`type`, `required`, `properties`, `items`, `minItems`/`maxItems`, `uniqueBy`, `minLength`/`maxLength`, `minimum`/`maximum`, `decimals`, `enum`, `format` date, date-time or email, `message`) checked by `validateData` in core. Patterns (`pattern`, whole value, re2js), `preset` and `normalize` added in adr/0166; warnings and derivation from bindings still to come.
- Rules: required, type, length, range and decimals, allowed values, patterns, date rules relative to fields, row count, unique column values, calculated checks, conditional rules, content fits, `latex`/`latexChem`. Each is error or warning with a message and example.
- Patterns on re2js only (linear time); global presets (email, phone, postal codes, IBAN, VAT, ISBN, ISO codes) and regional tax-ID packs; normalization (trim, remove spaces, upper case).
- Checked before queueing; all errors at once with paths like `orders[1].items[3].qty`; rejected payloads never billed; free dry-run endpoint.
- One validator in `packages/core`, used by API, SDK, editor and forms.
- **Stages:** template, data, expressions, resources, and an optional layout-only render dry run (`?layout=true`); stable error codes from one catalog. Details: `contracts.md` section 7.

```json
{ "error": { "type": "validation_error", "message": "2 problems found", "requestId": "req_…",
  "errors": [ { "path": "customer.vatId", "rule": "format", "message": "VAT number must look like DE123456789" },
              { "path": "items[3].qty", "rule": "range", "message": "qty must be at least 1" } ] } }
```

## Form-fill pages

Generated from the schema: inputs for values, editable tables with add/remove rows for lists, grouped sections for objects, upload fields for images, formula inputs for LaTeX; live validation with the same rules; submits to the normal generate flow.
