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
  'filter.status.all': ['All', 'Усі'],
  'filter.genres': ['Genres', 'Жанри'],
  'filter.genres.any': ['Any genre', 'Будь-який жанр'],
  'filter.marks': ['Marks', 'Позначки'],
  'filter.source': ['Store', 'Магазин'],
  'filter.source.any': ['Any store', 'Будь-який магазин'],

  // statuses
  'status.playing': ['Playing', 'Граю'],
  'status.planned': ['Planned', 'Планую'],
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
