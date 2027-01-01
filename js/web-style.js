// The web, all there is to set on it: how it looks, how it moves, how heavy it is. One table, shaped live in web-editor.html (what each is
// called there, and how far it goes: js/web-settings.js), and put here by `node tools/apply-editor-save.mjs web <save.json> --write`
const WEB = {
  // The line
  color: 0xd9d9d9,   // a light grey: pure white glares against the flat colours
  // How wide it's drawn, in the screen's own points, at each of WEB_STEPS from whoever's looking: thinner the further off, always
  // (close together, and no one of them much less than the one before: a big drop between two shows, as he swings past it)
  at5: 0.65,         // 5 m: beside him
  at10: 0.58,
  at15: 0.5,
  at25: 0.36,
  at35: 0.25,        // 35 m: about where it holds on to a wall
  at50: 0.16,
  at70: 0.1,         // 70 m, and on from there
  woundWide: 0.02,  // m: how far the two finer threads wound round it stray from it
  woundTurn: 0.48,   // m: ...how long half a turn of them is
  woundThick: 0.4,   // ...and how thick they are, of the line
  knotBig: 1.3,     // the tiny knots of silk on it: how thick, of the line
  knotEvery: 0.05,   // m: ...and how far apart
  detail: 20,        // m from him: how far all of those are drawn
  // The tight web
  speed: 260,        // m/s: how fast it travels to where it sticks
  sag: 1,            // how much it hangs in a curve while nothing pulls on it
  wiggle: 0.16,      // m: how far it shakes to each side as it pulls tight
  wiggleSpeed: 46,   // rad/s: ...how fast
  wiggleFade: 6,     // 1/s: ...and how soon that's over
  wiggleWaves: 3,    // ...in how many bends along it
  backTime: 0.4,     // s: let go of, how long it takes to spring back
  backSag: 2.2,      // m: ...and how much it hangs as it goes
  // The loose web below his hand (js/loose-web.js)
  weight: 4,        // m/s2: how hard it falls (the game's own gravity is 30; web is light)
  air: 5,          // 1/s: how much the air slows it
  soft: 0.06,         // how much it's kept from bending sharply
  breeze: 9,         // m/s2: how much the air stirs it
  // Its end, below his hand: he never holds the web by its very end, and that's a few weak threads come loose from each other
  tail: 0.3,         // m: how much hangs from his hand when nothing has been hauled in
  frayLong: 0.71,    // m: how much of its end has come apart
  frayWide: 0.02,    // m: ...how far apart, at most: it hardly opens
  frayThick: 0.5,    // ...how thick its threads are, of the line
  frayThreads: 5,
  // The cone it opens into just before the wall
  coneLong: 1.5,     // m: how far from the wall it opens, at most
  coneShare: 0.16,   // ...and as a share of the whole web, for short ones
  coneWide: 0.3,    // m: how far out its threads hold on (about half of the round web: as wide, the two run into one)
  coneUneven: 1,     // ...and how unevenly
  coneThreads: 5,
  coneRings: 4,      // the curved threads that go round it
  coneSag: 0.2,      // ...how far each bellies out, as a share of its width
  coneThick: 0.7,    // how thick its threads are, of the line: any more, and from a street away it's a white patch
  ringThick: 0.5,
  // The small round web where it struck
  roundSize: 0.58,   // m: its radius
  roundUneven: 1,
  roundThreads: 7,
  roundTurns: 3,
  roundThick: 0.6,   // of the line
  roundGaps: 0.16,   // how much of it is missing while it holds
  torn: 0.36,        // ...and of all of it once he has let go
  stays: 4           // s: how long that's still there
};
const WEB_DEFAULT = { ...WEB };
// How far off each of those widths is for, in metres; between two of them it goes over evenly. None is ever wider than the one before, whatever
// is set: a web that's wider further off looks wrong. (A width that stayed the same did, too: all else gets smaller, so it seemed to get thicker.)
const WEB_STEPS = [5, 10, 15, 25, 35, 50, 70], CLOSER = 4; // (nearer than the first it grows as anything does that comes closer, up to so many times)
function webSteps() {
  let most = Infinity;
  return WEB_STEPS.map((m) => (most = Math.min(most, Math.max(0, WEB[`at${m}`]))));
}
function webWidth(metres) {
  const W = webSteps(), part = (a, b) => Math.max(0, Math.min(1, Math.log(metres / a) / Math.log(b / a)));
  let w = W[0] * Math.max(1, Math.min(CLOSER, WEB_STEPS[0] / metres));
  for (let i = 1; i < W.length; i++) w += (W[i] - w) * part(WEB_STEPS[i - 1], WEB_STEPS[i]);
  return w;
}
const WHOLE = ['frayThreads', 'coneThreads', 'coneRings', 'roundThreads', 'roundTurns'];
// Takes a saved set (web-editor.html): any part of it; what it leaves out stays as it is
function setWebStyle(saved) {
  for (const key in saved || {}) if (key in WEB && Number.isFinite(saved[key])) WEB[key] = WHOLE.includes(key) ? Math.max(1, Math.round(saved[key])) : saved[key];
  return WEB;
}
// A set from when there were fewer steps (5, 15, 35 and 70 m, before v201), with those there are now filled in: it looks just as it did
function withSteps(saved) {
  const has = WEB_STEPS.filter((m) => Number.isFinite(saved[`at${m}`])), out = { ...saved };
  if (!has.length || has.length === WEB_STEPS.length) return out;
  let most = Infinity;
  const wide = has.map((m) => (most = Math.min(most, saved[`at${m}`])));
  for (const m of WEB_STEPS) {
    if (has.includes(m)) continue;
    const i = has.findIndex((h) => h > m), a = i < 0 ? has.length - 1 : Math.max(0, i - 1), b = i < 0 ? a : i;
    out[`at${m}`] = a === b ? wide[a] : wide[a] + (wide[b] - wide[a]) * Math.log(m / has[a]) / Math.log(has[b] / has[a]);
  }
  return out;
}
// The save from the web editor that was put in the game last (its savedAt): what has been changed here since goes before it, and before older ones
const WEB_SAVED = '2027-01-01T06:41:50.465Z';
// What the web editor opens: a kept set { style, over, savedAt } on the game's web as it is now. What was changed in it stays, and what wasn't
// touched follows the game. (`over` is the game's web it was made on)
function savedWeb(kept, game = WEB_DEFAULT) {
  const out = { ...game }, was = kept.over || {}, is = kept.style || {}, moved = (k) => !Number.isFinite(was[k]) || Math.abs(is[k] - was[k]) > 1e-6;
  if (kept.savedAt && Date.parse(kept.savedAt) <= Date.parse(WEB_SAVED)) return out;
  const steps = WEB_STEPS.map((m) => `at${m}`), older = steps.some((k) => !Number.isFinite(is[k]));
  // (with fewer steps, its widths are kept or not as one: some of them among the new ones would be a jump)
  const all = older && steps.some((k) => Number.isFinite(is[k]) && moved(k)) ? withSteps(is) : is;
  for (const k in game) if (Number.isFinite(all[k]) && (older && steps.includes(k) ? all !== is : moved(k))) out[k] = all[k];
  return out;
}

export { CLOSER, WEB, WEB_DEFAULT, WEB_SAVED, WEB_STEPS, savedWeb, setWebStyle, webSteps, webWidth, withSteps };
