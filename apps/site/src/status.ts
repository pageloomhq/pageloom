// The status page (build item 6.5, adr/0213): components from status.json (written by
// scripts/status-probe.ts, reloaded every minute) and incidents from ops/status/incidents/*.md.
import { escapeHtml, renderMarkdown } from '@pageloom/docs/markdown';
import type { SitePage } from './layout';

export interface Incident {
  id: string;
  title: string;
  status: 'investigating' | 'identified' | 'monitoring' | 'resolved';
  impact: 'minor' | 'major' | 'critical';
  components: string[];
  started: string;
  resolved?: string;
  body: string;
}

const STATUSES = ['investigating', 'identified', 'monitoring', 'resolved'] as const;
const IMPACTS = ['minor', 'major', 'critical'] as const;

/** Reads one incident file: `---` front matter of `key: value` lines, then Markdown. */
export function parseIncident(id: string, text: string): Incident {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n?/g, '\n'));
  if (!m) throw new Error(`${id}: no front matter`);
  const meta = new Map<string, string>();
  for (const line of (m[1] as string).split('\n')) {
    const at = line.indexOf(':');
    if (at < 0) continue;
    meta.set(
      line.slice(0, at).trim(),
      line
        .slice(at + 1)
        .replace(/\s+#.*$/, '')
        .trim(),
    );
  }
  const need = (key: string) => {
    const v = meta.get(key);
    if (!v) throw new Error(`${id}: missing ${key}`);
    return v;
  };
  const status = need('status') as Incident['status'];
  const impact = need('impact') as Incident['impact'];
  if (!STATUSES.includes(status)) throw new Error(`${id}: status ${status}`);
  if (!IMPACTS.includes(impact)) throw new Error(`${id}: impact ${impact}`);
  const started = need('started');
  if (Number.isNaN(Date.parse(started))) throw new Error(`${id}: started ${started}`);
  const resolved = meta.get('resolved');
  if (status === 'resolved' && !resolved)
    throw new Error(`${id}: resolved incidents need resolved`);
  return {
    id,
    title: need('title'),
    status,
    impact,
    components: need('components')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean),
    started,
    ...(resolved && { resolved }),
    body: (m[2] as string).trim(),
  };
}

const COMPONENTS = [
  ['api', 'API'],
  ['generate', 'PDF generation'],
  ['studio', 'Studio'],
] as const;

const when = (iso: string) => `${new Date(iso).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export function statusPage(incidents: Incident[]): SitePage {
  const sorted = [...incidents].sort((a, b) => Date.parse(b.started) - Date.parse(a.started));
  const open = sorted.filter((i) => i.status !== 'resolved');
  const past = sorted.filter((i) => i.status === 'resolved');
  const card = (i: Incident) =>
    `<li class="incident ${i.impact}" id="${escapeHtml(i.id)}"><h3>${escapeHtml(i.title)}</h3><p class="meta">${escapeHtml(i.status)} · ${escapeHtml(i.impact)} impact · ${escapeHtml(i.components.join(', '))} · ${when(i.started)}${i.resolved ? ` to ${when(i.resolved)}` : ''}</p>${renderMarkdown(i.body).html}</li>`;
  return {
    path: 'status',
    title: 'Status · Pageloom',
    description:
      'Whether the Pageloom API, PDF generation and the studio are working, and past incidents.',
    script: 'status.js',
    body: `<section class="page-head"><div class="inner"><h1>Status</h1>
<p class="lead" id="summary" aria-live="polite" data-open="${open.length > 0}">${open.length ? 'Some parts of Pageloom have problems.' : 'Checking every part of Pageloom…'}</p></div></section>
<section><div class="inner">
<ul class="components">${COMPONENTS.map(([id, name]) => `<li data-component="${id}"><span>${name}</span> <span class="state unknown">Not checked yet</span></li>`).join('')}</ul>
<p class="meta" id="checked"></p>
${open.length ? `<h2>Now</h2><ul class="incidents">${open.map(card).join('')}</ul>` : ''}
<h2>Past incidents</h2>${past.length ? `<ul class="incidents">${past.map(card).join('')}</ul>` : '<p>No incidents yet.</p>'}
</div></section>`,
  };
}

// Loads status.json now and every minute; no figures without scripts, the incidents still show.
export const STATUS_JS = `(() => {
  const LABEL = { operational: 'Operational', degraded: 'Slow', down: 'Down', unknown: 'Not checked' };
  const summary = document.getElementById('summary');
  const checked = document.getElementById('checked');
  const open = summary.dataset.open === 'true';
  const load = async () => {
    try {
      const r = await fetch('status.json?' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error();
      const s = await r.json();
      let worst = 'operational';
      for (const c of s.components) {
        const el = document.querySelector('[data-component="' + c.id + '"] .state');
        if (!el) continue;
        el.className = 'state ' + c.state;
        el.textContent = LABEL[c.state] || c.state;
        if (c.state === 'down' || (c.state === 'degraded' && worst !== 'down')) worst = c.state;
      }
      if (!open) summary.textContent = worst === 'operational' ? 'Everything is working.' : worst === 'down' ? 'Some parts of Pageloom are down.' : 'Some parts of Pageloom are slow.';
      checked.textContent = 'Last checked ' + new Date(s.checkedAt).toLocaleString();
    } catch {
      if (!open) summary.textContent = 'The status could not be loaded. Try again in a minute.';
    }
  };
  load();
  setInterval(load, 60000);
})();
`;
