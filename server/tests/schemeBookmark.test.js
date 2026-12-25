const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../models/SchemeBookmark');
const S = require('../models/GovernmentScheme');
const {
  save,
  remove,
  list,
  markBookmarks
} = require('../controllers/schemeBookmarkController');
const router = require('../routes/governmentSchemeRoutes');
const id = n => String(n).padStart(24, '0');
const user = n => ({
  _id: id(n)
});
async function run(handler, n = 1, u = 8, query = {}) {
  const res = {
    code: 200,
    status(c) {
      this.code = c;
      return this;
    },
    json(body) {
      return {
        ...body,
        code: this.code
      };
    }
  };
  return handler({
    params: {
      id: typeof n === 'number' ? id(n) : n
    },
    user: user(u),
    query,
    body: {
      userId: id(9)
    }
  }, res);
}
function matches(r, q) {
  return Object.entries(q).every(([k, v]) => {
    if (k === '$and') return v.every(x => matches(r, x));
    if (k === '$or') return v.some(x => matches(r, x));
    if (k === 'scheme.0') return !!r.scheme.length === v.$exists;
    if (v instanceof RegExp) return v.test(r[k] || '');
    if (v?.$size !== undefined) return r[k].length === v.$size;
    if (Array.isArray(r[k])) return r[k].includes(v);
    return v == null ? r[k] == null : String(v) === String(r[k]);
  });
}
function fixture(t) {
  const records = [1, 2, 3].map(n => ({
    _id: id(n),
    name: 'Fixture ' + n,
    status: 'active',
    category: 'other',
    governmentLevel: 'central',
    applicableStates: n === 3 ? ['IN-AP'] : [],
    verifiedBy: 'private'
  }));
  const rows = new Map();
  const key = p => p.userId + '/' + p.schemeId;
  t.mock.method(S, 'exists', async q => records.some(r => matches(r, q)));
  t.mock.method(B, 'updateOne', async (p, update, opts) => {
    assert.equal(opts.upsert, true);
    assert.deepEqual(update.$setOnInsert, p);
    const exists = rows.has(key(p));
    await Promise.resolve();
    if (!exists && rows.has(key(p))) throw Object.assign(Error(), {
      code: 11000
    });
    if (!exists) rows.set(key(p), {
      ...p,
      createdAt: rows.size + 1
    });
  });
  t.mock.method(B, 'exists', async p => rows.has(key(p)));
  t.mock.method(B, 'deleteOne', async p => rows.delete(key(p)));
  t.mock.method(B, 'find', q => ({
    select: () => ({
      lean: async () => [...rows.values()].filter(r => String(r.userId) === String(q.userId) && q.schemeId.$in.includes(r.schemeId))
    })
  }));
  // Interpret the emitted aggregation stages against in-memory rows, including facet ordering.
  function pipeline(data, stages) {
    for (const stage of stages) {
      if (stage.$match) data = data.filter(x => matches(x, stage.$match));else if (stage.$lookup) {
        const {
          pipeline: [{
            $match: {
              $expr,
              ...filter
            }
          }, {
            $project
          }],
          from,
          let: vars
        } = stage.$lookup;
        assert.equal(from, S.collection.name);
        assert.deepEqual(vars, {
          id: '$schemeId'
        });
        assert.deepEqual($expr, {
          $eq: ['$_id', '$$id']
        });
        data = data.map(b => ({
          ...b,
          scheme: records.filter(r => r._id === b.schemeId && matches(r, filter)).map(r => Object.fromEntries(Object.entries(r).filter(([k]) => k === '_id' || $project[k])))
        }));
      } else if (stage.$facet) data = [Object.fromEntries(Object.entries(stage.$facet).map(([k, v]) => [k, pipeline(data, v)]))];else if (stage.$unwind) data = data.flatMap(b => b.scheme.map(scheme => ({
        ...b,
        scheme
      })));else if (stage.$replaceRoot) data = data.map(b => ({
        ...b.scheme,
        savedAt: b.createdAt
      }));else if (stage.$sort) {
        const [[field, dir]] = Object.entries(stage.$sort);
        data = [...data].sort((a, b) => dir * String(a[field]).localeCompare(String(b[field])));
      } else if ('$skip' in stage) data = data.slice(stage.$skip);else if (stage.$limit) data = data.slice(0, stage.$limit);else if (stage.$count) data = data.length ? [{
        n: data.length
      }] : [];else throw Error();
    }
    return data;
  }
  t.mock.method(B, 'aggregate', async stages => pipeline([...rows.values()], stages));
  return {
    records,
    rows
  };
}
test('required references and unique pair index', async () => {
  await assert.rejects(new B().validate());
  assert.ok(B.schema.indexes().some(([k, o]) => k.userId === 1 && k.schemeId === 1 && o.unique));
});
test('save is idempotent even for simulated duplicate-key race', async t => {
  const {
    rows
  } = fixture(t);
  for (const r of await Promise.all([run(save), run(save)])) assert.equal(r.bookmarked, true);
  assert.equal(B.exists.mock.callCount(), 1);
  assert.equal((await run(save)).bookmarked, true);
  assert.equal(rows.size, 1);
});
test('scoped listing, batch flags and repeated removal ignore supplied owner', async t => {
  const {
    records
  } = fixture(t);
  await run(save);
  await run(save, 2, 9);
  const result = await run(list);
  assert.deepEqual(result.schemes.map(s => s._id), [id(1)]);
  assert.equal(result.schemes[0].verifiedBy, undefined);
  assert.equal(result.schemes[0].bookmarked, true);
  assert.deepEqual((await markBookmarks({
    user: user(8)
  }, records)).map(s => s.bookmarked), [true, false, false]);
  assert.equal(B.find.mock.callCount(), 1);
  await run(remove, 2);
  assert.equal((await run(list, 1, 9)).visibleTotal, 1);
  for (let i = 0; i < 2; i++) assert.equal((await run(remove)).bookmarked, false);
  const empty = await run(list);
  assert.deepEqual(empty.schemes, []);
  assert.equal(empty.visibleTotal, 0);
  assert.equal(empty.hasUnavailable, false);
});
for (const state of ['unverified', 'inactive', 'expired', 'deleted', 'missing']) {
  test('conceals ' + state + ' and retains relationship', async t => {
    const {
      records,
      rows
    } = fixture(t);
    await run(save);
    const original = records[0];
    records[0] = state === 'missing' ? {} : state === 'deleted' ? {
      ...original,
      deletedAt: new Date()
    } : {
      ...original,
      status: state
    };
    assert.equal((await run(save, 1, 9)).code, 404);
    const hidden = await run(list);
    assert.equal(hidden.visibleTotal, 0);
    assert.equal(hidden.pagination.total, 0);
    assert.equal(hidden.hasUnavailable, true);
    assert.deepEqual(hidden.schemes, []);
    assert.equal(rows.size, 1);
    const restricted = records[0];
    records[0] = original;
    assert.equal((await run(list)).visibleTotal, 1);
    records[0] = restricted;
    assert.equal((await run(remove)).bookmarked, false);
    assert.equal(rows.size, 0);
  });
}
test('saved sort, state and substring filters precede page, counts exclude hidden', async t => {
  const {
    records
  } = fixture(t);
  for (const n of [1, 2, 3]) await run(save, n);
  const query = {
    page: '2',
    limit: '1',
    search: 'iXt',
    category: 'other',
    governmentLevel: 'central',
    state: 'IN-TS'
  };
  const r = await run(list, 1, 8, query);
  assert.equal(r.visibleTotal, 3);
  assert.deepEqual(r.pagination, {
    page: 2,
    limit: 1,
    total: 2,
    totalPages: 2
  });
  assert.equal(r.schemes[0]._id, id(1));
  records[1].status = 'inactive';
  const next = await run(list, 1, 8, {
    ...query,
    page: '1'
  });
  assert.equal(next.visibleTotal, 2);
  assert.equal(next.pagination.total, 1);
  assert.equal(next.schemes[0]._id, id(1));
});
test('invalid ids and operator queries rejected', async t => {
  fixture(t);
  for (const handler of [save, remove]) for (const bad of ['bad', {
    $ne: null
  }]) assert.equal((await run(handler, bad)).code, 400);
  for (const query of [{
    search: {
      $ne: ''
    }
  }, {
    userId: id(9)
  }, {
    status: 'inactive'
  }]) assert.equal((await run(list, 1, 8, query)).code, 400);
});
test('all bookmark routes reject missing authentication before dispatch', async () => {
  for (const method of ['GET', 'POST', 'DELETE']) {
    const code = await new Promise((resolve, reject) => router({
      method,
      url: method === 'GET' ? '/bookmarks' : '/' + id(1) + '/bookmark',
      headers: {}
    }, {
      status(n) {
        return {
          json: () => resolve(n)
        };
      }
    }, reject));
    assert.equal(code, 401);
  }
});
