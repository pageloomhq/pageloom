# 0005. Deterministic output

- Status: accepted
- Date: 2026-11-30

## Context

The editor preview must equal the generated PDF, a published template must keep producing the same document,
and any production job must be replayable. Retrofitting this means finding every source of variation later.

## Decision

The same template version, data, resource hash, options and engine version give **byte-identical display
lists and PDFs** in the browser and in Bun (`docs/design/contracts.md`, section 8). This holds from Phase 0.

- No clock, randomness or unordered iteration in core, engine, display-list, pdf or plugins.
- Generation time, serial numbers and IDs are passed in; PDF IDs and font subset tags come from hashes.
- Stable ordering and fixed number precision.
- The guarantee starts from prepared resources: the platform cleans and normalizes images before the resource
  provider hands them over, and the resource hash identifies those exact bytes. A server and a browser that
  prepare an image differently have different resource sets.
- Tests render twice, on two runtimes, and compare bytes.

## Consequences

- Golden tests can compare exact output, and repro bundles can verify an expected output hash.
- Layout-changing fixes ship behind compatibility profiles, and published versions record the engine version.
- Parallel rendering must merge in order; WebAssembly and library upgrades can change output and are engine
  changes.
- Every new dependency in a portable package must be checked for sources of variation.

## Alternatives considered

- **Visually equivalent output only:** needs tolerances in tests and cannot prove a replay or a preview.
- **Determinism on the server only:** the browser preview could differ from the PDF.
- **Adding it later:** every clock, random ID and unordered loop would have to be found after the fact.
