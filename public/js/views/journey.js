import { call, esc, parseTrace, codeClass, arrow, today } from '../api.js';

const STOPS = [
  { key: 'browser', name: 'Browser', what: 'request sent' },
  { key: 'router', name: 'Router', what: 'route matched' },
  { key: 'validator', name: 'Validator', what: 'fields checked' },
  { key: 'workflow', name: 'Workflow', what: 'move allowed?' },
  { key: 'data', name: 'Working copy', what: 'read / saved' },
  { key: 'response', name: 'Response', what: 'sent back' },
];

const PARCELS = [
  { label: 'Valid create', method: 'POST', url: '/api/applications', body: () => ({ role: 'agent', reviewer_role: 'recruiter', submitted_date: today() }) },
  { label: 'Empty create', method: 'POST', url: '/api/applications', body: () => ({}) },
  { label: 'List pending', method: 'GET', url: '/api/applications?status=pending' },
  { label: 'Blocked move', method: 'PATCH', url: '/api/applications/APPLICATION-0004/status', body: () => ({ status: 'pending' }) },
  { label: 'Unknown id', method: 'PATCH', url: '/api/applications/APPLICATION-9999/status', body: () => ({ status: 'open' }) },
];

let selectedAt = null;
let timer = null;

function stageStates(req) {
  const t = Object.fromEntries(parseTrace(req.trace).map((s) => [s.stage, s.result]));
  const isPatch = req.method === 'PATCH';
  let failedAt = null;
  const states = STOPS.map((s) => {
    if (s.key === 'browser') return 'ok';
    if (s.key === 'response') return failedAt ? 'returned' : 'ok';
    if (s.key === 'workflow' && !isPatch) return 'skip';
    if (failedAt) return 'unreached';
    const r = t[s.key];
    if (r === 'fail') { failedAt = s.key; return 'fail'; }
    if (r === 'ok') return 'ok';
    return 'unreached';
  });
  return { states, failedAt };
}

function journey(req) {
  const { states, failedAt } = stageStates(req);
  const W = 150; const G = 34; const X0 = 20; const Y = 110; const H = 92;
  const color = { ok: '#45c985', fail: '#ff6b6b', returned: '#ff6b6b', skip: '#4a5078', unreached: '#4a5078' };
  const mark = { ok: '✓ passed', fail: '✕ stopped here', returned: '↩ returned', skip: 'not on this route', unreached: '— not reached' };
  const cards = STOPS.map((s, i) => {
    const x = X0 + i * (W + G);
    const st = states[i];
    const dashed = st === 'skip' || st === 'unreached';
    const label = s.key === 'response' ? `${req.status} ${req.status < 400 ? 'OK' : ''}` : s.what;
    return `<g transform="translate(${x},${Y})">
      <rect width="${W}" height="${H}" rx="14" fill="${st === 'fail' ? '#2c1620' : '#171b33'}" stroke="${color[st]}" stroke-width="2"${dashed ? ' stroke-dasharray="6 6"' : ''}/>
      <text x="${W / 2}" y="32" text-anchor="middle" font-size="15" font-weight="700" style="fill:${dashed ? '#8d93b3' : '#eef0f8'}">${s.name}</text>
      <text x="${W / 2}" y="52" text-anchor="middle" font-size="12" style="fill:#a9b0cc">${esc(label)}</text>
      <text x="${W / 2}" y="74" text-anchor="middle" font-size="12" font-weight="700" style="fill:${color[st]}">${mark[st]}</text>
    </g>`;
  }).join('');
  const links = STOPS.slice(0, -1).map((s, i) => {
    const x1 = X0 + i * (W + G) + W; const x2 = x1 + G;
    const next = states[i + 1];
    const live = (states[i] === 'ok' || states[i] === 'skip') && next !== 'unreached' && !(states[i] === 'skip' && next === 'skip');
    const c = live ? '#7b8cff' : '#3a4070';
    return `<line x1="${x1}" y1="${Y + H / 2}" x2="${x2 - 3}" y2="${Y + H / 2}" stroke="${c}" stroke-width="3"${live ? '' : ' stroke-dasharray="5 6"'} marker-end="url(#${live ? 'm-j' : 'm-g'})"/>`;
  }).join('');
  let back = '';
  if (failedAt) {
    const i = STOPS.findIndex((s) => s.key === failedAt);
    const xf = X0 + i * (W + G) + W / 2; const xb = X0 + W / 2;
    back = `<path d="M ${xf} ${Y + H} L ${xf} ${Y + H + 54} L ${xb} ${Y + H + 54} L ${xb} ${Y + H + 6}" fill="none" stroke="#ff6b6b" stroke-width="3" marker-end="url(#m-r)"/>
      <text x="${(xf + xb) / 2}" y="${Y + H + 78}" text-anchor="middle" font-size="13" font-weight="700" style="fill:#ff9b9b">${req.status} · returned to sender</text>`;
  } else {
    const x5 = X0 + 5 * (W + G) + W / 2; const xb = X0 + W / 2;
    back = `<path d="M ${x5} ${Y + H} L ${x5} ${Y + H + 54} L ${xb} ${Y + H + 54} L ${xb} ${Y + H + 6}" fill="none" stroke="#45c985" stroke-width="3" class="flow" marker-end="url(#m-o)"/>
      <text x="${(x5 + xb) / 2}" y="${Y + H + 78}" text-anchor="middle" font-size="13" font-weight="700" style="fill:#8be3b5">${req.status} · delivered</text>`;
  }
  return `<svg class="diagram" viewBox="0 0 1104 300" role="img" aria-label="Journey of ${esc(req.method)} ${esc(req.path)}: ${states.map((s, i) => `${STOPS[i].name} ${s}`).join(', ')}">
    <defs>${arrow('m-j', '#7b8cff')}${arrow('m-g', '#3a4070')}${arrow('m-r', '#ff6b6b')}${arrow('m-o', '#45c985')}</defs>
    <g transform="translate(20,24)"><rect width="${Math.max(240, (req.path.length + req.method.length + 12) * 8 + 24)}" height="44" rx="10" fill="#ffc24b"/>
      <text x="14" y="28" class="mono" font-size="13" font-weight="700" style="fill:#2b1a00">PARCEL · ${esc(req.method)} ${esc(req.path)}</text></g>
    ${links}${cards}${back}
  </svg>`;
}

