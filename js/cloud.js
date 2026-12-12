// Pure rules for the copy of a list kept in the person's Google Drive.
// The file is a backup (makeBackup) plus a few list settings; merging uses
// the same rule as restore (mergeEntry: newer `updated` wins, tie → incoming).
import { mergeEntry, makeBackup, readBackup } from './logic.js';

export const CLOUD_FILE = 'optigames-list.json';
// List settings that follow the list to another device.
export const CLOUD_SETTINGS = ['steamProfile'];

export function makeCloud(entries, collections, settings, now = Date.now()) {
  const shared = {};
  for (const k of CLOUD_SETTINGS) if (settings?.[k]) shared[k] = String(settings[k]);
  return { ...makeBackup(entries, now, collections), settings: shared };
}

// → { entries, collections, settings } or null when it is not our file.
export function readCloud(data) {
  const entries = readBackup(data);
  if (!entries) return null;
  const settings = {};
  for (const k of CLOUD_SETTINGS) if (typeof data.settings?.[k] === 'string') settings[k] = data.settings[k].slice(0, 200);
  return { entries, collections: Array.isArray(data.collections) ? data.collections : [], settings };
}

// True when the device has something the Drive copy lacks (so it should be
// uploaded): an entry Drive does not have, or a newer one, or a collection.
export function needsUpload(localEntries, remoteEntries, localCollections = [], remoteCollections = []) {
  const remote = new Map(remoteEntries.map(e => [e.id, e]));
  for (const e of localEntries) {
    const r = remote.get(e.id);
    if (!r) return true;
    if (mergeEntry(r, e) === r) continue;           // Drive copy wins
    if (JSON.stringify(r) !== JSON.stringify(e)) return true;
  }
  const rc = new Set(remoteCollections.map(c => c?.id));
  return localCollections.some(c => !rc.has(c.id)) || localCollections.length !== remoteCollections.length;
}
