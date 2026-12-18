import { call, esc, state, toast, parseTrace, arrow, codeClass, isDemo } from '../api.js';

const LANES = ['Browser', 'Router', 'Validator', 'Workflow', 'Working copy'];
const STAGE_LANE = { router: 1, validator: 2, workflow: 3, data: 4 };
const COLUMNS = ['test_id', 'test_case', 'expected', 'observed', 'pass_fail', 'evidence'];

let cases = [];
let selected = 'T01';

function ensureState() {
  if (!state.validation) state.validation = { results: {}, saved: null };
  return state.validation;
}

function swimlane(c, result) {
  const W = 1000; const laneX = (i) => 100 + i * 200; const top = 70;
  const msgs = [];
  if (result) {
    const trace = parseTrace(result.response.trace);
    const req = `${result.request.method} ${result.request.path.replace('/api/applications', '/applications')}`;
    msgs.push({ from: 0, to: 1, text: req, color: '#7b8cff' });
    let lane = 1; let failed = false;
    for (const t of trace) {
      if (t.stage === 'router') continue;
      const to = STAGE_LANE[t.stage];
      const label = { validator: 'check fields', workflow: 'check the move', data: result.request.method === 'GET' ? 'read' : 'find / save' }[t.stage];
      msgs.push({ from: lane, to, text: label, color: '#7b8cff' });
      lane = to;
      if (t.result === 'fail') {
        failed = true;
        const err = result.response.body.error || '';
        msgs.push({ from: lane, to: 0, text: `${result.response.status} ${err}`, color: '#ff6b6b' });
        break;
      }
    }
    if (!failed) msgs.push({ from: lane, to: 0, text: `${result.response.status} ${result.response.status === 201 ? 'Created' : 'OK'}`, color: '#45c985' });
  }
  const H = top + 40 + Math.max(msgs.length, 3) * 58;
  const lanes = LANES.map((n, i) => `
    <rect x="${laneX(i) - 80}" y="${top - 50}" width="160" height="38" rx="9" fill="#2a2f52"/>
    <text x="${laneX(i)}" y="${top - 26}" text-anchor="middle" font-size="13" font-weight="700">${n}</text>
    <line x1="${laneX(i)}" y1="${top - 12}" x2="${laneX(i)}" y2="${H - 10}" stroke="#3a4070" stroke-width="2" stroke-dasharray="4 6"/>`).join('');
  const arrows = msgs.map((m, k) => {
    const y = top + 36 + k * 58;
    const x1 = laneX(m.from); const x2 = laneX(m.to);
    const dir = x2 > x1 ? -4 : 4;
    const id = m.color === '#ff6b6b' ? 'm-sr' : m.color === '#45c985' ? 'm-sg' : 'm-sb';
    return `<line x1="${x1}" y1="${y}" x2="${x2 + dir}" y2="${y}" stroke="${m.color}" stroke-width="2.5" marker-end="url(#${id})"/>
      <text x="${(x1 + x2) / 2}" y="${y - 10}" text-anchor="middle" class="mono" font-size="12.5" style="fill:${m.color === '#7b8cff' ? '#c9cff0' : m.color}">${esc(m.text)}</text>`;
  }).join('');
  const empty = result ? '' : `<text x="${W / 2}" y="${top + 90}" text-anchor="middle" font-size="14" style="fill:#a9b0cc">Pull lever ${esc(c.id)} to replay its messages here</text>`;
  return `<svg class="diagram" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sequence for ${esc(c.id)}: ${msgs.map((m) => `${LANES[m.from]} to ${LANES[m.to]}, ${m.text}`).join('; ') || 'not run yet'}">
    <defs>${arrow('m-sb', '#7b8cff')}${arrow('m-sr', '#ff6b6b')}${arrow('m-sg', '#45c985')}</defs>${lanes}${arrows}${empty}</svg>`;
}

