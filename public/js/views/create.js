import { call, esc, state, toast, today } from '../api.js';

const PRESETS = {
  valid: () => ({ form: { role: 'agent', reviewer_role: 'recruiter', submitted_date: today() } }),
  empty: () => ({ form: { role: '', reviewer_role: '', submitted_date: '' } }),
  placeholder: () => ({ form: { role: 'owner', reviewer_role: 'viewer', submitted_date: 'Submitted Date 9' } }),
  status: () => ({ raw: JSON.stringify({ role: 'requester', reviewer_role: 'recruiter', submitted_date: today(), status: 'closed' }, null, 2) }),
  broken: () => ({ raw: '{ "role": "agent",' }),
};

function nextId(items) {
  const max = items.reduce((m, a) => Math.max(m, Number((a.application_id.match(/(\d+)$/) || [0, 0])[1])), 0);
  return `APPLICATION-${String(max + 1).padStart(4, '0')}`;
}

function receipt(r) {
  const time = new Date(r.at).toLocaleTimeString();
  const sent = typeof r.sent === 'string' ? r.sent : JSON.stringify(r.sent);
  if (r.status === 201) {
    const a = r.body.application;
    const line = (k, v) => `${k.padEnd(16, '.')} ${esc(v)}`;
    return `<article class="receipt"><span class="stamp ok">201 CREATED</span>
      <b>RECEIPT · ${esc(time)}</b><br><span style="color:#5b6270">POST /api/applications · ${r.ms} ms</span>
      <div class="rule"></div>
      ${[line('application_id', a.application_id), line('role', a.role), line('status', a.status), line('submitted_date', a.submitted_date), line('reviewer_role', a.reviewer_role)].join('<br>')}
      <div class="rule"></div><span style="color:#5b6270">Location: /api/applications/${esc(a.application_id)}</span></article>`;
  }
  const details = r.body.details || [{ field: r.body.error || 'error', message: r.body.message || '' }];
  return `<article class="receipt"><span class="stamp no">${r.status} REJECTED</span>
    <b>RECEIPT · ${esc(time)}</b><br><span style="color:#5b6270">POST /api/applications · ${esc(r.body.error || '')}</span>
    <div class="rule"></div>
    <span style="color:#5b6270">sent: ${esc(sent.length > 80 ? sent.slice(0, 80) + '…' : sent)}</span><br>
    ${details.map((d) => `<span class="x">✕ ${esc(d.field)} ${esc(d.message)}</span>`).join('<br>')}
    <div class="rule"></div>Nothing was saved.</article>`;
}

