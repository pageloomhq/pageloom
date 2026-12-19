# 0152. Studio foundation: UI kit, engine worker, budgets and real-user monitoring

- Status: accepted
- Date: 2026-12-19

## Context

Phase 4 builds the studio in `apps/web` on the stack in `architecture.md` (React, Vite, TanStack Router
and Query, Tailwind and shadcn, Zustand and Immer, engine in a Web Worker). Build item 4.1 asks for the
UI kit, Storybook, tokens, themes and browser budgets with real-user monitoring. The owner approved the
plan and its pinned dependencies on 2026-12-19.

## Decision

- **UI kit (`packages/ui`):** shadcn-style components kept as our own source on `radix-ui` primitives,
  `class-variance-authority`, `clsx`, `tailwind-merge` and `lucide-react`. Design tokens are CSS
  variables (`--pl-*`, `src/tokens.css`) read by Tailwind 4 through `@theme inline` (`src/styles.css`).
  Themes are `light`, `dark` and `contrast` on `data-theme`, or `system` (contrast preference first,
  then dark mode), kept in localStorage and applied before first paint by `index.html`.
- **Stories are tests:** Storybook 11 with `@storybook/addon-vitest` runs every story in Chromium
  through Vitest browser mode, including its play function; `@storybook/addon-a11y` with
  `a11y.test: 'error'` fails a story on any axe violation. `Foundations/Tokens/AllThemes` shows every
  colour role in every theme, so colour contrast is checked in all three.
- **Routes in code:** TanStack Router without its file-route generator; each screen is a lazy chunk.
- **Engine worker:** one module worker for the studio (`apps/web/src/engine/`), started while the
  browser is idle after the first screen. It lays out with `layoutDocument` and draws pages with the
  engine's canvas backend on an `OffscreenCanvas`, returning an `ImageBitmap`. A newer layout makes
  older ones stale. The preview loads Noto Sans regular and bold; more fonts come with 4.8.
- **Budgets:** `apps/web/scripts/size-budget.ts` (Brotli: entry 150 KB, CSS 15 KB, each route 60 KB,
  worker 600 KB, WebAssembly 250 KB) and `bun run bench:studio` (headless Chromium, CPU slowed 2x,
  five first visits, p95 against `apps/web/src/rum/budgets.ts`). The bench opens the preview the usual
  way (studio first, then the editor) and reports, without failing on it, the first page when an
  editor's address is opened cold. The real device lab is a production step.
- **Real-user monitoring:** `web-vitals` plus our stage marks (`studio.usable`,
  `preview.first-page`, `preview.page-render`), batched to `POST /v1/rum` (public, hidden from the
  reference, at most 30 samples, fixed metric names, route patterns only, a coarse device class).
  Stored in `rum_metric` (not tenant data; updates refused by trigger; deleted after 90 days by the
  `rum-cleanup` cron). A developer overlay (Ctrl+Shift+D or `?debug`) lists the samples.

## Consequences

- A cold editor address waits for the whole layout before its first page (about 470 ms p95 for 10
  pages at 2x slowdown, over the 500 ms budget on slower machines). Laying out the visible page first
  is part of 4.3.
- New CI job `web`: stories with axe, build, size budget, browser bench.
- Reading the RUM samples (percentiles by release and route) comes with the admin panel (4.13).
