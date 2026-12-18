import { call, esc, state, arrow } from '../api.js';

const ENDPOINTS = {
  POST: {
    method: 'POST', path: '/api/applications', title: 'Create an application',
    body: '{ "role", "reviewer_role", "submitted_date" }',
    rules: ['role: owner, agent or requester', 'reviewer_role: recruiter or viewer', 'submitted_date: ISO 8601, e.g. 2026-12-18', 'status and application_id are set by the API (pending, next id)', 'Unknown fields are refused'],
    codes: [['201', 'Created, with a Location header'], ['400', 'VALIDATION_FAILED or INVALID_JSON']],
    link: ['#/create', 'Open the ticket counter'],
  },
  GET: {
    method: 'GET', path: '/api/applications', title: 'List applications',
    body: '?status= &role= &reviewer_role=  (all optional)',
    rules: ['Filters are case-insensitive', 'Each item also shows allowed_next and whether its date is ISO'],
    codes: [['200', '{ total, filters, items }'], ['400', 'INVALID_FILTER']],
    link: ['#/applications', 'Open the applications board'],
  },
  PATCH: {
    method: 'PATCH', path: '/api/applications/:id/status', title: 'Change the status',
    body: '{ "status": "pending | open | closed" }',
    rules: ['pending → open (start review)', 'open → pending (return to queue)', 'open → closed (close)', 'pending → closed (withdraw)', 'closed → open (reopen)'],
    codes: [['200', '{ previous_status, application }'], ['400', 'VALIDATION_FAILED'], ['404', 'NOT_FOUND'], ['409', 'INVALID_TRANSITION, record unchanged']],
    link: ['#/applications', 'Move an application'],
  },
};

let selected = 'PATCH';

function node({ x, y, w, h, title, sub, live, stroke = '#3b3270', fill = '#1d1838', accent, key, dashed, label }) {
  const focus = key ? ` tabindex="0" role="button" aria-label="${esc(label || title)}: show details" data-key="${key}"` : '';
  return `<g class="node${key ? ' clickable' : ''}"${focus} transform="translate(${x},${y})">
    <rect class="box" width="${w}" height="${h}" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="${key === selected ? 3 : 1.5}"${dashed ? ' stroke-dasharray="6 6"' : ''}/>
    ${accent ? `<rect width="${w}" height="4" rx="2" fill="${accent}"/>` : ''}
    <text x="16" y="${live ? 26 : 30}" font-size="15" font-weight="700">${title}</text>
    <text x="16" y="${live ? 45 : 50}" font-size="12" class="mono" fill="#b9b2d6" style="fill:#b9b2d6">${sub}</text>
    ${live ? `<text x="16" y="${h - 12}" font-size="12" style="fill:#d6d0f0">${live}</text>` : ''}
  </g>`;
}

function curve(x1, y1, x2, y2, color, flow = false) {
  const mx = (x1 + x2) / 2;
  return `<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2 - 2} ${y2}" fill="none" stroke="${color}" stroke-width="2"${flow ? ' class="flow"' : ''} marker-end="url(#m-v)"/>`;
}
function line(points, color, flow = false) {
  return `<polyline points="${points.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="2"${flow ? ' class="flow"' : ''} marker-end="url(#m-v)"/>`;
}

function stats(log) {
  const by = { POST: [], GET: [], PATCH: [] };
  for (const r of log) {
    if (!r.path.startsWith('/api/applications')) continue;
    if (r.method === 'GET' && /\/api\/applications\/[^/?]+/.test(r.path)) continue;
    if (by[r.method]) by[r.method].push(r);
  }
  const fmt = (list) => (list.length ? `${list.length} recent · last ${list[0].status}` : 'no calls yet');
  return { POST: fmt(by.POST), GET: fmt(by.GET), PATCH: fmt(by.PATCH) };
}

