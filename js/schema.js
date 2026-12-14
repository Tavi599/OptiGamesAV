// Data format constants: one copy for the page and the tests.
// Keys here are DATA: they are stored in entries on every device and in
// backups. Labels can change (i18n.js), keys must not — renaming one means a
// migration in logic.js (bump SCHEMA_VERSION, add a step to MIGRATIONS).
import { GENRE_NAMES } from './i18n.js';

// v2: status "considering", statusAuto, Steam store data (steam, metaAt).
// v3: favorite (a flag next to the status, not one of the statuses).
// v4: priority (place in the "play next" queue, 0 = not in it); backups carry collections.
// v5: family (a game from the Steam family library, shown apart from own games).
// v6: ruMark (the person's word on "Russian developers": '', 'yes', 'no'); cloud file carries the ignore list.
// v7: epicApp (Epic Games app name: the game is in the person's Epic library, imported from a file).
// v8: steamLookupAt (when an Epic game was last looked up in the Steam store by title).
// v9: status "completed" (set only by the person, never by Steam auto-status).
// v10: uaFanYes (several found fan translations can be marked, not only one).
// v11: epicReleased (release date from the Epic library file, for games Steam has no date for).
// v12: collections can be hand-made lists (`ids`: games picked one by one).
export const SCHEMA_VERSION = 12;

// Order = order of the chips in the game card and in the status filter.
export const STATUSES = ['playing', 'planned', 'considering', 'completed', 'dropped'];
export const SOURCES = ['steam', 'epic', 'other'];
export const MARKS = ['deckLiked', 'uaOfficial', 'uaFanTranslation'];
export const GENRES = Object.keys(GENRE_NAMES);

export const SCORE_MIN = 1;
export const SCORE_MAX = 10;
export const SCORE_STEP = 0.5;

export const LIMITS = { title: 200, note: 4000, url: 2000, genres: 12 };

// Steam Deck compatibility as Steam reports it.
// Family library in the list: hidden (default), together with own games, or alone.
// (old view key `family`, still read from saved views and collections)
export const FAMILY_VIEWS = ['hide', 'with', 'only'];
// Shelves of the library: switches above the list, any mix of them. A game can
// sit on two (bought on Steam and on Epic). Family = Steam family library.
export const SHELVES = ['steam', 'epic', 'other', 'family'];
export const DEFAULT_SHELVES = ['steam', 'other'];

export const DECK = { unknown: 0, unsupported: 1, playable: 2, verified: 3 };
