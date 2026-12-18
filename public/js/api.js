// Small client for the API plus shared helpers for the views.

export const isDemo = () => Boolean(window.DemoEngine);

export async function call(method, url, body, { raw } = {}) {
  if (window.DemoEngine) {
    // Live demo: the same handler as the server, running in this page.
    const started = performance.now();
    const r = await window.DemoEngine.request(method, url, body, { raw });
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      body: r.body,
      trace: (r.headers && r.headers['X-Request-Trace']) || '',
      ms: Math.max(1, Math.round(performance.now() - started)),
      method,
      url,
      sent: raw !== undefined ? raw : body,
    };
  }
  const init = { method, headers: {} };
  if (raw !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = raw;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const started = performance.now();
  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    return { ok: false, status: 0, body: { error: 'NETWORK', message: 'The API could not be reached. Is the server running?' }, trace: '', ms: 0 };
  }
  const text = await res.text();
  let parsed;
  try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = { raw: text }; }
  return {
    ok: res.ok,
    status: res.status,
    body: parsed,
    trace: res.headers.get('X-Request-Trace') || '',
    ms: Math.round(performance.now() - started),
    method,
    url,
    sent: raw !== undefined ? raw : body,
  };
}

// Escape text for HTML.
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function codeClass(status) {
  if (status >= 500 || status === 0) return 'c5';
  if (status >= 400) return 'c4';
  return 'c2';
}

export function parseTrace(trace) {
  return (trace || '').split(',').filter(Boolean).map((part) => {
    const [stage, result] = part.split(':');
    return { stage, result };
  });
}

let toastTimer;
export function toast(message, bad = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.toggle('bad', bad);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
}

export function describe(res) {
  if (res.ok) return `${res.status} · done`;
  const details = (res.body.details || []).map((d) => `${d.field} ${d.message}`).join('; ');
  return `${res.status} ${res.body.error || ''} · ${details || res.body.message || ''}`;
}

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Shared state between views (last validation run, selected rows).
export const state = {
  meta: null,
  validation: null,
  receipts: [],
};

export async function loadMeta(force = false) {
  if (!state.meta || force) {
    const res = await call('GET', '/api/meta');
    if (res.ok) state.meta = res.body;
  }
  return state.meta;
}

// SVG helpers ---------------------------------------------------------------
export function arrow(id, color) {
  return `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${color}"/></marker>`;
}
