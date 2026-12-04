# 0034. Expressions and exact decimals

- Status: proposed
- Date: 2026-12-04

## Context

Templates calculate, compare and total payload values. Floating point makes `0.1 + 0.2` differ from `0.3`, and
templates and payloads are not trusted. Once templates depend on an answer, changing it changes documents.

## Decision

- jsep 1.6.0 reads the text; our own code takes only the allowed forms into our own tree and works that out.
- Allowed: numbers, text, `true`, `false`, `null`; names, `.name`, `[key]`; `-`, `not` or `!`; `+ - * / %`;
  `== != < <= > >=`; `and` or `&&`, `or` or `||`; `a ? b : c`; `$root`, `$parent`, `$index`, `$first`, `$last`,
  `$count`; and `sum`, `count`, `min`, `max`, `avg`, `round`, `floor`, `ceil`, `abs`. `not` binds tighter than
  `==`.
- Numbers are exact decimals of at most 100 digits and 40 places. A payload number is read as written shortest;
  a whole number above 2^53 is refused. Multiplication beyond 40 places rounds.
- Division keeps 20 places. All rounding takes halves away from zero.
- No conversion between types: `+` does not join text, `qty == "3"` is false, and only true, false and nothing
  are conditions, nothing counting as false.
- Text is ordered by UTF-16 units, so ISO 8601 dates order correctly.
- A name that is missing is an error; `null` is a value. `sum`, `min`, `max` and `avg` leave out nulls; of an
  empty list, `sum` is 0 and the others are nothing. `count(list, condition)` counts where it holds.
- Inside a function's second argument names are those of the item; outer data is reached by `$parent` or
  `$root`, never by falling back.
- Only the data's own properties are read. An expression is at most 1,000 characters, 500 parts and 32 deep,
  and one evaluation does at most 1,000,000 steps.

## Consequences

- Totals are exact; results are the same on every machine, with no `Intl` or floating point.
- Formatting (item 1.4, R2) must take decimals as text, not as JavaScript numbers.
- Money held as decimals in a payload is calculated exactly, but rounding to currency units is the template's
  to ask for with `round`.

## Alternatives considered

- **Floating point, rounded when shown:** sums and comparisons still surprise.
- **A decimal library:** a new dependency for what integers do in little code.
- **Half-even rounding:** less usual on invoices.
