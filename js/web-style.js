// The web, all there is to set on it: how it looks, how it moves, how heavy it is. One table, shaped live in web-editor.html (what each is
// called there, and how far it goes: js/web-settings.js), and put here by `node tools/apply-editor-save.mjs web <save.json> --write`
const WEB = {
  // The line
  color: 0xd0dbec,   // a little off white: pure white glares against the flat colours
  thick: 0.0035,     // m: its radius, close up
  far: 0.75,         // ...and never less than this many of the screen's own pixels, or it would break up into dots far away
  woundWide: 0.015,  // m: how far the two finer threads wound round it stray from it
  woundTurn: 0.42,   // m: ...how long half a turn of them is
  woundThick: 0.5,   // ...and how thick they are, of the line
  knotBig: 1.65,     // the tiny knots of silk on it: how thick, of the line
  knotEvery: 0.15,   // m: ...and how far apart
  detail: 15,        // m from him: how far all of those are drawn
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
  weight: 24,        // m/s2: how hard it falls (the game's own gravity is 30; web is light)
  air: 1.5,          // 1/s: how much the air slows it
  soft: 0.1,         // how much it's kept from bending sharply
  breeze: 0,         // m/s2: how much the air stirs it
  looseSwing: 1,     // how much of the web he hauls in on a swing is seen hanging
  looseZip: 0.3,     // ...and on a zip (that hurls him so far along it that all of it would stream out in one straight line)
  looseZipMost: 3,   // m: ...at most
  // Its end, below his hand: he never holds the web by its very end, and that's a few weak threads come loose from each other
  tail: 0.5,         // m: how much hangs from his hand when nothing has been hauled in
  frayLong: 0.24,    // m: how much of its end has come apart
  frayWide: 0.02,    // m: ...how far apart, at most: it hardly opens
  frayThick: 0.5,    // ...how thick its threads are, of the line
  frayThreads: 5,
  // The cone it opens into just before the wall
  coneLong: 2.8,     // m: how far from the wall it opens, at most
  coneShare: 0.16,   // ...and as a share of the whole web, for short ones
  coneWide: 0.24,    // m: how far out its threads hold on (about half of the round web: as wide, the two run into one)
  coneUneven: 1,     // ...and how unevenly
  coneThreads: 5,
  coneRings: 4,      // the curved threads that go round it
  coneSag: 0.2,      // ...how far each bellies out, as a share of its width
  coneThick: 0.7,    // how thick its threads are, of the line: any more, and from a street away it's a white patch
  ringThick: 0.5,
  // The small round web where it struck
  roundSize: 0.51,   // m: its radius
  roundUneven: 1,
  roundThreads: 7,
  roundTurns: 3,
  roundThick: 0.6,   // of the line
  roundGaps: 0.16,   // how much of it is missing while it holds
  torn: 0.36,        // ...and of all of it once he has let go
  stays: 4           // s: how long that's still there
};
const WEB_DEFAULT = { ...WEB };
const WHOLE = ['frayThreads', 'coneThreads', 'coneRings', 'roundThreads', 'roundTurns'];
// Takes a saved set (web-editor.html): any part of it; what it leaves out stays as it is
function setWebStyle(saved) {
  for (const key in saved || {}) if (key in WEB && Number.isFinite(saved[key])) WEB[key] = WHOLE.includes(key) ? Math.max(1, Math.round(saved[key])) : saved[key];
  return WEB;
}

export { WEB, WEB_DEFAULT, setWebStyle };
