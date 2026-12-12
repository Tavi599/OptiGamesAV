// Data format constants: one copy for the page and the tests.
// Keys here are DATA: they are stored in entries on every device and in
// backups. Labels can change (i18n.js), keys must not — renaming one means a
// migration in logic.js (bump SCHEMA_VERSION, add a step to MIGRATIONS).
import { GENRE_NAMES } from './i18n.js';

export const SCHEMA_VERSION = 1;

// Order = order of the chips in the game card and in the status filter.
export const STATUSES = ['playing', 'planned', 'dropped'];
export const SOURCES = ['steam', 'epic', 'other'];
export const MARKS = ['deckLiked', 'uaOfficial', 'uaFanTranslation'];
export const GENRES = Object.keys(GENRE_NAMES);

export const SCORE_MIN = 1;
export const SCORE_MAX = 10;
export const SCORE_STEP = 0.5;

export const LIMITS = { title: 200, note: 4000, url: 2000, genres: 12 };
