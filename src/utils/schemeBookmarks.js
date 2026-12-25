import { query } from './schemeCatalog.js';
import { outcomeLabels } from './schemeRecommendations.js';

const paths = new Map([['all', ''], ['saved', '/bookmarks'], ['recommended', '/recommendations']]);
export function directoryPath(view, filters) {
  const { sorting, outcome } = filters;
  const allowedSort = /^(name|updatedAt|publishedAt|applicationDeadline) (asc|desc)$/.test(sorting) ||
    (view === 'saved' && /^savedAt (asc|desc)$/.test(sorting));
  const params = new URLSearchParams(query({...filters, sorting: allowedSort ? sorting : undefined}));
  if (view === 'recommended' && typeof outcome === 'string' && Object.hasOwn(outcomeLabels, outcome)) {
    params.set('outcome', outcome);
  }
  return paths.get(view) + '?' + params;
}
const defaultSort = new Map([['all', 'name asc'], ['saved', 'savedAt desc'], ['recommended', '']]);
export const tabFilters = (filters, view) => ({
  ...filters,
  page: 1,
  sorting: defaultSort.get(view),
  outcome: '',
});
export const savedCount = data => Number.isInteger(data?.visibleTotal) && data.visibleTotal >= 0 ? data.visibleTotal : null;
export const currentSession = (token, session, signal) => !!token && token === session && !signal.aborted;
export function confirmation(data, wasSaved) {
  if (data?.success !== true || data.bookmarked !== !wasSaved) throw Error('Bookmark change not confirmed');
  return data.bookmarked ? 'Scheme saved.' : 'Bookmark removed.';
}
