# 0131. Licence and release pipeline for the print packages

- Status: accepted
- Date: 2026-12-17

## Context

1.0 launch checklist (`docs/specs/print-package.md` section 20): licence final, npm provenance, a signed Docker
image. The user chose a dual licence: AGPL-3.0 plus a commercial licence.

## Decision

- **Licence:** `@pageloom/print`, `print-images`, `print-fonts-noto` and `print-preview` carry the SPDX
  expression `AGPL-3.0-only OR LicenseRef-Pageloom-Commercial`. `LICENSE` (the AGPL text) and
  `COMMERCIAL-LICENSE.md` (intent of the commercial option, a draft for legal review) sit at the repo root and
  ship in the bundle; the release check fails if either, the licence field or the Twemoji notice is missing.
  Bundled fonts keep their own licences (OFL 1.1, CC BY 4.0 for Twemoji artwork).
- **Release:** `.github/workflows/release.yml`, started by hand only. Its default is a dry run (build, release
  check, `npm pack --dry-run`). With `publish` on, it runs in the `release` environment and:
  - publishes to npm with the `NPM_TOKEN` secret and `--provenance` (trusted publishing can replace the
    token once the package exists);
  - pushes `ghcr.io/pageloomhq/print-server:<version>` with build provenance and an SBOM, and signs the
    digest with keyless cosign.
- Actions are pinned by commit, as in CI.

## Not done

Pricing, commercial terms and contact; the npm trusted publisher and the `release` environment's reviewers are
settings outside the repository. Nothing is published until the user says so.

## Consequences

Anyone may use the packages under the AGPL; closed-source use needs the commercial licence. Each release is
traceable to the workflow run that built it.
