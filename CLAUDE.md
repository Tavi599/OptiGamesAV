# OptiGames Auto Vault — rules for working on the code

Personal game library: scores, statuses, genres, marks, sorting and filters; later Steam import,
recommendations and deals. What it is and how to use it — `README.md`; the plan — `docs/specs/`.

- Repository: https://github.com/Tavi599/OptiGamesAV (branch `main`), local folder `F:\My Projects\OptiGamesAV`.
- Architecture follows MyWatchShelf (Ledron-mf-dude/MyWatchShelf): static site, ES modules in `js/`, no build, no npm dependencies, GitHub Pages, data in `localStorage`.

## Language

- All code, file names, schema keys, ids, CSS classes and code comments — English.
- User-facing texts — both languages in `js/i18n.js`, every key is a pair `[English, Ukrainian]`. Add new texts in both languages; `tests/i18n.test.mjs` checks it.
- The person writes in Ukrainian; README, commit messages and PR descriptions are in Ukrainian.

## Layers

- `schema.js`, `logic.js`, `filters.js`, `lists.js`, `profiles.js`, `cloud.js`, `steamsync.js`, `recs.js`, `epic.js`, `genres.js`, `taste.js`, `viewurl.js`, `i18n.js` and `worker/steam-core.mjs` are pure: no DOM, no network, no storage. They are covered by `tests/`.
- `store.js` is the only place that touches `localStorage`. It emits `onChange`; it draws nothing.
- `ui.js`, `views.js`, `pages.js`, `panel.js`, `app.js` draw the page (routes: `#` library, `#priority`, `#collections`, `#stats`, `#recs`) and call `store`.
- A new sort or filter is one object in `filters.js` (`SORTS`) plus its label in `i18n.js`.

## Data: what must not break

- Entry keys (`status`, `score`, `deckLiked`, `uaOfficial`, `uaFanTranslation`, …), status/source/mark/genre keys and `localStorage` keys (`ogav.*`) are data stored on devices and in backups. Labels may change, keys may not.
- Changing the format = bump `SCHEMA_VERSION` in `schema.js` and add a migration.
- Everything going into `href`/`src` passes `safeUrl()`; everything put into HTML passes `esc()`.
- Score: 1–10 in steps of 0.5, never above 10 (`clampScore`).
- Google Drive sync (`gdrive.js`): one file `optigames-list.json` in the account's appDataFolder (scope `drive.appdata`), format = backup + `settings.steamProfile` (`cloud.js`). Merge = `mergeEntry`. `GOOGLE_CLIENT_ID` in `config.js` is public. The access token (~1 h) sits in the list's settings; never sync `familyToken` or `googleToken`.
- Lists on one device: registry `ogav.profiles.v1`; list `main` uses the original keys `ogav.entries.v1`/`ogav.settings.v1`, any other list `ogav.p.<id>.entries.v1`/`.settings.v1` (`profiles.js`). Switching a list reloads the page.
- Deleted entries stay as `{ id, deleted, updated }` marks; merge rule: newer `updated` wins, tie → incoming; Steam fields (`steam`, `playtimeMinutes`, `lastPlayed`, `metaAt`) come from the copy with the newer `metaAt`. Games added by Steam sync or the Epic import get `updated: 0`, so any edit by the person wins over a fresh import on another device; `epicApp` (owned on Epic) survives a merge from either copy.

## Before committing

```
for f in js/*.js sw.js worker/*.mjs; do node --check "$f"; done
npm test
```

After changing any site file, bump `CACHE` in `sw.js` and add new files to `SHELL`.

## Steam sync

- Data from Steam goes through `store.applySteam()`: it never bumps `updated` (only `metaAt`), never overwrites score, status set by hand (`statusAuto: false`), marks, notes or non-empty genres, and never brings back a deleted game.
- Auto-status rules live in `steamsync.js` (`autoStatus`) and are the person's decision; change them only when asked.
- After changing `worker/*.mjs`, run `node tools/bundle-worker.mjs`. The proxy deploys itself: Cloudflare Workers Builds runs `npx wrangler deploy` in `worker/` on every push to `main`.
- Free Workers plan: at most 50 subrequests per request, and every `cache.match`/`cache.put` counts. Keep per-request subrequests constant, not per game.

## External data

- Steam Web API needs a key and blocks browsers (CORS): it goes through a proxy (`worker/`, Cloudflare Workers), the key lives only in the proxy's secrets.
- SteamDB is not used: no public API, scraping is forbidden by its FAQ. Prices/history come from the Steam store and IsThereAnyDeal.
