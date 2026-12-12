// Lists ("profiles") on one device: each has its own entries and settings.
// The first list keeps the original storage keys, so data saved before
// profiles existed stays where it was and needs no migration. Pure: the
// registry is a plain object that store.js loads and saves.
export const MAIN_ID = 'main';
export const MAX_PROFILES = 20;
const ID_RE = /^p[a-z0-9]{4,20}$/;

export function profileKeys(id) {
  if (id === MAIN_ID) return { entries: 'ogav.entries.v1', settings: 'ogav.settings.v1', playlog: 'ogav.playlog.v1' };
  return { entries: `ogav.p.${id}.entries.v1`, settings: `ogav.p.${id}.settings.v1`, playlog: `ogav.p.${id}.playlog.v1` };
}

const cleanName = name => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

export function sanitizeProfiles(raw) {
  const list = [];
  const seen = new Set();
  for (const p of Array.isArray(raw?.list) ? raw.list : []) {
    const id = p?.id === MAIN_ID || ID_RE.test(p?.id ?? '') ? p.id : null;
    if (!id || seen.has(id) || list.length >= MAX_PROFILES) continue;
    seen.add(id);
    list.push({ id, name: cleanName(p.name) });
  }
  if (!seen.has(MAIN_ID)) list.unshift({ id: MAIN_ID, name: '' });
  const active = seen.has(raw?.active) || raw?.active === MAIN_ID ? raw.active : MAIN_ID;
  return { active, list };
}

export function newProfileId(rand = Math.random) {
  return 'p' + Math.floor(rand() * 36 ** 8).toString(36).padStart(8, '0');
}

export function addProfile(reg, name, id = newProfileId()) {
  if (reg.list.length >= MAX_PROFILES || reg.list.some(p => p.id === id)) return reg;
  return { ...reg, list: [...reg.list, { id, name: cleanName(name) }] };
}

export function renameProfile(reg, id, name) {
  return { ...reg, list: reg.list.map(p => (p.id === id ? { ...p, name: cleanName(name) } : p)) };
}

// The first list cannot be removed; removing the active one switches to it.
export function removeProfile(reg, id) {
  if (id === MAIN_ID) return reg;
  return { active: reg.active === id ? MAIN_ID : reg.active, list: reg.list.filter(p => p.id !== id) };
}

export function setActive(reg, id) {
  return reg.list.some(p => p.id === id) ? { ...reg, active: id } : reg;
}
