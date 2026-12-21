# Status page

The public status page (`/status` on the marketing site, adr/0213) shows each component's state and
the incident history. It must keep working when Pageloom does not, so it is a static page plus a
`status.json` file, served from somewhere other than the api.

- **Components and checks:** `bun scripts/status-probe.ts --api <url> --studio <url> --out status.json`
  checks the api (`/ready`), the studio, and, with `PAGELOOM_STATUS_KEY` (a test key) and
  `--workspace <id> --template <id>`, a real test PDF (pick a template whose data needs no fields). `--mock` writes every component as operational, for builds
  before hosting exists. Run it every minute from outside the cluster and upload the file next to
  the site; the page reloads it every 60 seconds.
- **Incidents:** one Markdown file per incident in `incidents/`, named `YYYY-MM-DD-short-name.md`:

  ```markdown
  ---
  title: Slow PDF generation in Europe
  status: resolved            # investigating | identified | monitoring | resolved
  impact: minor               # minor | major | critical
  components: api, jobs
  started: 2027-02-03T09:12Z
  resolved: 2027-02-03T10:05Z
  ---
  **10:05 UTC** Resolved: ...
  **09:20 UTC** Identified: ...
  ```

  Rebuild the site to publish it. Say what customers see and when it is fixed, never internal
  details or customer names.
