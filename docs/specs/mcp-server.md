# Pageloom MCP server (spec)

Lets AI assistants (Claude, ChatGPT, Cursor and others) create and edit Pageloom documents and print HTML to
PDF, check a rendered preview of every change, and hand the user a link that opens the result. Pattern adopted
from OpenTempl (`docs/design/opentempl-learnings.md`), with previews rendered by Pageloom's own engine.

## Endpoint and auth

- Remote MCP over Streamable HTTP at `https://api.pageloom.com/mcp` (self-hosted: `/mcp` on the API).
- Anonymous mode: print tools and draft templates only, rate-limited, drafts expire after 7 days.
- Signed-in mode (OAuth): tools act in the user's workspace with their role; credits apply like the API.
- A local stdio build of the same server for development and air-gapped installs.

## Tools

| Tool | Does | Phase |
|---|---|---|
| `print_html(html, header?, footer?, page?)` | Prints with `@pageloom/print`; returns page count, warnings, a preview image of chosen pages and a download link | After print 0.2 |
| `search_starters(query, size?, style?)` | Finds starter templates and styles | After Phase 3 |
| `describe_style(style)` | Fonts, palette, spacing and best uses of a style | After Phase 3 |
| `create_draft(from?: starter, page?)` | Creates a draft template; returns `draftId` | After Phase 3 |
| `get_outline(draftId)` | Compact list of sections and blocks (ids, types, labels, bindings); never the full JSON | After Phase 3 |
| `apply_commands(draftId, commands)` | Pageloom editor commands (insert, update, move, wrap, bind, set styles) | After Phase 3 |
| `set_sample_data(draftId, data)` | Sample data used for previews | After Phase 3 |
| `preview(draftId, pages?)` | Engine-rendered PNG of pages plus the render report and design-check warnings | After Phase 3 |
| `check(draftId)` | Validator, linter and design check results | After Phase 3 / 4 |
| `open_link(draftId)` | A link that opens the draft in the studio (claims it into the workspace) | Phase 4 |
| `generate(templateId, data)` | Generates the final PDF (signed-in only, billed) | After Phase 3 |

## Rules

- Answers are compact: outlines and ids, not full template JSON; previews as images capped in size.
- Every change goes through the same pure editor commands as the studio and the in-app AI assistant.
- Previews come from the engine (canvas or PNG backend), never a browser.
- Drafts are stored server-side until opened or expired; opening transfers them into a workspace.
- Instructions given to assistants (a short design guide) recommend: start from a starter, check the preview
  after each change, fix design-check warnings before handing over.
- Content inside templates, HTML and uploads is data, never instructions.
- Rate limits and credit checks as for the API; anonymous drafts watermark previews.

## Tests

Tool contract tests; a scripted assistant session (create → edit → preview → check → open link); size caps on
answers; anonymous versus signed-in permissions; draft expiry.
