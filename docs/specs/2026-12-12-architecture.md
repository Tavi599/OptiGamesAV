# OptiGames Auto Vault — architecture and stages (2026-12-12)

Full discussion: the planning doc in the project (analysis, questions and answers).

## Decisions

- Static site like MyWatchShelf; no social features, no Firestore.
- Each person has their own list: data on the device, later synced to a hidden app folder on the person's own Google Drive.
- Score: 1–10, step 0.5 (whole score + "+½" button), max 10.
- Statuses: playing / planned / dropped (more after real use).
- Stores: Steam first, Epic later (no public Epic library API → manual add).
- Steam: Steam Web API needs a key and blocks browsers (CORS) → a small proxy on Cloudflare Workers (`worker/`) keeps the key; the person signs in with Steam OpenID or pastes a profile link (SteamID64). Game details must be public in Steam privacy settings.
- Covers: Steam CDN by App ID (`library_600x900.jpg`, fallback `header.jpg`); manual link for other stores.
- Recommendations: new games, by taste profile (genres/tags weighted by score and hours, dropped games count negative), with a "Steam Deck only" switch.
- Deals: games from "planned" and recommendations on sale in the UA region; record low for 2 years and 6 months computed from the IsThereAnyDeal price log (`country=UA`, `since`). SteamDB is not used (no API, scraping forbidden).
- Steam review score from Steam `appreviews`; Steam Deck compatibility from Steam.
- "From russian developers" mark: from the Steam curators the person trusts ("Український Гік", "Sho Po Razraby?", "Sich vol.3") as a hint + manual override; setting to hide such games from recommendations and deals.
- "Ignore": hides a game from recommendations and deals.
- Family library: optional later stage, manual short-lived token (undocumented Steam API).

## Stages

1. Shell and library: manual add, game card, filters and sorting, en/uk, offline, backup file. ← this PR
2. Proxy `worker/` + Steam import (games, hours, genres/tags, covers, reviews, Deck status, official Ukrainian from `supported_languages`).
3. Recommendations + ignore + russian-developer mark.
4. Deals and record prices (IsThereAnyDeal).
5. Google Drive sync; handing the app to other people.
6. (Optional) Steam family library with a manual token.

## Entry format (version 1)

| Key | Type | Notes |
|---|---|---|
| `id` | string | `steam:<appid>` or `custom:<random>` |
| `title` | string | ≤ 200 |
| `source` | `steam` \| `epic` \| `other` | |
| `steamAppId` | number \| null | |
| `status` | `playing` \| `planned` \| `dropped` | |
| `score` | number \| null | 1–10, step 0.5 |
| `genres` | string[] | keys from `GENRE_NAMES` |
| `deckLiked`, `uaOfficial`, `uaFanTranslation` | bool | |
| `uaFanTranslationUrl`, `coverUrl` | string | `safeUrl` |
| `playtimeMinutes`, `lastPlayed` | number | |
| `note` | string | ≤ 4000 |
| `added`, `updated` | ms | |
| `deleted` | true | deletion mark: `{ id, deleted, updated }` |
