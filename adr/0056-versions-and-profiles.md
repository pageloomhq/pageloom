# 0056. Engine version and compatibility profiles

- Status: accepted
- Date: 2026-12-06

## Context

Item 1.11 makes the engine's versioning real: published template versions must keep rendering as they did when the
engine improves (`docs/design/engine.md`, guarantee 1). ADR 0055 left the engine version to be passed in by callers.
1.11a builds the mechanism; 1.11b narrows the public entry point and shows two builds side by side.

## Decision

- **Version:** `engineVersion`, `major.minor.patch`, in `packages/engine/src/version.ts`, equal to the `version` in
  `packages/engine/package.json` (a test keeps them equal). The engine starts at `0.1.0`. Hosts pass it to
  `computeRequires` and `checkRequires` (adr/0055).
- **Profile:** a named, frozen set of layout switches. `options.profile` on `layoutDocument` (and so on
  `generatePdf`) selects one; with none, the latest. An unknown name is `engine.profile`, before any work.
- **Adding a switch:** a fix that would change the layout of existing templates adds a named switch to
  `ProfileSwitches`, reads it where the behaviour differs, and a new profile that turns it on. Existing profiles keep
  the old value. A fix that changes nothing a template can show needs no profile.
- **Recorded:** `LaidOutDocument.engine = { version, profile }`, so a publish stores both and re-renders with the
  same profile.
- **Reading a switch:** a plugin reads `ctx.switches` (in `MeasureContext`, so in layout too), a record of names to
  strings, numbers or booleans. Engine code reads the profile's switches directly.
- **Now:** one profile, `1`, with no switches. No fix has needed a second, and a switch with nothing behind it would
  be invented. The first real switch comes with its fix and adds profile `2`. The mechanism is proved by a test
  that gives `layoutDocument` its own list of profiles (`options.profiles`, for tests only): a stand-in block is
  taller under the profile that turns its switch on, each profile is byte-stable, profile 1 equals the output
  from before the switch, and no profile gives the latest. The build-plan check, two engine versions side by
  side, is therefore proved for the mechanism, not yet for a shipped fix.
- **Surface:** `src/index.ts` is the public API; `src/internal.ts` (`@pageloom/engine/internal`) holds what the
  engine's own scripts, tests and benchmarks use, and what a designer's canvas will, with no promise that it stays.
  `src/surface.test.ts` snapshots the public names, so a change to what hosts can use is deliberate.
- **Not in this item:** `renderPreview` (canvas path, with 1.12), `validatePayload` (2.9) and `htmlToTemplate` (3.9),
  although `engine.md` lists them.

## Consequences

- Profiles are never removed inside a major version. Each carries the cost of keeping the old behaviour; the corpus
  diff on every release (guarantee 1) shows when one is needed.
- The profile is not part of `requires`: it is chosen by the publisher, not derived from the template.
