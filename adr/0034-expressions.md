# 0034. Expressions and exact decimals

- Status: proposed
- Date: 2026-12-04

## Context

Templates calculate, compare and total payload values. Floating point makes `0.1 + 0.2` differ from `0.3`, and
templates and payloads are not trusted. Once templates depend on an answer, changing it changes documents.

## Decision

- jsep 1.6.0 reads the text; our own code takes only the allowed forms into our own tree and works that out.
  Only the parser may import jsep, whose operators are set for the whole program. As jsep drops some mistakes
  in silence, the text is checked first: no `;`, commas only between a call's arguments, nothing empty, no two
  values side by side, and only the escapes `\n \r \t \b \f \v \" \' \\`.
- Allowed: numbers, text, `true`, `false`, `null`; names, `.name`, `[key]`; `-`, `not` or `!`; `+ - * / %`;
  `== != < <= > >=`; `and` or `&&`, `or` or `||`; `a ? b : c`; `$root`, `$parent`, `$index`, `$first`, `$last`,
  `$count`; and `sum`, `count`, `min`, `max`, `avg`, `round`, `floor`, `ceil`, `abs`. `not` binds tighter than
  `==`.
- Numbers are exact decimals of at most 100 digits and 40 places. A payload number is read as written shortest;
  a whole number above 2^53, and a number given with more than 40 places, are refused. Only the result of a
  multiplication is rounded to 40 places.
- Division keeps 20 places. All rounding takes halves away from zero.
- No conversion between types: `+` does not join text, `qty == "3"` is false, and only true, false and nothing
  are conditions, nothing counting as false.
- Text is ordered by UTF-16 units, so ISO 8601 dates order correctly.
- A name that is missing is an error; `null` is a value. `sum`, `min`, `max` and `avg` leave out nulls; of an
  empty list, `sum` is 0 and the others are nothing. `count(list, condition)` counts where it holds.
- Inside the second argument of `sum`, `count`, `min`, `max` and `avg` names are those of the item; outer data is reached by `$parent` or
  `$root`, never by falling back.
- Only the data's own properties are read. An expression is at most 1,000 characters, 500 parts and 32 deep,
  and one evaluation does at most 1,000,000 steps, with one more for every 100 characters of text compared or
  looked up. A missing name is reported by its full path, such as `orders[1].items[3].qty`.

## Consequences

- Totals are exact; results are the same on every machine, with no `Intl` or floating point.
- Formatting (item 1.4, R2) must take decimals as text, not as JavaScript numbers.
- Money held as decimals in a payload is calculated exactly, but rounding to currency units is the template's
  to ask for with `round`.

## Alternatives considered

- **Floating point, rounded when shown:** sums and comparisons still surprise.
- **A decimal library:** a new dependency for what integers do in little code.
- **Half-even rounding:** less usual on invoices.
