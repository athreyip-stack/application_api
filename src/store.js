'use strict';
// Data store: holds the applications and their change history. Where the working
// copy is kept is decided by `persist` ({ read(), write(data) }): a JSON file on the
// server, browser storage in the demo, or nothing (in memory) for tests.

const rules = require('./rules');

class Store {
  constructor({ profile, persist = null }) {
    this.profile = profile;
    this.persist = persist;
    if (profile.issues.some((i) => i.level === 'error')) {
      throw new Error('Input data has errors:\n' + profile.issues.filter((i) => i.level === 'error').map((i) => ' - ' + i.message).join('\n'));
    }
    const saved = persist ? persist.read() : null;
    if (saved && Array.isArray(saved.applications)) {
      this.applications = saved.applications;
      this.history = saved.history || [];
    } else {
      this.reset();
    }
  }

  reset() {
    this.applications = this.profile.records.map((r) => ({
      application_id: r.application_id,
      role: r.role,
      status: r.status,
      submitted_date: r.submitted_date,
      reviewer_role: r.reviewer_role,
      source: 'practice-data.csv',
    }));
    this.history = [];
    this.save();
  }

  save() {
    if (!this.persist) return;
    this.persist.write({
      note: 'Working copy. The original input in data/original is never changed.',
      saved_at: new Date().toISOString(),
      applications: this.applications,
      history: this.history,
    });
  }

  list(filters = {}) {
    return this.applications.filter((a) => Object.entries(filters).every(([k, v]) => v === undefined || a[k] === v));
  }

  get(id) {
    return this.applications.find((a) => a.application_id === id) || null;
  }

  nextId() {
    const max = this.applications.reduce((m, a) => {
      const hit = rules.ID_PATTERN.exec(a.application_id);
      return hit ? Math.max(m, Number(hit[1])) : m;
    }, 0);
    return `APPLICATION-${String(max + 1).padStart(4, '0')}`;
  }

  create({ role, reviewer_role, submitted_date }) {
    const app = {
      application_id: this.nextId(),
      role,
      status: 'pending',
      submitted_date,
      reviewer_role,
      source: 'api',
    };
    this.applications.push(app);
    this.history.push({ at: new Date().toISOString(), application_id: app.application_id, change: 'created', status: 'pending' });
    this.save();
    return app;
  }

  setStatus(app, to) {
    const from = app.status;
    app.status = to;
    this.history.push({ at: new Date().toISOString(), application_id: app.application_id, change: 'status', from, to });
    this.save();
    return from;
  }
}

module.exports = { Store };
