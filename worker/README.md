# Проксі для Steam (Cloudflare Worker)

Steam Web API просить ключ і не пускає сторінку з браузера, тому застосунок ходить у Steam через цей проксі.
Ключ живе лише в секретах Cloudflare, у репозиторій він не потрапляє.

| Запит | Що повертає |
|---|---|
| `GET /owned?profile=<посилання на профіль / SteamID64 / власне ім'я>` | `{ steamId, games: [{ appId, name, playtimeMinutes, lastPlayed }] }`; кеш 5 хв |
| `GET /items?ids=620,1145360,…` (до 100) | `{ items: { [appId]: { genres, deck, uaOfficial, uaAudio, reviewPercent, reviewCount, reviewScore, developers, tagIds } } }`; кеш доби на кожен пакет |

Помилки: `bad_profile` (400), `profile_not_found` (404), `library_private` (403 — у Steam приховані «Деталі ігор»),
`steam_unavailable` (502), `no_key` (500).

## Автоматичне розгортання (зараз так)

Воркер `optigames-proxy` підключено до цього репозиторію через Cloudflare Workers Builds:
після кожного коміту в `main` Cloudflare сам виконує `npx wrangler deploy` у теці `worker/`.
Секрет `STEAM_KEY` при цьому не змінюється.

## Розгортання через панель Cloudflare (без командного рядка)

1. [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Create Worker** → назва `optigames-proxy` → **Deploy**.
2. **Edit code** → замінити весь код вмістом `worker/dist/worker.js` → **Deploy**.
3. **Settings → Variables and Secrets**:
   - `STEAM_KEY` — тип **Secret**, значення — ключ з [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey);
   - `ALLOWED_ORIGINS` — тип **Text**: `https://tavi599.github.io,http://localhost:8765,http://127.0.0.1:8765`.
4. Адресу воркера (`https://optigames-proxy.<твій-піддомен>.workers.dev`) вписати в `PROXY_URL` у `js/config.js`.

## Або через wrangler

```
cd worker
npx wrangler deploy
npx wrangler secret put STEAM_KEY
```

## Перевірка без ключа

`node tools/dev-proxy.mjs` піднімає той самий проксі на `http://localhost:8787` з вигаданими даними Steam.
У застосунку (консоль браузера): `localStorage['ogav.proxy'] = 'http://localhost:8787'`.

Після зміни `worker/*.mjs`: `node tools/bundle-worker.mjs` (тест перевіряє, що `dist/worker.js` свіжий).
