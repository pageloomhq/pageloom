# 0002. Template model v2: one JSON tree for both modes

- Status: accepted
- Date: 2026-11-30

## Context

A template is what the studio, builder, API, importers and AI assistant produce, and what the engine renders.
Content must flow across pages (invoices, contracts) and also sit at exact positions (certificates, labels).
Published template versions must keep working as the format grows.

## Decision

Templates use **model v2** (`docs/design/model.md`): a JSON tree of sections, which hold page setup and a body
of blocks; blocks hold blocks or styled text runs.

- One format for document mode (flowing blocks) and design mode (a `canvas` block), mixable in one template.
- `formatVersion` with tested forward migrations; one published JSON Schema generated from TypeBox types;
  no unknown properties except the `x-` namespace and `meta`.
- Stable short IDs, canonical serialization and a content hash.
- Lengths in points; assets referenced by ID; no executable content.
- Block plugins own their props; an unknown namespaced block renders a placeholder and a warning.

## Consequences

- One engine, validator, command set and linter serve every producer and both editing modes.
- Other formats (pdfme, HTML, PDF forms) need converters into v2.
- Every format change needs a migration and a stored example of each past version.
- The model must be right early: block and plugin changes must not change the output of existing templates.

## Alternatives considered

- **pdfme's format (positioned fields on fixed pages):** content cannot flow or grow with data. Supported
  only as an import.
- **Separate formats for document and design modes:** two schemas, editors and layout paths, and no mixed
  templates.
- **HTML and CSS as the stored format:** too large a surface to validate, edit visually and keep stable.
  HTML is an input that maps onto v2 blocks.
