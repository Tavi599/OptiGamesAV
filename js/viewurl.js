// The library view in the page address (#?status=planned&decks=verified…), so a
// view can be bookmarked or sent as a link. Pure: no DOM. Covered by tests/viewurl.test.mjs.
// Only what differs from the default goes in; reading back trusts nothing in the link.
import { DEFAULT_VIEW, sanitizeRanges, SORTS, PICKS } from './filters.js';
import { sanitizeCollection } from './lists.js';
import { DEFAULT_SHELVES, STATUSES } from './schema.js';

const LISTS = ['genres', 'marks', 'shelves', 'scores', 'hours', 'decks', 'uas', 'years', 'pop'];
const TEXTS = ['q', 'status', 'source', 'deck', 'ua', 'pick', 'sort'];
const NUMS = ['minReview', 'dir', 'added'];
const FLAGS = ['favorite', 'both'];

export function viewToQuery(view) {
  const v = { ...DEFAULT_VIEW, shelves: [...DEFAULT_SHELVES], ...view };
  const p = new URLSearchParams();
  for (const k of TEXTS) if (v[k] && v[k] !== DEFAULT_VIEW[k]) p.set(k, String(v[k]).slice(0, 200));
  for (const k of NUMS) if (Number(v[k]) !== Number(DEFAULT_VIEW[k] ?? 0)) p.set(k, String(Number(v[k])));
  for (const k of FLAGS) if (v[k] === true) p.set(k, '1');
  for (const k of LISTS) {
    const list = Array.isArray(v[k]) ? v[k] : [];
    if (k === 'shelves' ? list.join() !== DEFAULT_SHELVES.join() : list.length) p.set(k, list.join(','));
  }
  const ranges = sanitizeRanges(v.ranges);
  const r = Object.entries(ranges).map(([k, [a, b]]) => `${k}:${a ?? ''}:${b ?? ''}`).join(',');
  if (r) p.set('ranges', r);
  return p.toString();
}

// → a full, checked view (unknown keys and values dropped), or null for an empty query.
export function queryToView(query) {
  const p = new URLSearchParams(String(query || '').replace(/^[#?]+/, ''));
  if (![...p.keys()].length) return null;
  const raw = {};
  for (const k of TEXTS) if (p.has(k)) raw[k] = p.get(k);
  for (const k of NUMS) if (p.has(k)) raw[k] = Number(p.get(k));
  for (const k of FLAGS) if (p.has(k)) raw[k] = p.get(k) === '1';
  for (const k of LISTS) if (p.has(k)) raw[k] = p.get(k).split(',').filter(Boolean);
  if (p.has('ranges')) {
    raw.ranges = {};
    for (const part of p.get('ranges').split(',')) {
      const [k, a, b] = part.split(':');
      raw.ranges[k] = [a === '' || a === undefined ? null : Number(a), b === '' || b === undefined ? null : Number(b)];
    }
  }
  // The same checks as a saved collection (keys, types, known options).
  const c = sanitizeCollection({ id: 'clink0', name: 'link', view: raw });
  if (!c) return null;
  const v = { ...DEFAULT_VIEW, ...c.view, pickMore: 0 };
  if (v.status !== 'all' && !STATUSES.includes(v.status)) v.status = 'all';
  if (!SORTS.some(x => x.id === v.sort)) { v.sort = DEFAULT_VIEW.sort; v.dir = DEFAULT_VIEW.dir; }
  if (v.pick !== 'all' && v.pick !== 'taste' && !PICKS.includes(v.pick)) v.pick = 'all';
  return v;
}
