# 0170. Zapier, Make and n8n apps

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.3 names Zapier, Make and n8n. All three call a REST API with a key and receive events
by webhook, which the API already has (keys adr/0141, webhooks adr/0140). Publishing an app to
any of them needs the product's public address and accounts there; hosting is mocked until the
product is complete, and publishing waits for Akhil. No new dependency.

## Decision

- **`GET /v1/key`** answers the key a request carries: key id and name, workspace id and name,
  scopes, test or live. It is each app's connection test and how an app finds the workspace for
  `/v1/workspaces/:w/...` paths. A browser session gets `404 NOT_A_KEY`.
- **One package, `integrations/`** (`@pageloom/integrations`, private), with:
  - `zapier/index.js`: a Zapier Platform app definition (custom auth with API address and key;
    triggers "Bulk Job Finished" as a REST hook on our webhooks, with polling of `GET .../jobs` for
    samples; creates "Generate PDF" (file stashed with `z.stashFile`) and "Start Bulk Job" with
    `deliverTo`). Plain CommonJS: `zapier-platform-core` is only needed to push it.
  - `make/`: a Make custom app as JSON (connection, base with the key kept out of logs, "Generate
    a PDF" returning a file, "Start a bulk job", an instant trigger "Watch finished bulk jobs"
    attaching and detaching a webhook, a template list for menus).
  - `n8n/`: a credential, a declarative "Pageloom" node (Generate PDF as binary data, Start Bulk
    Job, templates in a menu) and a "Pageloom Trigger" that makes a webhook for the chosen events
    when the workflow is turned on and deletes it when turned off. A local type file stands in for
    `n8n-workflow`.
- **Tests keep them honest**: every request any of the three makes must match a path and method in
  `docs/api/openapi.json`, and every event they subscribe to must be a webhook event type; the
  Zapier steps and the n8n trigger run against fakes of their hosts.
- Signature checks of our webhooks are left to the platforms' own security (unguessable hook
  URLs); each app shows the event id so steps can skip repeats.

## Consequences

- Before publishing: the public API address as the apps' default, accounts on Zapier, Make and n8n,
  and the dependencies `zapier-platform-core` and `n8n-workflow` (peer) for their build tools: ask
  Akhil then. `platformVersion` in the Zapier app is set when pushing.
- An API change that moves or removes a route these apps call fails their tests.
