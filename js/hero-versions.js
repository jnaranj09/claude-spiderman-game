import { HERO_SCULPT, HERO_SHAPE, HERO_SHAPE_DEFAULT, HERO_VERSION, HERO_VERSIONS } from './hero-shape.js';
import { SUIT_STYLE } from './pedestrians.js';

// js/hero-versions.js
// Spider-Man's versions, picked in the game: each a body and its own suit in one. The one he starts as is in the code itself
// (js/hero-shape.js, SUIT_STYLE); the others are read from versions/<id>.json, and the pick is kept on this device.

const KEPT = 'heroVersion';
const known = (id) => HERO_VERSIONS.some((v) => v.id === id);
// (a setting there wasn't yet when it was saved: as he was made)
const numbers = (from, usual) => Object.fromEntries(Object.entries(usual).map(([k, v]) => [k, from && Number.isFinite(from[k]) ? from[k] : v]));
const read = new Map([[HERO_VERSION.id, Promise.resolve({ id: HERO_VERSION.id, shape: { ...HERO_SHAPE }, sculpt: HERO_SCULPT.moves, suit: { ...SUIT_STYLE } })]]);

// One of them, whole: { id, shape, sculpt, suit }. Read once, and again if that failed
function heroVersion(id) {
  if (!known(id)) return Promise.reject(new Error(`no version ${id}`));
  if (!read.has(id)) {
    const asked = fetch(`./versions/${id}.json`, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(`version ${id}: ${r.status}`);
      return r.json();
    }).then((v) => {
      if (!v.shape || !v.suit || typeof v.sculpt !== 'string') throw new Error(`version ${id}: not one`);
      return { id, shape: numbers(v.shape, HERO_SHAPE_DEFAULT), sculpt: v.sculpt, suit: numbers(v.suit, SUIT_STYLE) };
    });
    asked.catch(() => read.delete(id));
    read.set(id, asked);
  }
  return read.get(id);
}
// The one picked last on this device
function pickedVersion() {
  let id = null;
  try { id = localStorage.getItem(KEPT); } catch { /* storage unavailable */ }
  return known(id) ? id : HERO_VERSION.id;
}
function keepPicked(id) {
  try { localStorage.setItem(KEPT, id); } catch { /* storage unavailable */ }
}

export { HERO_VERSION, HERO_VERSIONS, heroVersion, keepPicked, pickedVersion };