function diagram(meta, total, live) {
  const input = meta.input;
  const V = '#8f7cff';
  return `<svg class="diagram" viewBox="0 0 1220 620" role="img" aria-labelledby="map-title map-desc">
  <title id="map-title">Node map of the Application API</title>
  <desc id="map-desc">Requests go from the browser through the router and validator to one of three endpoints. Status changes also pass the workflow rules. The loader reads practice-data.csv, cross-checks mock-input.json, uses data-dictionary.csv and builds the working copy.</desc>
  <defs>${arrow('m-v', V)}</defs>
  <text x="24" y="40" font-size="12" class="mono" font-weight="700" style="fill:#b4a8ff;letter-spacing:.1em">REQUEST PATH</text>
  <text x="24" y="330" font-size="12" class="mono" font-weight="700" style="fill:#b4a8ff;letter-spacing:.1em">DATA PATH</text>
  ${line([[204, 176], [252, 176]], V, true)}
  ${line([[444, 176], [492, 176]], V, true)}
  ${curve(684, 176, 734, 92, V, true)}
  ${line([[684, 176], [732, 176]], V, true)}
  ${curve(684, 176, 734, 260, V, true)}
  ${line([[964, 260], [1002, 260]], V)}
  ${line([[849, 296], [849, 428]], V)}
  <text x="860" y="372" font-size="12" style="fill:#b9b2d6">reads / writes</text>
  ${line([[1099, 296], [1099, 392], [930, 392], [930, 428]], V)}
  ${curve(224, 382, 494, 472, '#6f64c9')}
  ${curve(224, 468, 494, 472, '#6f64c9')}
  ${curve(224, 554, 494, 472, '#6f64c9')}
  ${line([[684, 472], [732, 472]], V)}
  ${node({ x: 24, y: 140, w: 180, h: 72, title: 'Browser', sub: 'this app or curl' })}
  ${node({ x: 254, y: 140, w: 190, h: 72, title: 'Router', sub: '/api/applications', stroke: V })}
  ${node({ x: 494, y: 140, w: 190, h: 72, title: 'Validator', sub: 'fields · types · JSON' })}
  ${node({ x: 734, y: 56, w: 230, h: 72, title: '<tspan fill="#aab5ff">POST</tspan> /applications', sub: 'create · 201 / 400', live: live.POST, accent: '#7b8cff', key: 'POST', label: 'POST /applications' })}
  ${node({ x: 734, y: 140, w: 230, h: 72, title: '<tspan fill="#45c985">GET</tspan> /applications', sub: 'list · 200 / 400', live: live.GET, accent: '#45c985', key: 'GET', label: 'GET /applications' })}
  ${node({ x: 734, y: 224, w: 230, h: 72, title: '<tspan fill="#ff9f4a">PATCH</tspan> /:id/status', sub: '200 / 400 / 404 / 409', live: live.PATCH, accent: '#ff9f4a', key: 'PATCH', label: 'PATCH /applications/:id/status' })}
  ${node({ x: 1004, y: 224, w: 190, h: 72, title: 'Workflow rules', sub: `${meta.transitions.length} allowed moves` })}
  ${node({ x: 24, y: 350, w: 200, h: 64, title: 'practice-data.csv', sub: `${input.rows} rows · ${input.columns.length} fields` })}
  ${node({ x: 24, y: 436, w: 200, h: 64, title: 'mock-input.json', sub: input.cross_check.matches_csv ? 'cross-check ✓ same rows' : 'cross-check ✕ differs' })}
  ${node({ x: 24, y: 522, w: 200, h: 64, title: 'data-dictionary.csv', sub: `${input.dictionary.length} field meanings` })}
  ${node({ x: 494, y: 436, w: 190, h: 72, title: 'Loader', sub: `${input.non_iso_submitted_dates} dates flagged` })}
  ${node({ x: 734, y: 430, w: 230, h: 84, title: 'Working copy', sub: meta.mode === 'demo' ? 'kept in this browser' : 'applications.working.json', live: `${total} applications now`, stroke: '#ffc24b', fill: '#2a2414' })}
  ${node({ x: 1004, y: 430, w: 190, h: 84, title: 'Evidence', sub: 'output/evidence/', live: 'written by the control room', dashed: true })}
</svg>`;
}

