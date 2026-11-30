# Rollback and releases

- **Engine version pinning:** every published template version records its engine version; workers keep the last few minor engine builds loaded side by side; a template, workspace or everyone can be pinned to a previous engine in minutes from the admin panel (audited).
- **Compatibility profiles:** layout-changing fixes are gated; templates use their recorded profile until republished or opted in.
- **Template rollback:** restoring a previous version republishes it as a new version (history is never rewritten).
- **Feature flags:** risky engine paths behind flags, switchable per workspace or globally.
- **Canary releases:** new engine versions serve a small share of traffic first; compare error rate, render time and warnings by version before full rollout.
- **Corpus diff before release:** render the template corpus (with consenting customers' sample data) with old and new engines; any unexpected difference blocks release.
- **Kill switches:** pause bulk jobs, HTML rendering, AI or remote fetching independently during incidents.
