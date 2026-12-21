# Concepts

A few ideas explain most of how Pageloom works.

## Templates

A template says what a document looks like. There are two kinds:

- **Studio templates** are JSON (model v2): pages, sections, blocks such as paragraphs, tables,
  images, charts and formulas, and styles. You design them in the studio, or write them as code.
- **HTML templates** are an HTML page with CSS and `{{placeholders}}`. Pageloom lays them out with
  its own engine, not a browser, and lists any HTML or CSS it skipped as warnings.

Both kinds go through the same engine, so a template looks the same in the studio preview, in the API
and in a self-hosted install.

## Data and the data check

Each PDF is the template plus a JSON object of data. A template can carry a data schema: the fields
it expects, their types and rules such as lengths, ranges and allowed values. Pageloom checks every
request against it before laying anything out. When data does not fit you get every problem at once,
each with a stable [error code](/reference/errors), a path and a message, and you are never charged.

Use `validate` to check data for free, with or without a full layout.

## Versions and environments

Publishing a template makes a numbered version that never changes. Deploy a version to `staging` or
`production`, and pin your requests to an environment or a version number. Changing the template
in the studio never changes what your code gets until you publish and deploy again, and you can roll
an environment back to the version before.

Before publishing, the studio compares the draft with the published version on every sample data
set: changed pages, new warnings and breaking changes to the data schema.

## Same input, same bytes

The engine uses no clock and no randomness. The same template version, data and options give a PDF
with identical bytes, which makes PDFs easy to test, cache and archive. (Password-protected PDFs are
the one exception: each file gets its own random keys.)

## Keys, credits and test mode

- `sk_test_...` keys are free; every page they make is marked TEST.
- `sk_live_...` keys use credits, one per page. Requests that are refused, or PDFs that could not be
  finished, are never charged.

Every POST takes an `Idempotency-Key`, so a retried request never runs or charges twice.

## Units

Sizes in templates are points (1/72 inch). The studio shows millimetres or inches if you prefer, and
stores points.