function logText(req) {
  const { states } = stageStates(req);
  const time = new Date(req.at).toLocaleTimeString();
  const lines = STOPS.map((s, i) => {
    const st = states[i];
    const cls = st === 'fail' || st === 'returned' ? 'bad' : st === 'ok' ? 'good' : '';
    const text = { ok: 'passed', fail: 'stopped the request', returned: `returned ${req.status}`, skip: 'not on this route', unreached: 'not reached' }[st];
    return `<span class="${cls}">${esc(time)}  ${esc(s.name.padEnd(13))} ${esc(text)}</span>`;
  });
  return lines.join('\n') + `\n${esc(time)}  ${'Total'.padEnd(13)} ${req.ms} ms · trace ${esc(req.trace)}`;
}

export default {
  title: 'Request journey',
  leave() { clearInterval(timer); },
  async render(root) {
    root.innerHTML = `
      <div class="page-head">
        <div><div class="kicker">X-Request-Trace</div><h1>Request journey</h1>
        <p>Track any request like a parcel. Every API response carries a trace of the stops it passed, so you can see exactly where it was accepted or sent back.</p></div>
      </div>
      <section class="panel" aria-label="Send a test parcel" style="margin-bottom:18px">
        <div class="panel-head"><h2>Send a parcel</h2><span class="sub">each button sends a real request</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:10px" id="parcels">
          ${PARCELS.map((p, i) => `<button class="btn ghost" type="button" data-i="${i}"><span class="method ${p.method}">${p.method}</span>${esc(p.label)}</button>`).join('')}
        </div>
      </section>
      <section class="panel" aria-live="polite" style="margin-bottom:18px">
        <div class="scroll-x"><div style="min-width:900px" id="journey"></div></div>
      </section>
      <div class="row">
        <section class="panel side" style="flex-basis:340px" aria-label="Recent requests">
          <div class="panel-head"><h2>Recent requests</h2><span class="sub">select one to replay it</span></div>
          <ul class="reqlist" id="reqs"></ul>
        </section>
        <section class="panel grow">
          <div class="panel-head"><h2>Tracking log</h2></div>
          <div class="log" id="log"></div>
        </section>
      </div>`;

    let items = [];
    const draw = () => {
      const reqs = root.querySelector('#reqs');
      if (!items.length) {
        reqs.innerHTML = '<li class="empty">No requests yet. Send a parcel above.</li>';
        root.querySelector('#journey').innerHTML = '<div class="empty">Send a parcel to see its journey.</div>';
        root.querySelector('#log').textContent = '—';
        return;
      }
      if (!items.some((r) => r.at === selectedAt)) selectedAt = items[0].at;
      reqs.innerHTML = items.map((r) => `<li><button type="button" data-at="${esc(r.at)}" aria-pressed="${r.at === selectedAt}">
        <span class="method ${esc(r.method)}">${esc(r.method)}</span><span class="path">${esc(r.path)}</span><span class="code ${codeClass(r.status)}">${r.status}</span></button></li>`).join('');
      const req = items.find((r) => r.at === selectedAt);
      root.querySelector('#journey').innerHTML = journey(req);
      root.querySelector('#log').innerHTML = logText(req);
    };
    const refresh = async () => {
      const res = await call('GET', '/api/requests');
      const next = (res.body.items || []).filter((r) => r.path.startsWith('/api/applications'));
      const changed = next.length !== items.length || next[0]?.at !== items[0]?.at;
      items = next;
      if (changed || !root.querySelector('#reqs').children.length) draw();
    };
    root.querySelector('#reqs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-at]');
      if (b) { selectedAt = b.dataset.at; draw(); }
    });
    root.querySelector('#parcels').addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const p = PARCELS[Number(b.dataset.i)];
      await call(p.method, p.url, p.body ? p.body() : undefined);
      window.dispatchEvent(new Event('app:changed'));
      selectedAt = null;
      await refresh();
    });
    await refresh();
    timer = setInterval(refresh, 5000);
  },
};
