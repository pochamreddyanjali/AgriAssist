import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from './schemeCatalog.js';
import { directoryPath, tabFilters, savedCount, currentSession, confirmation } from './schemeBookmarks.js';
test('tab switches preserve filters, reset page and use supported sorts', () => {
  const f = tabFilters({
    ...defaults,
    search: 'a&b',
    page: 3
  }, 'saved');
  assert.equal(directoryPath('saved', f), '/bookmarks?page=1&limit=12&sort=savedAt&order=desc&search=a%26b');
  assert.equal(directoryPath('all', tabFilters(f, 'all')), '?page=1&limit=12&sort=name&order=asc&search=a%26b');
});
test('confirmed save and removal only', () => {
  assert.equal(confirmation({
    success: true,
    bookmarked: true
  }, false), 'Scheme saved.');
  assert.equal(confirmation({
    success: true,
    bookmarked: false
  }, true), 'Bookmark removed.');
  for (const data of [undefined, {
    success: false,
    bookmarked: true
  }, {
    success: true,
    bookmarked: false
  }]) assert.throws(() => confirmation(data, false));
});
test('count follows refreshed visible total independently of page', () => {
  for (const visibleTotal of [12, 13, 0]) assert.equal(savedCount({
    visibleTotal,
    schemes: []
  }), visibleTotal);
  assert.equal(savedCount(undefined), null);
});
test('discard results after logout, switch or cancellation', () => {
  assert.ok(currentSession('a', 'a', {}));
  for (const next of [null, 'b']) assert.equal(currentSession('a', next, {}), false);
  assert.equal(currentSession('a', 'a', {
    aborted: true
  }), false);
});