function signalFor(endpoint, results) {
  const list = Object.values(results).filter((r) => r.endpoint === endpoint);
  if (!list.length) return ['', 'not run'];
  const fails = list.filter((r) => r.pass_fail !== 'PASS').length;
  if (!fails) return ['ok', `${list.length} of ${list.length} cases passing`];
  if (fails === list.length) return ['bad', `${fails} of ${list.length} cases failing`];
  return ['mixed', `${fails} of ${list.length} cases failing`];
}

function toCsv(rows) {
  const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [COLUMNS.join(','), ...rows.map((r) => COLUMNS.map((k) => q(r[k])).join(','))].join('\n') + '\n';
}

export default {
  title: 'Control room',
  async render(root) {
    const v = ensureState();
    if (!cases.length) cases = (await call('GET', '/api/validation/cases')).body.items || [];
    root.innerHTML = `
      <div class="page-head">
        <div><div class="kicker">Validation evidence</div><h1>Control room</h1>
        <p>One lever per validation case, one signal per endpoint. Each lever sends a real request to a fresh copy of the original data, so results can be repeated and your working copy is not touched.</p></div>
        <div class="actions">
          <button class="btn amber" id="runall" type="button">${isDemo() ? 'Pull all levers' : 'Pull all levers and save evidence'}</button>
          <button class="btn ghost" id="export" type="button">Download CSV</button>
        </div>
      </div>
      <p class="small muted" id="saved" aria-live="polite" style="margin:-8px 0 16px"></p>
      <div class="row">
        <section class="panel control side" style="flex-basis:340px" aria-label="Endpoint signals">
          <div class="panel-head"><h2>Endpoint signals</h2></div>
          <div class="signals" id="signals"></div>
        </section>
        <section class="panel control grow" aria-label="Test levers">
          <div class="panel-head"><h2>Test levers</h2><span class="sub">normal · missing · constraint cases</span></div>
          <div class="levers" id="levers"></div>
        </section>
      </div>
      <section class="panel" style="margin-top:18px" aria-label="Results">
        <div class="panel-head"><h2>Results</h2><span class="sub">same columns as validation-template.csv</span></div>
        <div class="scroll-x"><table class="results" style="min-width:880px">
          <thead><tr><th scope="col" style="width:7%">test_id</th><th scope="col" style="width:24%">test_case</th><th scope="col" style="width:22%">expected</th><th scope="col" style="width:25%">observed</th><th scope="col" style="width:8%">pass_fail</th><th scope="col" style="width:14%">evidence</th></tr></thead>
          <tbody id="results"></tbody></table></div>
      </section>
      <section class="panel" style="margin-top:18px" aria-live="polite" id="replay"></section>`;

    const drawSaved = () => {
      if (isDemo()) {
        root.querySelector('#saved').innerHTML = 'Live demo: results stay in this page. Use <b>Download CSV</b> to keep them. Running the project locally (<code>npm run validate</code>) also writes them to <code>output/</code>.';
        return;
      }
      root.querySelector('#saved').innerHTML = v.saved
        ? `Evidence saved at ${esc(new Date(v.saved).toLocaleTimeString())} to <code>output/validation-results.csv</code>, <code>output/validation-results.json</code> and <code>output/evidence/</code>.`
        : 'Pull all levers to write the evidence files to the <code>output/</code> folder.';
    };
    const draw = () => {
      const R = v.results;
      root.querySelector('#signals').innerHTML = ['POST /api/applications', 'GET /api/applications', 'PATCH /api/applications/:id/status'].map((ep) => {
        const [cls, text] = signalFor(ep, R);
        const [m, ...p] = ep.split(' ');
        return `<div class="signal"><span class="lamp ${cls}" aria-hidden="true"></span><div><div class="mono"><span class="method ${m}">${m}</span> ${esc(p.join(' ').replace('/api', ''))}</div><div class="small muted">${esc(text)}</div></div></div>`;
      }).join('');
      root.querySelector('#levers').innerHTML = cases.map((c) => {
        const r = R[c.id];
        const dot = r ? (r.pass_fail === 'PASS' ? 'ok' : 'bad') : '';
        return `<button type="button" class="lever${r ? ' pulled' : ''}" data-id="${c.id}" aria-pressed="${c.id === selected}" aria-label="${c.id} ${esc(c.title)}: ${r ? r.pass_fail : 'not run'}. Pull to run.">
          <span class="slot" aria-hidden="true"><span class="knob"></span></span>
          <span class="id"><span class="dot ${dot}" aria-hidden="true"></span>${c.id}</span>
          <span class="cat">${c.category}</span>
          <span class="small" style="color:${r ? (r.pass_fail === 'PASS' ? '#8be3b5' : '#ff9b9b') : '#a9b0cc'}">${r ? r.pass_fail : 'not run'}</span></button>`;
      }).join('');
      root.querySelector('#results').innerHTML = cases.map((c) => {
        const r = R[c.id];
        return `<tr tabindex="0" data-id="${c.id}" aria-selected="${c.id === selected}">
          <td class="mono">${c.id}</td><td>${esc(c.title)}</td>
          <td class="small">${esc(r ? r.expected : '—')}</td>
          <td class="small">${esc(r ? r.observed : 'not run yet')}</td>
          <td><span class="verdict ${r ? r.pass_fail : 'NONE'}">${r ? r.pass_fail : '—'}</span></td>
          <td class="small mono">${r && v.saved ? (isDemo() ? 'in this page' : esc(r.evidence)) : '—'}</td></tr>`;
      }).join('');
      const c = cases.find((x) => x.id === selected) || cases[0];
      const r = R[c.id];
      root.querySelector('#replay').innerHTML = `
        <div class="panel-head"><h2>Replay · ${esc(c.id)}</h2><span class="sub">${esc(c.title)}</span>
          ${r ? `<span class="right"><span class="code ${codeClass(r.response.status)}">${r.response.status}</span> <span class="verdict ${r.pass_fail}">${r.pass_fail}</span></span>` : ''}</div>
        <div class="scroll-x"><div style="min-width:720px">${swimlane(c, r)}</div></div>
        ${r ? `<div class="grid cols-2" style="margin-top:14px">
          <div><h3 style="font-size:14px;margin-bottom:8px">Request</h3><pre class="json">${esc(`${r.request.method} ${r.request.path}\n\n${typeof r.request.body === 'string' ? r.request.body : JSON.stringify(r.request.body ?? '(no body)', null, 2)}`)}</pre></div>
          <div><h3 style="font-size:14px;margin-bottom:8px">Response · trace <code>${esc(r.response.trace)}</code></h3><pre class="json">${esc(JSON.stringify(r.response.body, null, 2))}</pre></div>
        </div>` : ''}`;
    };
    const run = async (ids) => {
      const res = await call('POST', '/api/validation/run', ids ? { ids } : {});
      if (!res.ok) { toast(`Run failed · ${res.status}`, true); return; }
      for (const r of res.body.results) v.results[r.test_id] = r;
      if (res.body.wrote_files || res.body.demo) v.saved = new Date().toISOString();
      const fails = res.body.results.filter((r) => r.pass_fail !== 'PASS').length;
      toast(ids ? `${ids[0]}: ${res.body.results[0].pass_fail} · ${res.body.results[0].observed}` : `${res.body.results.length - fails} of ${res.body.results.length} passed${isDemo() ? '' : ' · evidence saved'}`, fails > 0);
      drawSaved();
      draw();
    };

    root.querySelector('#levers').addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (b) { selected = b.dataset.id; run([b.dataset.id]); }
    });
    const pickRow = (tr) => { if (tr) { selected = tr.dataset.id; draw(); } };
    root.querySelector('#results').addEventListener('click', (e) => pickRow(e.target.closest('tr[data-id]')));
    root.querySelector('#results').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickRow(e.target.closest('tr[data-id]')); } });
    root.querySelector('#runall').addEventListener('click', async (e) => { e.target.disabled = true; await run(null); e.target.disabled = false; });
    root.querySelector('#export').addEventListener('click', () => {
      const rows = cases.map((c) => v.results[c.id]).filter(Boolean);
      if (!rows.length) { toast('Pull some levers first', true); return; }
      const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: 'validation-results.csv' });
      document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    });
    drawSaved();
    draw();
  },
};
