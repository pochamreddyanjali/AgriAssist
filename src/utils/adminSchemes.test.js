import test from 'node:test';
import assert from 'node:assert/strict';
import { adminQuery, draft, prepare, actions, canPublish, message, warning } from './adminSchemes.js';
import { defaults } from './schemeCatalog.js';
const s = {
  name: 'Fixture',
  slug: 'fixture',
  category: 'other',
  governmentLevel: 'central',
  description: 'Fixture',
  officialWebsite: 'https://example.test',
  status: 'unverified'
};
const options = {
  state: [{
    id: 'X'
  }],
  governmentLevel: [{
    id: 'central'
  }, {
    id: 'state'
  }],
  category: [{
    id: 'other'
  }]
};
const build = (patch = {}, original) => prepare({
  ...draft(original || s),
  ...patch
}, original, options);
test('list query extends supported filters only', () => {
  assert.deepEqual(Object.fromEntries(new URLSearchParams(adminQuery({
    ...defaults,
    status: 'expired',
    search: ' A&B ',
    role: 'Admin',
    page: 2
  }))), {
    status: 'expired',
    page: '2',
    limit: '12',
    sort: 'name',
    order: 'asc',
    search: 'A&B'
  });
});
test('create allowlist excludes audit and status', () => {
  const {
    body,
    errors
  } = build({
    verifiedBy: 'x',
    createdBy: 'x',
    lastVerifiedAt: 'x',
    status: 'active'
  });
  const expected = {
    ...s
  };
  delete expected.status;
  assert.deepEqual(body, expected);
  assert.deepEqual(errors, {});
});
test('required fields and slug format', () => {
  assert.equal(Object.keys(prepare(draft(), null, options).errors).length, 6);
  assert.ok(build({
    slug: 'BAD'
  }).errors.slug);
});
test('state scope and supported identifiers', () => {
  assert.ok(build({
    governmentLevel: 'state'
  }).errors.applicableStates);
  assert.ok(build({
    applicableStates: ['bad']
  }).errors.applicableStates);
  assert.deepEqual(build({
    governmentLevel: 'state',
    applicableStates: ['X']
  }).errors, {});
});
test('partial edits preserve exact timestamps and unknown rules', () => {
  const original = {
    ...s,
    applicationDeadline: '2026-01-01T20:00:00Z',
    helpline: 'fixture',
    eligibilityRules: {
      minLandholdingHectares: 0
    },
    benefits: ['one']
  };
  assert.equal(draft(original).applicationDeadline, '2026-01-02');
  assert.deepEqual(build({
    helpline: '',
    benefits: []
  }, original).body, {
    helpline: null,
    benefits: []
  });
});
test('invalid links and ranges', () => {
  assert.ok(build({
    sourceUrls: ['javascript:bad']
  }).errors.sourceUrls);
  assert.ok(build({
    applicationUrl: '//example.test'
  }).errors.applicationUrl);
  assert.ok(build({
    applicationStartDate: '2026-02-30'
  }).errors.applicationStartDate);
  assert.ok(build({
    applicationStartDate: '2026-01-02',
    applicationDeadline: '2026-01-01'
  }).errors.applicationDeadline);
});
test('numeric rules preserve zero and reject negative and reversed bounds', () => {
  const min = 'rule.minLandholdingHectares',
    max = 'rule.maxLandholdingHectares';
  assert.deepEqual(build({
    [min]: '0'
  }).body.eligibilityRules, {
    minLandholdingHectares: 0
  });
  assert.ok(build({
    [min]: '-1'
  }).errors[min]);
  assert.ok(build({
    [min]: '2',
    [max]: '1'
  }).errors[max]);
});
test('publication needs explicit review and official host', () => {
  const record = {
    ...s,
    sourceUrls: ['https://fixture.gov.in']
  };
  assert.equal(canPublish(record, true), true);
  assert.equal(canPublish(record, false), false);
  assert.equal(canPublish({
    ...record,
    sourceUrls: ['https://fixture.gov.in.example.test']
  }, true), false);
  assert.equal(canPublish({
    ...record,
    deletedAt: 'x'
  }, true), false);
});
test('published warnings and actions', () => {
  assert.deepEqual(actions({
    ...s,
    deletedAt: 'x'
  }), []);
  assert.ok(!actions(s).includes('active'));
  assert.ok(!actions({
    status: 'active'
  }).includes('verify'));
  assert.match(warning({
    status: 'active'
  }), /clear verification/);
});
test('errors preserve API messages and provide fallback', () => {
  assert.equal(message({
    response: {
      status: 409,
      data: {
        message: 'Reload'
      }
    }
  }), 'Reload');
  assert.match(message({
    response: {
      status: 503
    }
  }), /temporarily/);
});

test('admin form and verification use the same scheme link rules', () => {
    const valid = 'http://fixture.example.nic.in/path?x=a%20b#section';
    const malformed = 'https:///fixture.example.gov.in';
    assert.deepEqual(build({officialWebsite:valid, applicationUrl:valid, sourceUrls:[valid]}).errors, {});
    const {errors} = build({officialWebsite:malformed, applicationUrl:malformed, sourceUrls:[malformed]});
    assert.deepEqual(Object.keys(errors), ['officialWebsite', 'applicationUrl', 'sourceUrls']);
    assert.equal(canPublish({...s, sourceUrls:[valid]}, true), true);
    for (const url of [
        "https://fixture.gov.in.example.test",
        "https://fixture-gov.in",
        "https://fixture.example.test/path?source=gov.in",
        "https:///fixture.example.gov.in",
    ]) {
        assert.equal(canPublish({...s, sourceUrls:[url]}, true), false);
    }
});
