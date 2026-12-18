'use strict';
// Field rules and the status workflow. Allowed values come from the supplied
// practice data; the transitions reuse the candidate workflow designed earlier
// (pending → open → closed, with return-to-queue, withdraw and reopen).

const FIELDS = ['application_id', 'role', 'status', 'submitted_date', 'reviewer_role'];
const STATUSES = ['pending', 'open', 'closed'];
const ROLES = ['owner', 'agent', 'requester'];
const REVIEWER_ROLES = ['recruiter', 'viewer'];

const TRANSITIONS = [
  { from: 'pending', to: 'open', label: 'Start review' },
  { from: 'open', to: 'pending', label: 'Return to queue' },
  { from: 'open', to: 'closed', label: 'Close' },
  { from: 'pending', to: 'closed', label: 'Withdraw' },
  { from: 'closed', to: 'open', label: 'Reopen' },
];

const ID_PATTERN = /^APPLICATION-(\d{4,})$/;
// ISO 8601 date, or date-time with optional seconds, fraction and zone.
const ISO_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function isIsoDate(value) {
  if (typeof value !== 'string') return false;
  const m = ISO_PATTERN.exec(value.trim());
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return false;
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59 || (m[6] !== undefined && Number(m[6]) > 59))) return false;
  return true;
}

function allowedNext(status) {
  return TRANSITIONS.filter((t) => t.from === status).map((t) => t.to);
}

function findTransition(from, to) {
  return TRANSITIONS.find((t) => t.from === from && t.to === to) || null;
}

// Validate a create body. Returns { value, errors }.
function validateCreate(body) {
  const errors = [];
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { value: null, errors: [{ field: '(body)', message: 'must be a JSON object' }] };
  }
  const allowed = ['role', 'reviewer_role', 'submitted_date'];
  for (const key of Object.keys(body)) {
    if (key === 'status') errors.push({ field: 'status', message: 'must not be sent: new applications always start as pending' });
    else if (key === 'application_id') errors.push({ field: 'application_id', message: 'must not be sent: the API assigns the next id' });
    else if (!allowed.includes(key)) errors.push({ field: key, message: 'is not a known field' });
  }
  const check = (field, values) => {
    const v = body[field];
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
      errors.push({ field, message: 'is required' });
      return undefined;
    }
    if (typeof v !== 'string') {
      errors.push({ field, message: 'must be text' });
      return undefined;
    }
    const norm = v.trim().toLowerCase();
    if (values && !values.includes(norm)) {
      errors.push({ field, message: `must be one of: ${values.join(', ')}` });
      return undefined;
    }
    return values ? norm : v.trim();
  };
  const role = check('role', ROLES);
  const reviewer_role = check('reviewer_role', REVIEWER_ROLES);
  const submitted_date = check('submitted_date', null);
  if (submitted_date !== undefined && !isIsoDate(submitted_date)) {
    errors.push({ field: 'submitted_date', message: 'must be an ISO 8601 date or date-time, for example 2026-12-18' });
  }
  if (errors.length) return { value: null, errors };
  return { value: { role, reviewer_role, submitted_date }, errors };
}

// Validate a status-change body. Returns { status, errors }.
function validateStatusBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { status: null, errors: [{ field: '(body)', message: 'must be a JSON object' }] };
  }
  const errors = [];
  for (const key of Object.keys(body)) {
    if (key !== 'status') errors.push({ field: key, message: 'is not a known field' });
  }
  const v = body.status;
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
    errors.push({ field: 'status', message: 'is required' });
  } else if (typeof v !== 'string') {
    errors.push({ field: 'status', message: 'must be text' });
  } else if (!STATUSES.includes(v.trim().toLowerCase())) {
    errors.push({ field: 'status', message: `must be one of: ${STATUSES.join(', ')}` });
  }
  if (errors.length) return { status: null, errors };
  return { status: v.trim().toLowerCase(), errors };
}

module.exports = {
  FIELDS, STATUSES, ROLES, REVIEWER_ROLES, TRANSITIONS, ID_PATTERN,
  isIsoDate, allowedNext, findTransition, validateCreate, validateStatusBody,
};
