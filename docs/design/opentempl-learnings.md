# Learnings from OpenTempl

OpenTempl (https://github.com/noah-thing/opentempl, MIT, one maintainer) is an open-source Canva alternative:
fixed-size visual designs, a Yjs document model, SVG rendering, rasterized PDF export, an encrypted live-sharing
relay, PDF and PowerPoint import, and an MCP server. It overlaps with Pageloom's design mode, not its core
(data binding, pagination, vector PDFs, deterministic engine). We adopt its good **patterns**, not its rendering
pipeline.

## What we adopt

| ID | Idea | Pageloom spec | Phase |
|---|---|---|---|
| OT.1 | MCP server: draft → engine-rendered preview → "open in studio" link | `docs/specs/mcp-server.md` | Print tools after print 0.2; template tools after Phase 3 API |
| OT.2 | Design check: contrast, tiny text, low-resolution images and more | `docs/specs/design-check.md` | Phase 4 (rules in core earlier) |
| OT.3 | Templates as code: styles separate from layouts, helper kit, validating build | `docs/specs/templates-as-code.md` | Phase 4 (with starters, 4.12) |
| OT.4 | End-to-end encrypted sharing for co-editing (key in the link's `#`, HKDF, AES-GCM, relay stores ciphertext) | Notes below | Phase 5 (with 5.9) |
| OT.5 | Import PowerPoint and PDF as editable templates | Backlog 34 | Phase 5 or after launch |
| OT.6 | Growth: `llms.txt`, generated comparison and use-case pages, template gallery pages, one-line installers | Launch checklist | Print 1.0 launch and Phase 6 |

## What we do not adopt

- PDF export as page images (we write vector PDFs with real text).
- Text measured by the browser's canvas (we shape with HarfBuzz, deterministic in every runtime).
- Headless Chrome for previews (our engine renders previews itself).

## OT.4 encrypted sharing notes (for Phase 5)

- The share link carries a random secret after `#`, which browsers never send to servers.
- HKDF derives a room ID (sent to the relay) and an AES-GCM key (never leaves the device).
- Every Yjs update is encrypted before upload; the relay stores and fans out ciphertext only; clients compact the
  log by uploading an encrypted snapshot.
- Limits: message size with chunking, room size, idle expiry, "stop sharing" deletes the room.
- Fits banks and other privacy-sensitive customers; workspace sharing with accounts stays the default.

## Reuse rule

If any OpenTempl code is copied (not just ideas), keep its MIT copyright notice in the file header and add it to
`THIRD_PARTY_NOTICES.md`. Review copied code like any untrusted contribution. Prefer reimplementing in
Pageloom's architecture.
