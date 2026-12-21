# PageloomRenderFailures

**Meaning:** many requests were refused with `RENDER_FAILED`: their data fits the template but the
document cannot be laid out (too many pages, a table row taller than a page, an image that cannot be
read). These are never charged.

**Check first**

- The request log by error code: one workspace or many?
- One workspace: usually its own template or data. Nothing is broken; offer help if it keeps on.
- Many workspaces right after a release: the engine. Take a failing request's debug bundle and
  replay it locally with `/debug <request id>`.

**Fix**

- Engine regression: roll back, then add the bundle as a test before fixing.
- Page limit: customers on generate can lower their document size or use jobs.
