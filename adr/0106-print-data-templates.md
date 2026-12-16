# 0106. Print data templates

- Status: accepted
- Date: 2026-12-16

## Context

PR.8: the spec's `data` and `helpers` options (section 10) were left out with `print.not_supported`. The rules
say expressions use jsep and our evaluator, never `eval`, and no JavaScript from a document runs.

## Decision

- **Where:** `packages/print/src/templates.ts`, as text, on the body HTML and every header and footer (the
  variants too), before the HTML is read. Only when `data` is given; without it `{{` is plain text in the body.
- **Syntax (a Handlebars subset):** `{{expr}}` (HTML-escaped), `{{{expr}}}` (as written), `{{#each expr}}...
  {{else}}...{{/each}}`, `{{#if expr}}...{{else}}...{{/if}}`, `{{! note }}`, `\{{` for a literal. Other blocks
  are syntax errors. Inside a tag, `@index`, `@first`, `@last`, `@root` read as `$index`... , `../x` as
  `$parent.x`, `this.x` as `x`, and `this` alone is the current item. Everything else is an expression for
  `parseExpression` and `evaluate` from core, with exact decimals and one work budget for the whole print.
- **Truth for `#if`:** false, null, empty text, an empty list and 0 are false; a missing value is false.
- **Helpers:** `{{name arg ...}}` when `name` is a helper and arguments follow, each argument an expression.
  Built in: `formatNumber v [decimals] [locale]`, `formatCurrency v "EUR" [locale]`, `formatDate v [style]
  [locale]` (the engine's `formatValue`), `upper`, `lower`. The caller's `helpers` win over these, get plain
  values (numbers as JS numbers) and must return text, which is escaped. `amountInWords`, `qr` and `barcode`
  warn `print.not_supported` (amount in words is not in the engine yet; codes need a block from HTML).
- **Missing values:** `template.missing_value` warning and empty output. In headers and footers the
  placeholder tags (`page`, `pages`, `title`, `date`, `date:...`, `url`, `section`) are left for the
  placeholder step, and so is a tag the data lacks, so `variables` still fill it.
- **Errors:** template syntax is `html.parse_error` at `html` or `footer.html` and the like; a value of the
  wrong kind (a list shown as text, `#each` over text, a date helper on a number) is `print.invalid_options`
  at `data`. `data` must be JSON (plain objects, lists, finite numbers, text, booleans, null; 64 levels).
  The result is bounded by `limits.maxHtmlBytes` (`html.too_large`).
- **CLI:** `--data <file.json>`.

## Consequences

- `{{{ }}}` inserts HTML from the data as is; it is read like the rest of the document, which never runs
  scripts or handlers, but it can change the layout. The spec's "sanitized" means only that much for now.
- Templates work on text, so a tag inside an attribute works, and a block can open in one element and close
  in another; the HTML reader copes with what results.