export default {
  title: 'Ticket counter',
  async render(root) {
    const meta = state.meta;
    const list = await call('GET', '/api/applications');
    root.innerHTML = `
      <div class="page-head">
        <div><div class="kicker">POST /api/applications</div><h1>Ticket counter</h1>
        <p>Fill in a ticket to create an application. The API prints a receipt: created, or stamped with the reasons it was rejected. Every receipt is a real response.</p></div>
      </div>
      <div class="row">
        <div class="grow" style="flex-basis:480px">
          <div class="ticket">
            <div class="stub" aria-hidden="true"><span>No.</span><span class="no" id="next">${esc(nextId(list.body.items || []))}</span><span>ADMIT 1</span></div>
            <form id="ticket" novalidate>
              <h2>New application ticket</h2>
              <div class="presets" aria-label="Fill the ticket with an example">
                <span class="small" style="color:#4f5564">Try:</span>
                <button class="btn ghost" type="button" data-preset="valid">Valid</button>
                <button class="btn ghost" type="button" data-preset="empty">Empty</button>
                <button class="btn ghost" type="button" data-preset="placeholder">Placeholder date</button>
                <button class="btn ghost" type="button" data-preset="status">Status already set</button>
                <button class="btn ghost" type="button" data-preset="broken">Broken JSON</button>
              </div>
              <label class="field" data-f="role">Role
                <select name="role"><option value="">Choose a role…</option>${meta.roles.map((r) => `<option>${r}</option>`).join('')}</select>
                <span class="err"></span></label>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px">
                <label class="field" data-f="submitted_date">Submitted date
                  <input name="submitted_date" type="text" inputmode="numeric" placeholder="YYYY-MM-DD" value="${today()}" autocomplete="off">
                  <span class="err"></span></label>
                <label class="field" data-f="reviewer_role">Reviewer role
                  <select name="reviewer_role"><option value="">Choose…</option>${meta.reviewer_roles.map((r) => `<option>${r}</option>`).join('')}</select>
                  <span class="err"></span></label>
              </div>
              <label class="field">Status<input value="pending (set by the API)" readonly style="color:#5b6270"></label>
              <details id="rawbox">
                <summary class="small" style="color:#4f5564;cursor:pointer;min-height:32px">Send a raw JSON body instead</summary>
                <label class="field" style="margin-top:8px">Body<textarea id="raw" style="background:#f6f4ea;color:#16181d;border-color:#c5c9d2" spellcheck="false"></textarea></label>
              </details>
              <div style="display:flex;gap:10px;flex-wrap:wrap">
                <button class="btn print" type="submit">PRINT TICKET ↵</button>
                <button class="btn ghost" type="button" id="sendraw" style="color:#16181d;border-color:#c5c9d2">Send raw JSON</button>
              </div>
            </form>
          </div>
        </div>
        <section class="side" style="flex-basis:360px" aria-label="Receipts">
          <h2 style="font-size:18px;margin-bottom:12px">Receipts</h2>
          <div class="receipts" id="receipts" aria-live="polite"></div>
        </section>
      </div>`;

    const form = root.querySelector('#ticket');
    const drawReceipts = () => {
      root.querySelector('#receipts').innerHTML = state.receipts.length
        ? state.receipts.map(receipt).join('')
        : '<div class="empty">No tickets printed yet</div>';
    };
    const clearErrors = () => form.querySelectorAll('[data-f]').forEach((l) => { l.classList.remove('bad'); l.querySelector('.err').textContent = ''; });
    const showErrors = (details = []) => {
      for (const d of details) {
        const l = form.querySelector(`[data-f="${d.field}"]`);
        if (l) { l.classList.add('bad'); l.querySelector('.err').textContent = `${d.field} ${d.message}`; }
      }
    };
    const send = async (payload) => {
      clearErrors();
      const res = await call('POST', '/api/applications', payload.body, payload.raw !== undefined ? { raw: payload.raw } : {});
      state.receipts.unshift({ ...res, at: new Date().toISOString() });
      state.receipts = state.receipts.slice(0, 6);
      drawReceipts();
      if (res.ok) {
        toast(`Created ${res.body.application.application_id}`);
        const again = await call('GET', '/api/applications');
        root.querySelector('#next').textContent = nextId(again.body.items || []);
        window.dispatchEvent(new Event('app:changed'));
      } else {
        showErrors(res.body.details);
        toast(`${res.status} · ticket rejected`, true);
      }
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const body = {};
      for (const k of ['role', 'reviewer_role', 'submitted_date']) {
        const v = form.elements[k].value.trim();
        if (v) body[k] = v;
      }
      send({ body });
    });
    root.querySelector('#sendraw').addEventListener('click', () => {
      root.querySelector('#rawbox').open = true;
      send({ raw: root.querySelector('#raw').value });
    });
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-preset]');
      if (!b) return;
      clearErrors();
      const p = PRESETS[b.dataset.preset]();
      if (p.form) {
        for (const [k, v] of Object.entries(p.form)) form.elements[k].value = v;
        root.querySelector('#rawbox').open = false;
        form.querySelector('.print').focus();
      } else {
        root.querySelector('#rawbox').open = true;
        root.querySelector('#raw').value = p.raw;
        root.querySelector('#sendraw').focus();
      }
    });
    root.querySelector('#raw').value = JSON.stringify({ role: 'agent', reviewer_role: 'recruiter', submitted_date: today() }, null, 2);
    drawReceipts();
  },
};
