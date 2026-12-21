// Stylesheet and the small search script for the docs site. No framework, no web fonts.

export const SITE_CSS = `:root {
  color-scheme: light dark;
  --bg: #ffffff; --fg: #1c1f24; --muted: #5b6370; --line: #e3e6ea; --soft: #f5f7f9;
  --accent: #1d4ed8; --code: #f1f3f6; --focus: #1d4ed8;
  font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #111317; --fg: #e8eaee; --muted: #a2a9b4; --line: #2a2e35; --soft: #181b20;
    --accent: #8ab4ff; --code: #1d2127; --focus: #8ab4ff; }
}
@media (forced-colors: active) { :root { --focus: Highlight; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); }
a { color: var(--accent); }
a:focus-visible, input:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
.skip { position: absolute; inset-inline-start: -999px; }
.skip:focus { inset-inline-start: 1rem; top: 1rem; background: var(--bg); padding: .5rem 1rem; z-index: 10; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.top { display: flex; gap: 1rem; align-items: center; padding: .75rem 1.5rem; border-bottom: 1px solid var(--line); position: relative; }
.brand { font-weight: 700; text-decoration: none; color: var(--fg); font-size: 1.1rem; }
.brand span { color: var(--muted); font-weight: 400; }
.search { margin-inline-start: auto; }
.search input { font: inherit; padding: .35rem .75rem; border: 1px solid var(--line); border-radius: 6px; background: var(--soft); color: var(--fg); width: 16rem; max-width: 50vw; }
#results { position: absolute; inset-inline-end: 1.5rem; top: 3.25rem; width: 24rem; max-width: 90vw; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; list-style: none; margin: 0; padding: .25rem; z-index: 5; box-shadow: 0 8px 24px rgb(0 0 0 / .15); }
#results a { display: block; padding: .4rem .6rem; border-radius: 4px; text-decoration: none; color: var(--fg); }
#results a small { display: block; color: var(--muted); }
#results [aria-selected="true"] a, #results a:hover { background: var(--soft); }
.wrap { display: grid; grid-template-columns: 15rem minmax(0, 1fr) 13rem; gap: 2.5rem; max-width: 84rem; margin: 0 auto; padding: 1.5rem; }
.side h2, .toc h2 { font-size: .75rem; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 1.25rem 0 .4rem; }
.side ul, .toc ul { list-style: none; padding: 0; margin: 0; }
.side a, .toc a { display: block; padding: .2rem 0; text-decoration: none; color: var(--fg); font-size: .95rem; }
.side a[aria-current="page"] { color: var(--accent); font-weight: 600; }
.toc { position: sticky; top: 1rem; align-self: start; font-size: .9rem; }
main { min-width: 0; }
main h1 { font-size: 2rem; line-height: 1.2; margin-top: 0; }
main h2 { margin-top: 2.25rem; padding-top: .5rem; border-top: 1px solid var(--line); }
.anchor { color: var(--muted); text-decoration: none; opacity: 0; font-weight: 400; }
h2:hover .anchor, h3:hover .anchor, .anchor:focus { opacity: 1; }
code { background: var(--code); padding: .1rem .3rem; border-radius: 4px; font: .9em/1.5 ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
pre { background: var(--code); padding: 1rem; border-radius: 6px; overflow-x: auto; }
pre code { background: none; padding: 0; }
.table { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: .95rem; }
th, td { text-align: start; padding: .45rem .6rem; border-bottom: 1px solid var(--line); vertical-align: top; }
blockquote { margin: 1rem 0; padding: .25rem 1rem; border-inline-start: 4px solid var(--accent); background: var(--soft); }
.method { display: inline-block; min-width: 3.75rem; font: 700 .75rem/1.6 ui-monospace, monospace; text-align: center; border-radius: 4px; padding: 0 .3rem; background: var(--soft); border: 1px solid var(--line); }
.method.get { color: #15803d; } .method.post { color: #1d4ed8; } .method.put, .method.patch { color: #b45309; } .method.delete { color: #b91c1c; }
@media (prefers-color-scheme: dark) { .method.get { color: #86efac; } .method.post { color: #93c5fd; } .method.put, .method.patch { color: #fcd34d; } .method.delete { color: #fca5a5; } }
.ops, .groups { list-style: none; padding: 0; }
.ops a { text-decoration: none; }
.op h2 { font-size: 1.15rem; }
.req { font-size: .75rem; color: var(--muted); }
.count { color: var(--muted); font-size: .85rem; }
.foot { border-top: 1px solid var(--line); color: var(--muted); padding: 1rem 1.5rem; font-size: .9rem; }
@media (max-width: 70rem) { .wrap { grid-template-columns: 13rem minmax(0, 1fr); } .toc { display: none; } }
@media (max-width: 46rem) { .wrap { grid-template-columns: 1fr; } .side { order: 2; } }
`;

// Search: loads search.json on first focus, matches page titles and headings, arrow keys move.
export const SITE_JS = `(() => {
  const input = document.getElementById('search');
  const list = document.getElementById('results');
  if (!input || !list) return;
  const root = document.body.dataset.root || './';
  let index = null, active = -1;
  const load = () => index || (index = fetch(root + 'search.json').then((r) => r.json()));
  const show = async () => {
    const q = input.value.trim().toLowerCase();
    list.replaceChildren();
    active = -1;
    if (!q) { list.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    const hits = [];
    for (const p of await load()) {
      if (p.t.toLowerCase().includes(q)) hits.push([p.t, '', p.u]);
      for (const [h, id] of p.h) if (h.toLowerCase().includes(q)) hits.push([h, p.t, p.u + '#' + id]);
      if (hits.length > 12) break;
    }
    for (const [title, page, url] of hits.slice(0, 12)) {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      const a = document.createElement('a');
      a.href = root + url;
      a.textContent = title;
      if (page) { const s = document.createElement('small'); s.textContent = page; a.append(s); }
      li.append(a);
      list.append(li);
    }
    if (!hits.length) { const li = document.createElement('li'); li.textContent = 'No results'; list.append(li); }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const move = (d) => {
    const items = list.querySelectorAll('[role=option]');
    if (!items.length) return;
    items[active]?.setAttribute('aria-selected', 'false');
    active = (active + d + items.length) % items.length;
    items[active].setAttribute('aria-selected', 'true');
    items[active].scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('focus', load, { once: true });
  input.addEventListener('input', show);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { const a = list.querySelectorAll('[role=option] a')[Math.max(active, 0)]; if (a) location.href = a.href; }
    else if (e.key === 'Escape') { input.value = ''; show(); }
  });
})();
`;
