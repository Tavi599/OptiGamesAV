// "Game by Russian developers" flag and the "Ignore" list. Pure: no DOM, no
// network, no storage (store.js keeps the data, steam.js fetches it).
// Covered by tests/ru.test.mjs.
//
// For other pages (recommendations, deals) — everything works on a Steam App ID,
// so games that are not in the library are covered too:
//   isRuDev(appId, { entry, ruIndex })                 → boolean
//   ruSources(appId, ruIndex)                          → [{ curator, text }]
//   isIgnored(appId, ignored)                          → boolean
//   hiddenFromOffers(appId, { entry, ruIndex, ignored, hideRu }) → boolean
// The store wraps them for the current list: store.isRuDev(appId),
// store.isIgnored(appId), store.hiddenFromOffers(appId).

// Steam curators the person trusts (2026-12-12): a "not recommended" review
// from any of them flags the game. Same ids as RU_CURATORS in worker/steam-core.mjs.
export const RU_CURATORS = [
  { id: 43029389, name: 'Український Гік' },
  { id: 44983949, name: 'Sho Po Razraby?' },
  { id: 45525669, name: 'Sich vol.3' },
];
export const curatorUrl = id => `https://store.steampowered.com/curator/${id}/`;

// Manual mark on a library entry: '' = follow the curators, 'yes' / 'no' = the person's word.
export const RU_MARKS = ['', 'yes', 'no'];

// Proxy answers (one per curator, in RU_CURATORS order: { [appId]: text } or
// null when it failed) → a compact index kept on the device:
//   { at, texts: [unique texts], apps: { [appId]: [[curatorIndex, textIndex], …] } }
// Returns null when any curator is missing, so a half list never replaces a whole one.
export function buildRuIndex(answers, now) {
  if (!Array.isArray(answers) || answers.length !== RU_CURATORS.length || answers.some(a => !a || typeof a !== 'object')) return null;
  const texts = [], textAt = new Map(), apps = {};
  answers.forEach((map, ci) => {
    for (const [key, raw] of Object.entries(map)) {
      const appId = Number(key);
      if (!Number.isInteger(appId) || appId <= 0) continue;
      const text = String(raw ?? '').trim().slice(0, 300);
      if (!textAt.has(text)) { textAt.set(text, texts.length); texts.push(text); }
      (apps[appId] ||= []).push([ci, textAt.get(text)]);
    }
  });
  return { at: now, texts, apps };
}

// Anything read back from storage: a broken index counts as none.
export function sanitizeRuIndex(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.texts) || !raw.apps || typeof raw.apps !== 'object') return null;
  return { at: Number(raw.at) || 0, texts: raw.texts.map(String), apps: raw.apps };
}

// Which curators flag the game, and what they wrote.
export function ruSources(appId, ruIndex) {
  const list = ruIndex?.apps?.[appId];
  if (!Array.isArray(list)) return [];
  return list
    .filter(p => Array.isArray(p) && RU_CURATORS[p[0]])
    .map(([ci, ti]) => ({ curator: RU_CURATORS[ci], text: ruIndex.texts[ti] || '' }));
}

// The person's mark wins; otherwise any trusted curator's warning.
export function isRuDev(appId, { entry = null, ruIndex = null } = {}) {
  if (entry?.ruMark === 'yes') return true;
  if (entry?.ruMark === 'no') return false;
  return Boolean(appId) && ruSources(appId, ruIndex).length > 0;
}

// Ignore list: { [appId]: { title, at, off? } }. `off` marks a game taken off
// the list, so the removal reaches other devices too (newer `at` wins).
export const isIgnored = (appId, ignored) => Boolean(appId && ignored?.[appId] && !ignored[appId].off);

export function setIgnored(ignored, appId, title, on, now) {
  if (!Number.isInteger(appId) || appId <= 0) return ignored || {};
  return { ...(ignored || {}), [appId]: on ? { title: String(title || '').slice(0, 200), at: now } : { title: String(title || ignored?.[appId]?.title || '').slice(0, 200), at: now, off: true } };
}

export function sanitizeIgnored(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, v] of Object.entries(raw)) {
    const appId = Number(key);
    if (!Number.isInteger(appId) || appId <= 0 || !v || typeof v !== 'object') continue;
    out[appId] = { title: String(v.title || '').slice(0, 200), at: Number(v.at) || 0, ...(v.off ? { off: true } : {}) };
  }
  return out;
}

// Two copies of the list (device and Google Drive): per game the newer change wins, tie → incoming.
export function mergeIgnored(local, incoming) {
  const out = { ...sanitizeIgnored(local) };
  for (const [id, v] of Object.entries(sanitizeIgnored(incoming))) {
    if (!out[id] || v.at >= out[id].at) out[id] = v;
  }
  return out;
}

// Games on the ignore list, newest first: [{ appId, title, at }].
export const ignoredList = ignored => Object.entries(ignored || {})
  .filter(([, v]) => !v.off)
  .map(([id, v]) => ({ appId: Number(id), title: v.title, at: v.at }))
  .sort((a, b) => b.at - a.at);

// The ignore screen's search: by title (any letter case) or by exact Steam App ID.
export function filterIgnored(list, query) {
  const q = String(query || '').trim().toLocaleLowerCase();
  if (!q) return list;
  return list.filter(g => String(g.title || '').toLocaleLowerCase().includes(q) || String(g.appId) === q);
}

// Recommendations and deals skip ignored games and, when the setting is on
// (hideRu, default on), games by Russian developers.
export function hiddenFromOffers(appId, { entry = null, ruIndex = null, ignored = null, hideRu = true } = {}) {
  if (isIgnored(appId, ignored)) return true;
  return hideRu !== false && isRuDev(appId, { entry, ruIndex });
}
