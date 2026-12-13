// Genres in groups, and which Steam store tags mean which genre. Pure.
// A game counts as a genre if the person picked it (entry.genres) or one of
// its strongest Steam tags (entry.steam.tagIds) maps to it, so new genres
// work on games imported before they existed. Tag ids: Steam's tag list
// (store.steampowered.com/tagdata/populartags).
import { GENRES } from './schema.js';

// Order = order in the genre filter and in the game card.
export const GENRE_GROUPS = [
  { id: 'main', keys: ['action', 'adventure', 'rpg', 'strategy', 'simulation', 'shooter', 'platformer', 'puzzle', 'horror', 'racing', 'sports', 'fighting', 'arcade', 'casual'] },
  { id: 'kind', keys: ['roguelike', 'soulslike', 'metroidvania', 'hackSlash', 'stealth', 'survival', 'tactics', 'turnBased', 'cityBuilder', 'management', 'towerDefense', 'cardGame', 'boardGame', 'rhythm'] },
  { id: 'world', keys: ['openWorld', 'sandbox', 'exploration', 'crafting', 'baseBuilding', 'story', 'choices', 'visualNovel', 'pointClick', 'mystery', 'walkingSim'] },
  { id: 'setting', keys: ['fantasy', 'sciFi', 'space', 'postApocalyptic', 'cyberpunk', 'historical', 'war', 'zombies', 'anime'] },
  { id: 'players', keys: ['singleplayer', 'multiplayer', 'online', 'coop', 'localCoop', 'pvp'] },
  { id: 'mood', keys: ['indie', 'cozy', 'funny', 'atmospheric', 'difficult', 'pixel', 'retro', 'freeToPlay'] },
];

// Steam tag id → genre keys.
const MAP = {
  action: [19, 4106, 3955, 4231], adventure: [21, 4106], rpg: [122, 4231, 4434, 10695, 4474, 17305, 21725],
  strategy: [9, 1741, 1676, 4364, 1670, 1723], simulation: [599, 10235, 87918, 1100687, 16598, 15045, 35079, 1220528],
  shooter: [1774, 1663, 3814, 4637, 4758, 5547, 620519, 353880, 1199779, 1023537], platformer: [1625, 5379, 5395, 3877, 5537],
  puzzle: [1664, 5537, 6129, 1730], horror: [1667, 1721, 3978], racing: [699, 1644, 4102], sports: [701, 5055],
  fighting: [1743, 4158, 4736, 6506, 6915], arcade: [1773, 4255, 4885], casual: [597],
  roguelike: [1716, 3959, 42804, 1091588, 454187], soulslike: [29482], metroidvania: [1628], hackSlash: [1646, 323922],
  stealth: [1687], survival: [1662, 3978, 1100689], tactics: [1708, 14139, 21725, 3813], turnBased: [1677, 4325, 1741, 14139],
  cityBuilder: [4328, 220585], management: [12472, 8945, 4695, 16689, 255534], towerDefense: [1645],
  cardGame: [1666, 32322, 791774, 1091588, 9271], boardGame: [1770, 17389, 4184], rhythm: [1752],
  openWorld: [1695, 1100689], sandbox: [3810], exploration: [3834], crafting: [1702, 1100689], baseBuilding: [7332, 1643],
  story: [1742, 7702], choices: [6426, 6971, 4486], visualNovel: [3799, 11014], pointClick: [1698], mystery: [5716, 5613, 8369],
  walkingSim: [5900],
  fantasy: [1684, 4604], sciFi: [3942, 4295], space: [1755, 16598, 4291], postApocalyptic: [3835], cyberpunk: [4115],
  historical: [3987, 4150, 5382, 4172], war: [1678, 4168, 4150, 5382], zombies: [1659], anime: [4085],
  singleplayer: [4182], multiplayer: [3859, 128, 7368], online: [128, 1754, 3843, 1775, 176981, 1718, 5711], coop: [1685, 4508, 3843, 3841],
  localCoop: [3841, 7368, 10816, 4840], pvp: [1775, 176981, 1718, 3878],
  indie: [492], cozy: [97376, 552282, 1654], funny: [4136, 1719], atmospheric: [4166], difficult: [4026, 29482, 1733],
  pixel: [3964], retro: [4004, 3916], freeToPlay: [113],
};
export const TAG_GENRES = {};
for (const [key, tags] of Object.entries(MAP)) for (const tag of tags) (TAG_GENRES[tag] ||= []).push(key);

const TOP = 10;
// Every genre of a game: picked by the person, or from its strongest Steam tags.
export function entryGenres(e) {
  const out = new Set(e?.genres || []);
  for (const tag of (e?.steam?.tagIds || []).slice(0, TOP)) for (const g of TAG_GENRES[tag] || []) out.add(g);
  return out;
}
export const hasGenre = (e, g) => entryGenres(e).has(g);

// Groups with only known genres; a genre no group names lands in the last one.
export function genreGroups() {
  const named = new Set(GENRE_GROUPS.flatMap(g => g.keys));
  const rest = GENRES.filter(g => !named.has(g));
  return GENRE_GROUPS.map((g, i) => ({ id: g.id, keys: [...g.keys.filter(k => GENRES.includes(k)), ...(i === GENRE_GROUPS.length - 1 ? rest : [])] }));
}
