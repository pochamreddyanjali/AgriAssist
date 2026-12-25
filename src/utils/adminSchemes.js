import { query, safe } from './schemeCatalog.js';
export const statuses = {
  active: 'Published',
  unverified: 'Unverified',
  inactive: 'Inactive',
  expired: 'Expired'
};
export const status = s => s.deletedAt ? 'Soft-deleted (' + statuses[s.status] + ')' : statuses[s.status];
export function adminQuery(f) {
  const p = new URLSearchParams(query(f));
  if (f.status) p.set('status', f.status);
  return p.toString();
}
// key, label, control, max characters per value, max entries
export const fields = [['name', 'Official scheme name', 'text', 200], ['shortName', 'Short name', 'text', 80], ['slug', 'Slug', 'text', 160], ['shortDescription', 'Short description', 'long', 500], ['description', 'Detailed description', 'long', 8000], ['governmentLevel', 'Government level', 'choice'], ['applicableStates', 'Applicable states', 'states'], ['category', 'Category', 'choice'], ['department', 'Responsible department', 'text', 200], ['benefits', 'Benefits', 'list', 1000, 30], ['eligibility', 'Eligibility criteria', 'list', 1000, 30], ['requiredDocuments', 'Required documents', 'list', 500, 30], ['applicationProcess', 'Application process', 'list', 1000, 30], ['officialWebsite', 'Official website', 'url', 2048], ['applicationUrl', 'Application portal', 'url', 2048], ['helpline', 'Helpline', 'text', 500], ['applicationStartDate', 'Application start (IST)', 'date'], ['applicationDeadline', 'Application deadline (IST)', 'date'], ['sourceUrls', 'Information sources', 'list', 2048, 20], ['rule.applicableStates', 'States in eligibility rules', 'states'], ['rule.applicableCrops', 'Applicable crops', 'list', 100, 50], ['rule.minLandholdingHectares', 'Minimum area (ha)', 'number'], ['rule.maxLandholdingHectares', 'Maximum area (ha)', 'number'], ['rule.farmerCategories', 'Farmer categories', 'list', 100, 30], ['rule.landOwnership', 'Land ownership', 'choice']];
export const required = ['name', 'slug', 'description', 'governmentLevel', 'category', 'officialWebsite'];
export const raw = (s, k) => k.startsWith('rule.') ? s?.eligibilityRules?.[k.slice(5)] : s?.[k];
export function draft(s) {
  return Object.fromEntries(fields.map(([k,, type]) => {
    const v = raw(s, k);
    return [k, type === 'states' || type === 'list' ? v ?? [] : type === 'date' && v ? new Date(Date.parse(v) + 19800000).toISOString().slice(0, 10) : String(v ?? '')];
  }));
}
export function prepare(f, s, options) {
  const original = draft(s),
    body = {},
    errors = {},
    changed = [];
  for (const [k, title, type, max, count] of fields) {
    let v = Array.isArray(f[k]) ? f[k].map(t => t.trim()).filter(Boolean) : f[k].trim() || null;
    const items = Array.isArray(v) ? v : v ? [v] : [];
    if (required.includes(k) && !v) errors[k] = 'Required.';
    if (max && items.some(x => x.length > max)) errors[k] = 'Maximum ' + max + ' characters per value.';
    if (count && items.length > count) errors[k] = 'Maximum ' + count + ' entries.';
    if ((type === 'url' || k === 'sourceUrls') && items.some(x => !safe(x))) errors[k] = 'Enter a valid HTTP or HTTPS address without credentials.';
    if (k === 'slug' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v || '')) errors[k] = 'Use lowercase letters, numbers and single hyphens.';
    if ((type === 'choice' || type === 'states') && items.some(x => !options[type === 'states' ? 'state' : k].some(o => o.id === x))) errors[k] = 'Choose a supported option.';
    if (type === 'number' && v !== null) {
      v = Number(v);
      if (!Number.isFinite(v) || v < 0) errors[k] = 'Enter a finite non-negative area.';
    }
    if (type === 'date' && v && (!/^\d{4}-\d\d-\d\d$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v)) errors[k] = 'Enter a valid date.';
    if (JSON.stringify(original[k]) === JSON.stringify(f[k])) continue;
    changed.push(title);
    if (k.startsWith('rule.')) (body.eligibilityRules ??= {})[k.slice(5)] = v;else body[k] = v;
  }
  if (f.governmentLevel === 'state' && !f.applicableStates.length) errors.applicableStates = 'Select at least one state or territory.';
  if (f.applicationStartDate && f.applicationDeadline && f.applicationStartDate > f.applicationDeadline) errors.applicationDeadline = 'Deadline precedes start.';
  const min = f['rule.minLandholdingHectares'],
    max = f['rule.maxLandholdingHectares'];
  if (min !== '' && max !== '' && Number(min) > Number(max)) errors['rule.maxLandholdingHectares'] = 'Maximum is below minimum.';
  return {
    body,
    errors,
    changed
  };
}
export const actions = s => s.deletedAt ? [] : ['edit', ...(s.status === 'active' ? [] : ['verify']), ...['inactive', 'expired', 'unverified'].filter(x => x !== s.status), 'delete'];
export const canPublish = (s, reviewed) => reviewed === true && actions(s).includes('verify') && Boolean(s.sourceUrls?.some(x => safe(x) && /\.(gov|nic)\.in$/i.test(new URL(x).hostname)));
export const warning = s => s?.status === 'active' || s?.verifiedBy ? 'Material changes clear verification and hide the scheme until reviewed and published again.' : 'Saving does not publish a scheme.';
export const message = e => e.response?.data?.message || {
  401: 'Session expired.',
  403: 'Administrator access denied.',
  404: 'Scheme unavailable.',
  409: 'Conflict. Check the slug or reload the scheme.',
  503: 'Account check temporarily unavailable.'
}[e.response?.status] || 'Request failed. Check the directory before retrying a change.';
