import { call, esc, state, toast, describe, arrow, codeClass } from '../api.js';

const COLORS = { pending: '#f2c14e', open: '#59c3ff', closed: '#a7aec4' };
const LABELS = {
  'pending>open': 'Start review', 'open>pending': 'Return to queue', 'open>closed': 'Close',
  'pending>closed': 'Withdraw', 'closed>open': 'Reopen',
};

let filters = { status: '', role: '', reviewer_role: '', q: '' };
let selectedId = null;
let lastResponse = null;

function machine(counts, active) {
  const S = { pending: [110, 130], open: [380, 130], closed: [650, 130] };
  const pill = (name) => {
    const [x, y] = S[name];
    const on = active === name;
    return `<g class="node clickable" tabindex="0" role="button" aria-pressed="${on}" aria-label="${name}: ${counts[name]} applications. ${on ? 'Showing only these' : 'Show only these'}" data-status="${name}" transform="translate(${x},${y})">
      <rect class="box" width="160" height="76" rx="38" fill="${on ? '#232a55' : '#171b33'}" stroke="${COLORS[name]}" stroke-width="${on ? 3 : 2}"/>
      <text x="80" y="33" text-anchor="middle" font-size="16" font-weight="700" style="fill:${COLORS[name]}">${name}</text>
      <text x="80" y="56" text-anchor="middle" font-size="13" style="fill:#d6dbef">${counts[name]} ${counts[name] === 1 ? 'application' : 'applications'}</text>
    </g>`;
  };
  const edge = (d, label, lx, ly) => `<path d="${d}" fill="none" stroke="#c9cff0" stroke-width="2" marker-end="url(#m-w)"/><text x="${lx}" y="${ly}" text-anchor="middle" font-size="12.5" style="fill:#c9cff0">${label}</text>`;
  return `<svg class="diagram" viewBox="0 0 920 300" role="img" aria-labelledby="sm-t sm-d">
    <title id="sm-t">Status workflow</title>
    <desc id="sm-d">Allowed moves: pending to open, open to pending, open to closed, pending to closed, closed to open. Every other move is refused with 409.</desc>
    <defs>${arrow('m-w', '#c9cff0')}</defs>
    ${edge('M 240 130 C 270 86, 350 86, 378 128', 'start review', 310, 86)}
    ${edge('M 380 186 C 350 232, 270 232, 242 188', 'return to queue', 310, 248)}
    ${edge('M 510 130 C 540 86, 620 86, 648 128', 'close', 580, 86)}
    ${edge('M 650 186 C 620 232, 540 232, 512 188', 'reopen', 580, 248)}
    ${edge('M 190 130 C 230 10, 690 10, 728 128', 'withdraw', 460, 30)}
    ${pill('pending')}${pill('open')}${pill('closed')}
    <text x="860" y="290" text-anchor="end" font-size="12" style="fill:#ff9b9b">any other move → 409 INVALID_TRANSITION</text>
  </svg>`;
}

function query() {
  const p = new URLSearchParams();
  for (const k of ['status', 'role', 'reviewer_role']) if (filters[k]) p.set(k, filters[k]);
  const s = p.toString();
  return `/api/applications${s ? `?${s}` : ''}`;
}

function rows(items) {
  if (!items.length) return `<tr><td colspan="6" style="color:#c9cdd8">No applications match these filters.</td></tr>`;
  return items.map((a) => `<tr tabindex="0" data-id="${esc(a.application_id)}" aria-selected="${a.application_id === selectedId}">
    <td>${esc(a.application_id)}</td>
    <td class="role">${esc(a.role)}</td>
    <td><span class="chip ${esc(a.status)}">${esc(a.status)}</span></td>
    <td>${esc(a.submitted_date)}${a.submitted_date_is_iso ? '' : ' <span class="flag" title="Kept as supplied: not an ISO date">⚑ placeholder</span>'}</td>
    <td class="rev">${esc(a.reviewer_role)}</td>
    <td class="rev">${a.allowed_next.map(esc).join(', ') || '—'}</td>
  </tr>`).join('');
}

function sidePanel(app, meta) {
  if (!app) {
    return `<h2>Pick an application</h2><p class="sub">Select a row on the board to see it and change its status.</p>
    <div class="empty" style="margin-top:16px">No application selected</div>`;
  }
  const others = meta.statuses.filter((s) => s !== app.status);
  const moves = others.map((to) => {
    const key = `${app.status}>${to}`;
    const ok = app.allowed_next.includes(to);
    return ok
      ? `<button class="btn" data-to="${to}" type="button">${esc(LABELS[key] || 'Move')} → ${esc(to)}</button>`
      : `<button class="btn danger" data-to="${to}" type="button">Try ${esc(app.status)} → ${esc(to)} (blocked, expect 409)</button>`;
  }).join('');
  const resp = lastResponse && lastResponse.id === app.application_id ? `
    <h3 style="font-size:14px;margin:18px 0 8px">Last response <span class="code ${codeClass(lastResponse.res.status)}">${lastResponse.res.status}</span></h3>
    <pre class="json">${esc(JSON.stringify(lastResponse.res.body, null, 2))}</pre>` : '';
  return `<div class="panel-head"><h2 class="mono" style="font-size:18px">${esc(app.application_id)}</h2><span class="right chip ${esc(app.status)}">${esc(app.status)}</span></div>
    <dl class="kv">
      <dt>Role</dt><dd>${esc(app.role)}</dd>
      <dt>Reviewer role</dt><dd>${esc(app.reviewer_role)}</dd>
      <dt>Submitted</dt><dd>${esc(app.submitted_date)}${app.submitted_date_is_iso ? '' : ' <span class="hint">(placeholder kept as supplied)</span>'}</dd>
      <dt>Source</dt><dd>${esc(app.source)}</dd>
    </dl>
    <h3 style="font-size:14px;margin:18px 0 8px">Move to</h3>
    <div class="moves">${moves}</div>
    <p class="hint" style="margin:10px 0 0">Sends <code>PATCH /api/applications/${esc(app.application_id)}/status</code></p>
    ${resp}`;
}

