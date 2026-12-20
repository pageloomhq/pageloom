# 0192. Template bundles

- Status: accepted
- Date: 2026-12-20

## Context

5.13 (I5 in docs/specs/images-assets-design.md, section 7) asks for template bundles: a template
with its assets as one file, restored in another workspace or a self-hosted install, re-checking
every asset. Fonts are referenced by family and "carried in template bundles" (fonts.md).

## Decision

- `GET /v1/workspaces/:w/templates/:t/export[?version=n]` answers a zip (any member, `read` keys):
  `manifest.json` `{format: 'pageloom-bundle', version: 1, name, templateVersion, assets: [{id,
  name, sha256}], fonts: [{family, weight, style, sha256}]}`, `template.json` (the draft or the
  version), `assets/<sha256>` (the original upload of every asset the template names) and
  `fonts/<sha256>` (the workspace faces of the families the template lists that are not built in).
  A fixed file time and sorted fonts make the same template give the same bytes.
- Import is a fourth format of `POST .../templates/import`: `format: 'bundle'`, `source` = the zip
  as base64 (body limit 50 MB). Reading refuses, before inflating, more than 400 files, a file over
  30 MB or 100 MB in all (`bundle.too_large`); a missing file or one whose SHA-256 differs from the
  manifest (`bundle.missing_file`, `bundle.checksum`); another bundle version (`bundle.version`).
  Every picture, PDF and font is stored again through the normal upload paths (so cleaned and
  checked again, deduplicated by checksum); one refused file is a warning, not a failure. Asset IDs
  in the template are renamed to the new ones; the template is checked like any new template.
- SDK `templates.export(id, {version})` and `templates.importBundle(name, bytes)`; CLI
  `templates export <id> --out <file>` and `import <file> --format bundle`. Studio: Export on the
  template page, Pageloom bundle on the import screen.
- No signature on bundles: they carry no rights, and everything in them is checked as an upload.

## Consequences

- A template moves between cloud workspaces and self-hosted installs with its pictures and fonts.
- Not in a bundle: sample sets stay (they are in the template), but version history, comments,
  approvals, form links and deployments do not travel. Components are inside the template already.
- Page image export (also listed under I5) needs a server rasteriser; it waits (no browser in
  production, and no rasteriser dependency is approved).
