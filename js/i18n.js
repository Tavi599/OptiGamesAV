// Interface languages. Every key is a pair [English, Ukrainian]; English is
// the base language. This module knows nothing about the DOM, so tests use it too.
export const LANGS = [['en', 'English'], ['uk', 'Українська']];
let current = 0;
export const setLang = lang => { current = lang === 'uk' ? 1 : 0; };
export const getLang = () => LANGS[current][0];
// First visit: Ukrainian only for a Ukrainian browser, English otherwise.
export const defaultLang = nav => (String(nav || '').toLowerCase().startsWith('uk') ? 'uk' : 'en');

export const DICT = {
  brand: ['OptiGames Auto Vault', 'OptiGames Auto Vault'],
  'brand.short': ['OptiGames', 'OptiGames'],
  skip: ['Skip to content', 'До вмісту'],
  'nav.library': ['Library', 'Бібліотека'],
  'nav.recommendations': ['For you', 'Рекомендації'],
  'nav.deals': ['Deals', 'Знижки'],
  'nav.priority': ['Play next', 'Пріоритет'],
  'nav.collections': ['Collections', 'Добірки'],
  'nav.soon': ['coming soon', 'скоро'],
  menu: ['Menu', 'Меню'],
  language: ['Language / Мова', 'Language / Мова'],
  'menu.export': ['Download backup', 'Завантажити резервну копію'],
  'menu.import': ['Restore from backup…', 'Відновити з копії…'],
  'menu.imported': ['Restored: {n}', 'Відновлено: {n}'],
  'menu.import.bad': ['This file is not a backup of this app', 'Цей файл не є резервною копією застосунку'],

  add: ['Add game', 'Додати гру'],
  'add.first': ['Add your first game', 'Додати першу гру'],
  close: ['Close', 'Закрити'], done: ['Done', 'Готово'], cancel: ['Cancel', 'Скасувати'],
  remove: ['Delete', 'Видалити'], undo: ['Undo', 'Повернути'],
  removed: ['“{title}” deleted', '«{title}» видалено'],
  save: ['Save', 'Зберегти'],

  'lib.count': ['{n} games', 'Ігор: {n}'],
  'lib.empty': ['Your library is empty. Add a game by its name or a Steam store link.', 'Бібліотека порожня. Додай гру за назвою або посиланням на сторінку в Steam.'],
  'lib.nothing': ['Nothing matches these filters', 'За цими фільтрами нічого немає'],
  'lib.reset': ['Reset filters', 'Скинути фільтри'],
  search: ['Search: title, genre, note', 'Пошук: назва, жанр, нотатка'],
  sort: ['Sort', 'Сортування'],
  'sort.dir': ['Reverse order', 'Зворотний порядок'],
  'sort.title': ['Title', 'Назва'],
  'sort.score': ['My score', 'Моя оцінка'],
  'sort.playtime': ['Hours played', 'Наіграні години'],
  'sort.lastPlayed': ['Last played', 'Остання гра'],
  'sort.added': ['Date added', 'Дата додавання'],
  'sort.updated': ['Recently changed', 'Нещодавно змінені'],
  'sort.status': ['Status', 'Статус'],
  'sort.review': ['Steam reviews', 'Відгуки Steam'],
  'filter.status.all': ['All', 'Усі'],
  'favorite': ['Favorites', 'Обране'],
  'card.favorite.add': ['Add to favorites', 'Додати в обране'],
  'card.favorite.on': ['In favorites', 'В обраному'],
  'prio.add': ['Play next', 'У пріоритет'],
  'prio.in': ['Play next: #{n}', 'У пріоритеті: №{n}'],
  'prio.title': ['Play next', 'Пріоритет'],
  'prio.hint': ['Your own queue of what to play next. Add games from the game card; change the order with the arrows.', 'Твоя черга: у що зіграти далі. Додавай ігри з картки гри («У пріоритет»), порядок міняй стрілками.'],
  'prio.empty': ['The queue is empty. Open a game and press “Play next”.', 'Черга порожня. Відкрий гру й натисни «У пріоритет».'],
  'prio.up': ['Move up', 'Вище'],
  'prio.down': ['Move down', 'Нижче'],
  'prio.top': ['Move to the top', 'На перше місце'],
  'prio.remove': ['Remove from the queue', 'Прибрати з черги'],
  'col.title': ['Collections', 'Добірки'],
  'col.hint': ['A collection is a saved set of library filters: genre, marks, status, favorites. New games that fit appear in it by themselves.', 'Добірка — це збережений набір фільтрів бібліотеки: жанри, позначки, статус, обране. Нові ігри, що підходять, потрапляють у неї самі.'],
  'col.empty': ['No collections yet. In the library, pick filters and press “Save as collection”.', 'Добірок ще немає. У бібліотеці вибери фільтри й натисни «Зберегти як добірку».'],
  'col.save': ['Save as collection', 'Зберегти як добірку'],
  'col.name': ['Collection name', 'Назва добірки'],
  'col.name.ph': ['e.g. Co-op for the weekend', 'Напр., Кооператив на вихідні'],
  'col.create': ['Save', 'Зберегти'],
  'col.active': ['Collection: {name}', 'Добірка: {name}'],
  'col.close': ['Back to the whole library', 'Уся бібліотека'],
  'col.delete': ['Delete collection', 'Видалити добірку'],
  'col.deleted': ['Collection “{name}” deleted', 'Добірку «{name}» видалено'],
  'col.saved': ['Collection “{name}” saved', 'Добірку «{name}» збережено'],
  'col.filters': ['Filters', 'Фільтри'],
  'col.all': ['All games', 'Усі ігри'],
  'filter.genres': ['Genres', 'Жанри'],
  'filter.genres.any': ['Any genre', 'Будь-який жанр'],
  'filter.marks': ['Marks', 'Позначки'],
  'filter.source': ['Store', 'Магазин'],
  'filter.source.any': ['Any store', 'Будь-який магазин'],

  // statuses
  'status.playing': ['Playing', 'Граю'],
  'status.planned': ['Planned', 'Планую'],
  'status.considering': ['Considering', 'На розгляді'],
  'status.dropped': ['Dropped', 'Покинуто'],
  // marks
  'mark.deckLiked': ['Liked on Steam Deck', 'Сподобалось на Steam Deck'],
  'mark.deckLiked.short': ['Deck', 'Deck'],
  'mark.uaOfficial': ['Official Ukrainian', 'Є офіційна українська'],
  'mark.uaOfficial.short': ['UA', 'UA'],
  'mark.uaFanTranslation': ['Fan Ukrainian translation', 'Є українізатор'],
  'mark.uaFanTranslation.short': ['UA fan', 'Укр.'],
  // stores
  'source.steam': ['Steam', 'Steam'],
  'source.epic': ['Epic Games', 'Epic Games'],
  'source.other': ['Other', 'Інше'],

  // game card
  'card.title': ['Title', 'Назва'],
  'card.title.ph': ['Game title', 'Назва гри'],
  'card.source': ['Store', 'Магазин'],
  'card.steam': ['Steam link or App ID', 'Посилання на Steam або App ID'],
  'card.steam.ph': ['store.steampowered.com/app/620/… or 620', 'store.steampowered.com/app/620/… або 620'],
  'card.steam.bad': ['Could not find an App ID in this link', 'У цьому посиланні немає App ID'],
  'card.cover': ['Cover image link', 'Посилання на обкладинку'],
  'card.cover.ph': ['https://… (for games outside Steam)', 'https://… (для ігор не зі Steam)'],
  'card.status': ['Status', 'Статус'],
  'card.score': ['My score', 'Моя оцінка'],
  'card.score.half': ['+½', '+½'],
  'card.score.half.aria': ['Add half a point', 'Додати пів бала'],
  'card.score.clear': ['No score', 'Без оцінки'],
  'card.marks': ['Marks', 'Позначки'],
  'card.genres': ['Genres', 'Жанри'],
  'card.fanUrl': ['Link to the fan translation', 'Посилання на українізатор'],
  'card.hours': ['Hours played', 'Наіграно годин'],
  'card.note': ['Note', 'Нотатка'],
  'card.note.ph': ['Anything you want to remember', 'Що хочеш запамʼятати'],
  'card.openSteam': ['Steam page', 'Сторінка в Steam'],
  'card.needTitle': ['Enter a title', 'Вкажи назву'],
  'card.new': ['New game', 'Нова гра'],
  'card.exists': ['This game is already in your library', 'Ця гра вже є в бібліотеці'],
  h: ['h', 'год'],
  'card.steamInfo': ['From Steam', 'Зі Steam'],
  'card.reviews': ['Reviews: {label}, {percent}% of {count}', 'Відгуки: {label}, {percent}% з {count}'],
  'card.statusAuto': ['Set automatically from your Steam activity — pick one to set it yourself', 'Визначено автоматично за активністю в Steam — обери сам, і він більше не змінюватиметься'],
  'card.uaAudio': ['Ukrainian voice-over', 'Українська озвучка'],
  'card.developers': ['Developer', 'Розробник'],
  'deck.0': ['Steam Deck: unknown', 'Steam Deck: не перевірено'],
  'deck.1': ['Steam Deck: unsupported', 'Steam Deck: не підтримується'],
  'deck.2': ['Steam Deck: playable', 'Steam Deck: можна грати'],
  'deck.3': ['Steam Deck: verified', 'Steam Deck: перевірено'],
  'deck.short.2': ['Playable', 'Можна'],
  'deck.short.3': ['Verified', 'Перевірено'],
  // Steam review score words, index = Steam review_score 1..9
  'review.1': ['Overwhelmingly Negative', 'Надзвичайно негативні'], 'review.2': ['Very Negative', 'Дуже негативні'],
  'review.3': ['Negative', 'Негативні'], 'review.4': ['Mostly Negative', 'Переважно негативні'],
  'review.5': ['Mixed', 'Змішані'], 'review.6': ['Mostly Positive', 'Переважно позитивні'],
  'review.7': ['Positive', 'Позитивні'], 'review.8': ['Very Positive', 'Дуже позитивні'],
  'review.9': ['Overwhelmingly Positive', 'Надзвичайно позитивні'],

  // Steam connection (menu)
  'steam.title': ['Steam library', 'Бібліотека Steam'],
  'steam.profile': ['Steam profile link', 'Посилання на профіль Steam'],
  'steam.profile.ph': ['steamcommunity.com/profiles/… or /id/…', 'steamcommunity.com/profiles/… або /id/…'],
  'steam.connect': ['Connect', 'Підключити'],
  'steam.disconnect': ['Disconnect', 'Відключити'],
  'steam.syncNow': ['Sync now', 'Звірити зараз'],
  'steam.syncing': ['Syncing with Steam…', 'Звіряю зі Steam…'],
  'steam.synced': ['Synced {time}', 'Звірено {time}'],
  'steam.result': ['Steam: {added} new, {updated} updated', 'Steam: нових {added}, оновлено {updated}'],
  'steam.noProxy': ['The Steam connection is not set up yet (proxy address is empty).', 'Зʼєднання зі Steam ще не налаштоване (немає адреси проксі).'],
  'steam.err.bad_profile': ['This does not look like a Steam profile link', 'Це не схоже на посилання на профіль Steam'],
  'steam.err.profile_not_found': ['Steam profile not found', 'Профіль Steam не знайдено'],
  'steam.err.library_private': ['Your game details are private in Steam: Profile → Edit Profile → Privacy Settings → Game details: Public', 'У Steam приховані деталі ігор: Профіль → Редагувати профіль → Налаштування приватності → Деталі ігор: Публічно'],
  'steam.err.other': ['Steam is not answering right now — will try again later', 'Steam зараз не відповідає — спробую пізніше'],
  'steam.hint': ['The library syncs by itself when the app opens and every 15 minutes. Your scores, statuses and notes are never overwritten.', 'Бібліотека звіряється сама при відкритті й кожні 15 хвилин. Твої оцінки, статуси й нотатки ніколи не перезаписуються.'],

  // score words, index = whole score
  'score.1': ['appalling', 'жахливо'], 'score.2': ['horrible', 'дуже погано'], 'score.3': ['very bad', 'погано'],
  'score.4': ['bad', 'слабко'], 'score.5': ['average', 'посередньо'], 'score.6': ['fine', 'непогано'],
  'score.7': ['good', 'добре'], 'score.8': ['very good', 'дуже добре'], 'score.9': ['great', 'чудово'],
  'score.10': ['masterpiece', 'шедевр'],
};