function details(key) {
  const e = ENDPOINTS[key];
  return `<div class="panel-head"><span class="method ${e.method}">${e.method}</span><h2 class="mono" style="font-size:16px">${esc(e.path)}</h2></div>
  <p class="sub" style="margin:0 0 12px">${esc(e.title)} · body or query: <code>${esc(e.body)}</code></p>
  <h3 style="font-size:14px;margin:12px 0 6px">Rules</h3>
  <ul class="issues">${e.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
  <h3 style="font-size:14px;margin:14px 0 6px">Responses</h3>
  <dl class="kv">${e.codes.map(([c, t]) => `<dt><span class="code ${c.startsWith('2') ? 'c2' : 'c4'}">${c}</span></dt><dd>${esc(t)}</dd>`).join('')}</dl>
  <p style="margin:16px 0 0"><a class="btn ghost small" href="${e.link[0]}">${esc(e.link[1])} →</a></p>`;
}

function inputPanel(meta) {
  const i = meta.input;
  const issues = i.issues.length ? i.issues : [{ level: 'info', message: 'No problems found in the input.' }];
  return `<div class="panel-head"><h2>Input → output</h2><span class="right hint">original files are never changed</span></div>
  <div class="stats">
    <div class="stat"><b>${i.rows}</b><span>rows read from practice-data.csv</span></div>
    <div class="stat"><b>${i.counts.status.pending} / ${i.counts.status.open} / ${i.counts.status.closed}</b><span>pending / open / closed</span></div>
    <div class="stat"><b>${i.cross_check.matches_csv ? '✓' : '✕'}</b><span>mock-input.json matches</span></div>
  </div>
  <h3 style="font-size:14px;margin:16px 0 6px">Notes from the loader</h3>
  <ul class="issues">${issues.map((x) => `<li class="${x.level}">${esc(x.message)}</li>`).join('')}</ul>
  <p class="small muted" style="margin:12px 0 0">${meta.mode === 'demo' ? 'Live demo: changes are kept in this browser only, so every visitor gets their own copy.' : `Changes go to <code>${esc(meta.working_copy)}</code>.`} Use <b>Reset data</b> to rebuild it from the original file.</p>`;
}

export default {
  title: 'Node map',
  async render(root) {
    const meta = state.meta;
    const [log, list] = await Promise.all([call('GET', '/api/requests'), call('GET', '/api/applications')]);
    const live = stats(log.body.items || []);
    root.innerHTML = `
      <div class="page-head">
        <div><div class="kicker">Original → output</div><h1>API node map</h1>
        <p>Every box is a real part of this project. Requests flow along the top, data along the bottom. Select an endpoint to see its rules.</p></div>
      </div>
      <div class="panel scroll-x" style="padding:12px 8px"><div style="min-width:860px" id="map">${diagram(meta, list.body.total ?? 0, live)}</div></div>
      <div class="grid cols-2" style="margin-top:18px">
        <section class="panel" id="details" aria-live="polite">${details(selected)}</section>
        <section class="panel">${inputPanel(meta)}</section>
      </div>`;
    const map = root.querySelector('#map');
    const pick = (key) => {
      selected = key;
      map.innerHTML = diagram(meta, list.body.total ?? 0, live);
      root.querySelector('#details').innerHTML = details(key);
      map.querySelector(`[data-key="${key}"]`)?.focus();
    };
    map.addEventListener('click', (e) => { const g = e.target.closest('[data-key]'); if (g) pick(g.dataset.key); });
    map.addEventListener('keydown', (e) => {
      const g = e.target.closest('[data-key]');
      if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(g.dataset.key); }
    });
  },
};