export default {
  title: 'Applications',
  async render(root) {
    const meta = state.meta;
    root.innerHTML = `
      <div class="page-head">
        <div><div class="kicker">GET /api/applications · PATCH /:id/status</div><h1>Applications</h1>
        <p>The status workflow on top, every application on the departures board below. Select a state to filter, select a row to move it.</p></div>
      </div>
      <section class="panel scroll-x" style="padding:10px 12px" aria-label="Status workflow"><div style="min-width:640px" id="machine"></div></section>
      <div class="row" style="margin-top:18px">
        <section class="board grow" aria-label="Departures board">
          <div class="board-head">
            <span class="board-title">DEPARTURES</span>
            <span class="hint mono" id="count"></span>
          </div>
          <form class="board-head" id="filters" role="search" style="gap:10px">
            <label class="sr-only" for="f-q">Search by id</label>
            <input id="f-q" type="search" placeholder="Search APPLICATION-00…" style="flex:1 1 200px" value="${esc(filters.q)}">
            <label class="sr-only" for="f-status">Status</label>
            <select id="f-status"><option value="">All statuses</option>${meta.statuses.map((s) => `<option ${filters.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
            <label class="sr-only" for="f-role">Role</label>
            <select id="f-role"><option value="">All roles</option>${meta.roles.map((s) => `<option ${filters.role === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
            <label class="sr-only" for="f-rev">Reviewer role</label>
            <select id="f-rev"><option value="">All reviewers</option>${meta.reviewer_roles.map((s) => `<option ${filters.reviewer_role === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
          </form>
          <div class="board-scroll">
            <table class="dep"><thead><tr><th scope="col">APPLICATION</th><th scope="col">ROLE</th><th scope="col">STATUS</th><th scope="col">SUBMITTED</th><th scope="col">REVIEWER</th><th scope="col">NEXT</th></tr></thead>
            <tbody id="rows"></tbody></table>
          </div>
        </section>
        <aside class="panel side" id="side" aria-live="polite"></aside>
      </div>`;

    let all = [];
    let shown = [];
    const draw = async () => {
      const [counts, list] = await Promise.all([call('GET', '/api/applications'), call('GET', query())]);
      all = counts.body.items || [];
      const c = { pending: 0, open: 0, closed: 0 };
      all.forEach((a) => { c[a.status] = (c[a.status] || 0) + 1; });
      root.querySelector('#machine').innerHTML = machine(c, filters.status);
      shown = (list.body.items || []).filter((a) => !filters.q || a.application_id.toLowerCase().includes(filters.q.toLowerCase()));
      root.querySelector('#rows').innerHTML = rows(shown);
      root.querySelector('#count').textContent = `${shown.length} of ${all.length} · ${query()}`;
      root.querySelector('#side').innerHTML = sidePanel(all.find((a) => a.application_id === selectedId), meta);
    };

    root.querySelector('#machine').addEventListener('click', (e) => {
      const g = e.target.closest('[data-status]');
      if (!g) return;
      filters.status = filters.status === g.dataset.status ? '' : g.dataset.status;
      root.querySelector('#f-status').value = filters.status;
      draw();
    });
    root.querySelector('#machine').addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-status]')) { e.preventDefault(); e.target.closest('[data-status]').dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    });
    const f = root.querySelector('#filters');
    f.addEventListener('submit', (e) => e.preventDefault());
    f.addEventListener('input', () => {
      filters = { q: root.querySelector('#f-q').value, status: root.querySelector('#f-status').value, role: root.querySelector('#f-role').value, reviewer_role: root.querySelector('#f-rev').value };
      draw();
    });
    const rowsEl = root.querySelector('#rows');
    const select = (tr) => { if (!tr) return; selectedId = tr.dataset.id; lastResponse = null; draw(); };
    rowsEl.addEventListener('click', (e) => select(e.target.closest('tr[data-id]')));
    rowsEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(e.target.closest('tr[data-id]')); } });
    root.querySelector('#side').addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-to]');
      if (!b || !selectedId) return;
      b.disabled = true;
      const res = await call('PATCH', `/api/applications/${encodeURIComponent(selectedId)}/status`, { status: b.dataset.to });
      lastResponse = { id: selectedId, res };
      toast(res.ok ? `${selectedId}: ${res.body.previous_status} → ${res.body.application.status}` : `${res.status} · ${res.body.message || describe(res)}`, !res.ok);
      window.dispatchEvent(new Event('app:changed'));
      await draw();
    });
    await draw();
  },
};