// Genre keys are data (stored in entries); only their labels are translated.
export const GENRE_NAMES = {
  action: ['Action', 'Екшн'], adventure: ['Adventure', 'Пригоди'], rpg: ['RPG', 'RPG'],
  strategy: ['Strategy', 'Стратегія'], simulation: ['Simulation', 'Симулятор'], puzzle: ['Puzzle', 'Головоломка'],
  platformer: ['Platformer', 'Платформер'], shooter: ['Shooter', 'Шутер'], racing: ['Racing', 'Перегони'],
  sports: ['Sports', 'Спорт'], fighting: ['Fighting', 'Файтинг'], horror: ['Horror', 'Жахи'],
  survival: ['Survival', 'Виживання'], roguelike: ['Roguelike', 'Рогалик'], metroidvania: ['Metroidvania', 'Метроїдванія'],
  stealth: ['Stealth', 'Стелс'], sandbox: ['Sandbox', 'Пісочниця'], openWorld: ['Open world', 'Відкритий світ'],
  story: ['Story rich', 'Сюжетна'], visualNovel: ['Visual novel', 'Візуальна новела'], cardGame: ['Card game', 'Карткова'],
  cityBuilder: ['City builder', 'Містобудування'], tactics: ['Tactics', 'Тактика'], coop: ['Co-op', 'Кооператив'],
  multiplayer: ['Multiplayer', 'Мультиплеєр'], casual: ['Casual', 'Казуальна'], indie: ['Indie', 'Інді'],
};

export const genreName = key => (GENRE_NAMES[key] ? GENRE_NAMES[key][current] : String(key));

// t('lib.count', { n: 5 }) → "5 games"
export function t(key, vars) {
  const pair = DICT[key];
  let s = pair ? pair[current] : key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}
