# 0185. Publishing approvals per template

- Status: accepted
- Date: 2026-12-20

## Context

5.10 asks for approvals for regulated templates (banks, insurers, government): named people must
approve what is published. Publishing already makes an immutable version after lint, design and
schema checks; approvals must not weaken those checks or slow templates that do not need them.

## Decision

- `approval_rule` per template (migration 0023): `required` 0 to 5 (0 = off) and `approvers`
  (user IDs; empty = anyone who may write content). Owners and admins set it (`PUT
  .../templates/:t/approvals`); approvers must be members. Audited as `template.approvals_changed`.
- `publish_request` asks to publish one draft revision (content writers; one open or approved
  request per revision). `publish_review` holds one answer per person (unique index). The person
  who asked cannot answer; a rejection closes the request; enough approvals make it `approved`.
  Saving the draft makes open requests stale: they cannot be reviewed or published.
- Publish (`POST .../publish`) checks the rule inside its transaction: with a rule it needs an
  approved request for the current draft revision, else 409 `APPROVAL_REQUIRED`; the request is
  marked `published` with the version number, and the `template.published` audit event names it.
- Requests and reviews are people's work: API keys cannot ask, review or change the rule
  (`key: false`); keys may read the rule.
- Studio: an Approvals section on the template page (rule form for owners and admins, ask for
  review with a note, approve or reject with a comment, withdraw).

## Consequences

- Approvals bind the draft revision, so any edit after review needs a new review; this is the
  point for regulated templates.
- Not yet: workspace-wide default rules, approval by role, deploy (not only publish) approvals,
  notification mail (mail is mocked). Owners and admins can still turn the rule off; that change is
  in the audit log.
