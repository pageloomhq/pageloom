# AI template assistant

Narrow by design: only Pageloom templates; does its work by calling our code.

- **Users can:** describe a document and pick from three designs; upload a photo or PDF to rebuild it; edit by chat; paste JSON to auto-bind fields; generate sample data; tailor resumes; get personal starters from the workspace profile.
- **How:** the API's `ai` module runs a short agent loop with the Claude API; the model acts only through tools; edits arrive as one undoable step with a summary.

| Tool | Purpose |
|---|---|
| `get_template_outline` | Compact sections and blocks list, never full JSON |
| `get_block` | One block's details |
| `search_starters` | Closest starter to modify |
| `apply_commands` | Editor commands |
| `build_layout` | Stacks-and-rows description to blocks |
| `validate_template` | Validator and engine checks |
| `ask_user` | Tappable choices |

- **Scope:** tight system prompt, no tools outside Pageloom, short max replies, workspace-only context, template text, uploads and HTML treated as data.
- **Cost:** short outputs; small fast model for most turns, stronger only for whole templates (routing in code); prompt caching; compact context and summarized history; engine checks instead of images; limits on tokens and steps; batch for background work; credits per action, workspace limits, cost dashboard.
- **Privacy:** only outline, messages and user samples sent; generate payloads never; enterprise can disable or use Claude through its own cloud and region.
