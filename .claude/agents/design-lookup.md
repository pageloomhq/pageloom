---
name: design-lookup
description: Finds the exact design rule for a question (for example "what happens when a table row is taller than a page") and returns only the relevant lines. Use instead of reading design files in the main session.
tools: Read, Grep, Glob
model: haiku
---

Search `docs/design/` (and `docs/specs/` if needed) for the rule asked about. Prefer the pageloom-dev MCP
`design_section` tool when available. Return only the relevant lines (at most 30) with the file and heading
they came from. If the design does not cover it, say so plainly.
