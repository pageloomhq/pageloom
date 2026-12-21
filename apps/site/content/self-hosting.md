# Run Pageloom in your own cloud

The same studio, API and engine that we run, on your servers. For banks, governments, schools and
anyone whose documents must not leave their network.

## What you get

- The studio, the API, bulk jobs, schedules, forms and the audit log, as three containers: the
  studio, the API and the worker. PostgreSQL and Redis come with Docker Compose; on Kubernetes you
  bring your own.
- No browser anywhere, and no calls home: the licence is checked offline when Pageloom starts.
- Files on a volume or in any S3-compatible bucket.
- The same bytes as the cloud for the same template version and data.

## Editions

| Edition | For | Licence |
|---|---|---|
| Free | Trying it, test keys only | No licence needed |
| Self-hosted Business | One company, by capacity | Yearly licence |
| Self-hosted Enterprise | Offline and regulated installs, long-term support releases | Contract with an SLA |

A licence sets the plan for every workspace. When it ends you have 30 days to renew before templates
turn read-only; making documents never stops.

## Just HTML to PDF?

`@pageloom/print` prints HTML in your own process, or as a small HTTP server in Docker, under the
AGPL-3.0 or a commercial licence. See the [print package guide](/docs/guides/print-package).

## Install

Follow the [self-hosting guide](/docs/guides/self-hosting): requirements, Docker Compose step by step,
Helm, upgrades, backups and troubleshooting.
