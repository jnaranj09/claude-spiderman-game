// js/suit-settings.js
// What there is to set on his suit (SUIT_STYLE in js/pedestrians.js) and how each setting reads, for the editors.

const DEG = 180 / Math.PI;
// [key, label, min, max, step, unit] in the units shown: deg (radians stored), cm (metres stored), % (share stored),
// mm (metres stored), x (as is), n (a count)
const SUIT_GROUPS = [
  { id: 'colours', title: 'Colours', colours: [['red', 'Red'], ['blue', 'Blue'], ['ink', 'Ink & lines'], ['lens', 'Lenses'], ['gleamColor', 'Gleam on the blue']], rows: [
    ['gleam', 'Gleam width', 0, 100, 5, '%']
  ], note: 'The gleam: a flat strip of a lighter colour down the blue, where it would catch the light (0%: none).' },
  { id: 'eyes', title: 'Eyes', rows: [
    ['eyes', 'Eyes', 0, 1, 1, 'look']
  ], note: 'Look 1: the lenses drawn in the lens editor. Look 2: big drops in a black frame that runs up to a sharp point outside.' },
  { id: 'torso', title: 'Chest & torso', rows: [
    ['chestWrap', 'Red at chest', 20, 180, 1, 'deg'],
    ['waistWrap', 'Red at waist', 0, 180, 1, 'deg'],
    ['shoulderWrap', 'Red over shoulders', 20, 180, 1, 'deg'],
    ['waistY', 'Waist height', 90, 125, 0.5, 'cm'],
    ['chestY', 'Chest height', 115, 145, 0.5, 'cm'],
    ['shoulderY', 'Shoulder height', 130, 155, 0.5, 'cm'],
    ['yoke', 'Blue back top', 120, 165, 0.5, 'cm'],
    ['yokeCurve', 'Back top curve', -15, 15, 0.5, 'cm'],
    ['beltBottom', 'Belt bottom', 85, 110, 0.5, 'cm'],
    ['beltTop', 'Belt top', 90, 115, 0.5, 'cm'],
    ['trunksDepth', 'V below belt', 0, 15, 0.5, 'cm'],
    ['trunksWidth', 'V width', 0, 90, 1, 'deg']
  ], note: 'Blue back top: how high the blue reaches in the middle of the back. The blue of his arms goes with it, so its edge stays one line from arm to arm. Back top curve: how far its edge drops (−) or rises (+) out towards the shoulders.' },
  { id: 'arms', title: 'Arms', rows: [
    ['capLength', 'Shoulder cap', 0, 25, 0.5, 'cm'],
    ['capPoint', 'Cap point', 0, 20, 0.5, 'cm'],
    ['capWrap', 'Cap round arm', 0, 180, 1, 'deg'],
    ['stripeWrap', 'Red stripe width', 0, 180, 1, 'deg'],
    ['stripeCenter', 'Stripe direction', -180, 180, 1, 'deg'],
    ['gloveStart', 'Red glove from', 20, 90, 1, '%']
  ], note: 'The back edge of the red here runs on from the top of his blue back: change the cap or the stripe and the back goes with it. Stripe direction: 0° down the outside of the arm, +90° down the front, −90° down the back. Cap point: how far below the shoulder cap it runs to a point on the outside of the arm (0 cm: no point, it eases into the stripe).' },
  { id: 'legs', title: 'Legs & boots', rows: [
    ['bootTop', 'Boot top', 20, 70, 0.5, 'cm'],
    ['bootPoint', 'Boot point', 0, 12, 0.5, 'cm'],
    ['innerStripe', 'Inner leg stripe', 0, 120, 1, 'deg']
  ] },
  { id: 'web', title: 'Webbing', rows: [
    ['line', 'Line width', 0.5, 4, 0.1, 'mm'],
    ['ringSag', 'Cross-line bend', 0, 150, 5, '%'],
    ['chestStrands', 'Chest & back strands', 12, 128, 4, 'n'],
    ['chestRings', 'Chest ring gap', 2, 10, 0.1, 'cm'],
    ['fanEnd', 'Strands straight below', 100, 145, 0.5, 'cm'],
    ['waistPinch', 'Strand spacing at waist', 40, 100, 1, '%'],
    ['limbSpokes', 'Arm & leg spokes', 3, 16, 1, 'n'],
    ['limbRings', 'Arm & leg ring gap', 2, 10, 0.1, 'cm'],
    ['headSpokes', 'Head spokes', 6, 28, 1, 'n'],
    ['headRings', 'Head ring gap', 10, 45, 1, 'deg']
  ], note: 'All the strands start between the eyes. Head spokes: how many leave that point (20: five show above the lenses); the same ones run down the neck. Chest & back strands: how many there are round the base of the neck, over the shoulders, chest and back; a multiple of the head spokes (40 for 20) makes every neck strand run on into one of them. Strands straight below: the height where the chest and back strands stop fanning out and run straight down (they bend over the 12 cm above it). Strand spacing at waist: how close together they are at the waist compared with the chest (100%: straight down; lower: a V shape). Cross-line bend: how much each cross line sags between two strands (0%: straight).' },
  { id: 'spiders', title: 'Spiders', rows: [
    ['chestLogo', 'Chest spider', 0, 1, 1, 'look'],
    ['backLogo', 'Back spider', 0, 1, 1, 'look'],
    ['chestSpider', 'Chest spider size', 30, 250, 1, '%'],
    ['chestSpiderY', 'Chest spider height', 115, 148, 0.5, 'cm'],
    ['backSpider', 'Back spider size', 30, 200, 1, '%'],
    ['backSpiderY', 'Back spider height', 110, 148, 0.5, 'cm']
  ] },
  { id: 'outline', title: 'Ink outline', rows: [
    ['outline', 'Outline thickness', 10, 200, 5, '%'],
    ['outlineNear', 'Never thinner than', 0, 12, 0.5, 'mm'],
    ['jawLine', 'Along his jaw', 0, 200, 5, '%']
  ], note: 'The black line round his silhouette. 100% is the original: about two pixels at play distance. Never thinner than: how thick it stays on his body when he is seen up close. Along his jaw: the same line between his face and his neck, compared with the rest of it (0%: none).' }
];
const SUIT_UNIT = {
  deg: { to: (v) => v * DEG, from: (v) => v / DEG, fmt: (v) => `${Math.round(v)}°` },
  cm: { to: (v) => v * 100, from: (v) => v / 100, fmt: (v) => `${v.toFixed(1)} cm` },
  mm: { to: (v) => v * 1000, from: (v) => v / 1000, fmt: (v) => `${v.toFixed(1)} mm` },
  '%': { to: (v) => v * 100, from: (v) => v / 100, fmt: (v) => `${Math.round(v)}%` },
  x: { to: (v) => v, from: (v) => v, fmt: (v) => `${v.toFixed(1)}` },
  n: { to: (v) => v, from: (v) => Math.round(v), fmt: (v) => `${Math.round(v)}` },
  look: { to: (v) => v, from: (v) => Math.round(v), fmt: (v) => `Look ${Math.round(v) + 1}` }
};

export { SUIT_GROUPS, SUIT_UNIT };
