// Stylesheet and the currency switch for the marketing site. No framework, no web fonts.

export const SITE_CSS = `:root {
  color-scheme: light dark;
  --bg: #ffffff; --fg: #15181d; --muted: #59616d; --line: #e2e5ea; --soft: #f4f6f9;
  --accent: #1d4ed8; --accent-fg: #ffffff; --code: #0f172a; --code-fg: #e2e8f0;
  font: 17px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #0e1014; --fg: #e9ebef; --muted: #a3aab5; --line: #272b33; --soft: #161a20;
    --accent: #8ab4ff; --accent-fg: #0b1020; --code: #161a20; --code-fg: #e2e8f0; }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); }
a { color: var(--accent); }
a:focus-visible, select:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.skip { position: absolute; inset-inline-start: -999px; }
.skip:focus { inset-inline-start: 1rem; top: 1rem; background: var(--bg); padding: .5rem 1rem; z-index: 10; }
.inner, .bar, .cols { max-width: 72rem; margin: 0 auto; padding: 0 1.5rem; }
.top { border-bottom: 1px solid var(--line); }
.bar { display: flex; align-items: center; gap: 2rem; height: 4rem; }
.brand { font-weight: 800; font-size: 1.2rem; color: var(--fg); text-decoration: none; }
.top nav ul { display: flex; gap: 1.5rem; list-style: none; margin: 0; padding: 0; }
.top nav a { color: var(--fg); text-decoration: none; }
.top nav a[aria-current="page"] { color: var(--accent); font-weight: 600; }
.top .button { margin-inline-start: auto; }
.button { display: inline-block; background: var(--accent); color: var(--accent-fg); padding: .7rem 1.2rem; border-radius: 8px; text-decoration: none; font-weight: 600; border: 2px solid var(--accent); }
.button.ghost { background: transparent; color: var(--accent); }
.button.small { padding: .35rem .8rem; font-size: .9rem; }
section { padding: 3rem 0; }
.hero { padding: 5rem 0 3rem; }
.hero h1 { font-size: clamp(2.2rem, 5vw, 3.6rem); line-height: 1.1; max-width: 18ch; margin: 0 0 1rem; letter-spacing: -.02em; }
.lead { font-size: 1.2rem; color: var(--muted); max-width: 44rem; }
.actions { display: flex; gap: 1rem; flex-wrap: wrap; margin: 1.5rem 0; }
pre.code { background: var(--code); color: var(--code-fg); padding: 1.25rem; border-radius: 10px; overflow-x: auto; max-width: 44rem; font: .9rem/1.6 ui-monospace, Menlo, Consolas, monospace; }
.grid { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr)); gap: 1.5rem; }
.grid li { padding: 1.25rem; border: 1px solid var(--line); border-radius: 10px; background: var(--soft); }
.grid h3 { margin: 0 0 .4rem; font-size: 1.05rem; }
.grid p { margin: 0; color: var(--muted); }
.steps ol { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 2rem; padding-inline-start: 1.2rem; }
.cta { background: var(--soft); border-top: 1px solid var(--line); }
.page-head { padding: 3.5rem 0 1rem; }
.page-head h1 { font-size: 2.6rem; margin: 0 0 .5rem; }
.crumb, .meta { color: var(--muted); font-size: .95rem; }
.currency { display: inline-flex; gap: .5rem; align-items: center; }
.currency select { font: inherit; padding: .3rem .5rem; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); }
.plans { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); gap: 1.25rem; }
.plan { border: 1px solid var(--line); border-radius: 12px; padding: 1.5rem; }
.plan.featured { border: 2px solid var(--accent); }
.plan h2 { margin: 0; }
.plan > p:first-of-type { color: var(--muted); min-height: 3.2em; }
.amount { font-size: 2rem; font-weight: 800; margin: .5rem 0 0; }
.amount > span:not(.price) { font-size: 1rem; font-weight: 400; color: var(--muted); }
.yearly { color: var(--muted); font-size: .9rem; margin-top: 0; }
.plan ul { padding-inline-start: 1.1rem; }
.note { color: var(--muted); }
.table { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; max-width: 32rem; }
.prose table { max-width: none; }
th, td { text-align: start; padding: .5rem .75rem; border-bottom: 1px solid var(--line); }
.faq dt { font-weight: 700; margin-top: 1rem; }
.faq dd { margin: .25rem 0 0; color: var(--muted); }
.cards { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 1.25rem; }
.cards > li { border: 1px solid var(--line); border-radius: 10px; padding: 1.25rem; }
.cards > li > a { color: inherit; text-decoration: none; display: block; }
.cards > li:has(> a:hover) { border-color: var(--accent); }
.cards h2, .cards h3 { margin: 0 0 .4rem; }
.samples { padding-inline-start: 1.1rem; }
.prose .inner { max-width: 46rem; }
.prose h1 { font-size: 2.4rem; line-height: 1.15; }
.prose pre { background: var(--code); color: var(--code-fg); padding: 1rem; border-radius: 8px; overflow-x: auto; }
.prose code { font: .9em ui-monospace, Menlo, Consolas, monospace; }
.anchor { display: none; }
.prose blockquote { margin: 1rem 0; padding: .75rem 1rem; border-inline-start: 4px solid #b45309; background: var(--soft); border-radius: 0 8px 8px 0; }
.prose blockquote p { margin: 0; }
.foot { border-top: 1px solid var(--line); padding: 2.5rem 0 1.5rem; margin-top: 3rem; }
.foot .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 2rem; }
.foot h2 { font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.foot ul { list-style: none; padding: 0; }
.foot li a { color: var(--fg); text-decoration: none; line-height: 2; }
.fine { color: var(--muted); font-size: .85rem; max-width: 72rem; margin: 2rem auto 0; padding: 0 1.5rem; }
.components { list-style: none; padding: 0; border: 1px solid var(--line); border-radius: 10px; max-width: 40rem; }
.components li { display: flex; justify-content: space-between; padding: .8rem 1rem; border-bottom: 1px solid var(--line); }
.components li:last-child { border-bottom: 0; }
.state { font-weight: 600; }
.state.operational { color: #15803d; } .state.degraded { color: #b45309; } .state.down { color: #b91c1c; } .state.unknown { color: var(--muted); }
@media (prefers-color-scheme: dark) { .state.operational { color: #86efac; } .state.degraded { color: #fcd34d; } .state.down { color: #fca5a5; } }
.incidents { list-style: none; padding: 0; max-width: 46rem; }
.incident { border-inline-start: 4px solid var(--line); padding: .25rem 1rem; margin-bottom: 1.5rem; }
.incident.major { border-color: #b45309; } .incident.critical { border-color: #b91c1c; }
.incident h3 { margin: 0; }
@media (max-width: 48rem) { .top nav { display: none; } }
`;

// Currency switch on the pricing page: remembers the choice; USD shows without scripts.
export const SITE_JS = `(() => {
  const select = document.getElementById('currency');
  if (!select) return;
  const apply = (c) => {
    for (const el of document.querySelectorAll('.price')) el.textContent = el.dataset[c] || el.textContent;
  };
  let saved = null;
  try { saved = localStorage.getItem('pageloom.currency'); } catch {}
  if (saved && select.querySelector('option[value="' + saved + '"]')) { select.value = saved; apply(saved); }
  select.addEventListener('change', () => {
    apply(select.value);
    try { localStorage.setItem('pageloom.currency', select.value); } catch {}
  });
})();
`;
