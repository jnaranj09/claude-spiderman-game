# Spider-Man · Slop New York

Web-swing through Manhattan on your phone. This is [Slop New York](https://github.com/mrdoob/slop-newyork) by
mrdoob (a three.js / WebGPU simulation of the whole island) with its pedestrian replaced by Spider-Man and a
web-swinging controller built for one thumb.

It's a static site with no build step: serve the folder over HTTP (for example `python3 -m http.server`) and open
`index.html`, or publish it with GitHub Pages.

It's also an installable app (a PWA). Served over HTTPS, the browser offers to install it (Android: "Install app"
or "Add to Home screen"; iPhone: Share, then "Add to Home Screen"); it then opens full screen from its own icon, and
plays with no connection once it has loaded once. `manifest.webmanifest` names it and its icons (`icons/`), and
`sw.js` keeps the copy for offline. Online that worker changes nothing: the game's own files always come from the
network first, so a new version is never held back, and only three.js (pinned to one commit, so it can't change) and
the fonts are served from the copy.

Versions to go back to if a later one goes wrong: **v125** (`207cd10`), his new body finished, before his movement on foot was redone.

## Controls

| | Touch | Keyboard | Gamepad |
|---|---|---|---|
| Swing from the left / right hand (hold), let go (release) | **L** / **R** buttons | Q / E | LT / RT |
| Double web (both hands) | both at once (or a thumb on the seam between them) | Q + E | LT + RT |
| Automatic web (picks the side for you) | | Space | A |
| Zip forward (quick tap) | tap **L** or **R** | tap Q, E or Space | tap a trigger or A |
| Walk (a little way out), jog (all the way) and steer (relative to the camera: up is away from it) | left stick | W A S D / arrows | left stick |
| Dive (in the air) | tap the stick | X | click the left stick |
| Perch on a roof's edge (on a roof, within 6 m of it) | double tap the stick | X twice | double click the left stick |
| Slingshot (on the ground or a roof) | **L** + **R**, pull the stick down, let go | Q + E, S, let go | LT + RT, stick down, let go |
| Run on / off (on the ground): one press, until he stops | **Run** | G | B |
| Glide on / off (in the air) | **Glide** (the same button) | G | B |
| Whip round a corner / turning zip | stick hard to the side + hold / tap **L** or **R** | A/D + hold / tap Q or E | stick to the side + hold / tap a trigger |
| Yank aside / pull over something (on a web) | tap the other of **L** / **R**, stick to that side / ahead or centred | tap the other of Q / E, with A/D / without | tap the other trigger, stick to that side / ahead or centred |
| Look around | drag the screen | drag | right stick |

Press and hold **L** or **R** and Spider-Man jumps and fires a web from that hand, at a building on that side of him
(his left and right as he heads where the stick points, or down the street he's on: never the camera's). One press is one web: he stays on it as long as you hold, swinging to and fro like a pendulum. Steer with the
stick. Let go (best on the way up the far side) to fly on, and press again to catch the next building.

A web from one hand swings him out towards its side of the street, so **alternating L and R zigzags** down it:
finish a swing out to the left, web to the right, and back again. Each swing ends a few metres short of the facade
and never reaches more than ~9 m across, so in a narrow street the zigzag goes from side to side, and in a wide
avenue it stays a weave down the middle. Choose a side that fights where you're going and the swing shows it.
**Both hands at once** fire a **double web**, one to each side, for a dead-straight swing down the middle of the
street and a harder fling when you let go. (The keyboard's Space and the gamepad's A keep the automatic web, which
picks the near side and keeps the swing down the middle for you.) Webs suit his height: low down there's no room for a long arc, so he throws short ones, steeply up and only a
little ahead, to climb; high up, long ones far ahead and low, for long arcs; and everything in between.
From the ground a press always jumps first (a tap there is just a jump). **Tap** a web button in the air to zip a web at the
building ahead (preferring walls and rooftops; a roof only a few metres below is fine, and a street light is the fallback) (aimed well up when he's low, to help him climb; level higher up) for a smooth push forward and a hop up that keeps your direction (three in a row, then you need to land, swing or touch a wall). Webs only ever leave his wrist when they will hit something: with
nothing in reach (over a park or a river) no web is thrown.

Hitting a wall fast makes him **run along it** (or straight up it, head-on). Along it he leans up off the wall, his
head higher than his feet, rather than standing straight out from it sideways. Leaning up off it, his feet don't
reach it equally on their own (the one nearer the wall stayed on it most of the stride and the other only brushed
it, so he limped along on one leg): each foot steps in to the wall as it takes his weight and away as it swings
through (`stepIn`), and they step along one line on it (`feetTogether`). The wall costs him speed: hitting
it, he keeps the speed he had along it less a share of the speed he was thrown against it with (a glancing touch
costs little, a hit at a slant a lot); then, running on it, it drags off whatever speed he has over the pace he
can hold there. The same rubbing slows him when he brushes a wall in the air or on a web. The lean and the three
numbers of the wall's cost are `HERO_MOVES.wallRun`, shaped in the moves editor (Wall run), which shows him hitting
the wall at the speed and angle you set and the speed he is left with. The stick steers the
run across the wall's face and keeps it going (relative to the camera, as everywhere: along the wall runs that way,
into it runs up it, away from it runs down it, and back against the run brakes); let go of it and he slows to a
stop and clings on. Holding a web button kicks off and swings on; running up to the top launches him over the
roof. Touching a wall slowly makes him **cling**.
Then the stick crawls him: up climbs head-first with long alternating reaches, down goes head-first down the
wall, slower and splayed, and the sides crawl sideways. Let go of the stick and he holds still. Nothing here happens in one frame: he gets into a crawl and out of it,
running out of speed on a wall he slides to a hold on it (`CLING_*`), and at an outside corner he goes round the edge at arm's
length, turning all the way (`crawlRound`), with the camera setting off for the next face before he gets there (`cameraLead`). Climbing to the
top vaults onto the roof and crawling down to the street stands him up. The crawl is a stride between a key pose and
its own mirror image (`crawlUp` climbing and sideways, `crawlDown` head first down, for now a copy of it, in `HERO_MOVES.poses`), with its speeds, stride and
turn-over in `HERO_MOVES.crawl`, and its own `snap` and `settle` for how his joints follow the stride (the feel's
springs are too soft for a cycle this quick: they left his hands going half as far as the poses reach). Where his hands and feet
go on the wall isn't the poses' (between two of them an arm swings round in an arc) but points of their own, in `HERO_MOVES.hold`: where a hand takes hold,
just outside his head, where it lets go by his shoulder, where it passes on its way back up, and the same for his feet. `holdWall` puts them there as he's drawn: a palm that
holds is flat on the wall's face, a foot is on its toes with its heel off, and the hand and foot on their way to the next hold are a little clear of it. A hold stays where it was
taken while he goes by it; as it can't move out to his side, he shifts his weight over towards the hand that's reaching instead (`holdSway`). His hands point on up the wall
with only a little of his forearm's lean (`HAND_LEAN`), his wrists giving as his elbows swing out, so nothing slides under his hands and nothing
goes into the building, round corners, on a web's pull and into the perch too. All of it can
be shaped in the moves editor (Wall crawl), where the wall goes by at his real speed, he turns over at the game's
rate, and each crawl setting sets off its own demonstration as it's dragged. A **double click of the stick** while crawling turns him round to **perch on the wall**: his back to it,
hips against it, on both feet and one hand, looking down at the street (the camera looks down with him). Push the
stick and he turns back to crawl on. Its pose (`wallPerch`), how long the turn takes, how far he tips forward and
how far his hips sit from the wall (`HERO_MOVES.wallPerch`) are shaped in the moves editor (Wall perch).
A web button while crawling, with the
stick the way he's crawling (or facing), shoots a web along the wall that pulls him on, much faster than he
crawls; with the stick the other way he jumps off the building, out into the street; with the stick centred he
kicks off and carries on. Pulled along
the wall he goes through two poses, the two of a zip through the air fitted to a wall: reaching (`wallZip`: a dive
along it, the arm that fired thrown out ahead with its hand at the wall, chest turned after it, one knee tucked
and his legs kicked up behind him off the wall), then hauled through on the web into a tuck (`wallZipPull`: knees
drawn up wide, feet under him at the wall, that arm hauled straight down past his chest, the other flung out to
the side). He goes into the first as the web catches, changes to the second during the pull (his legs and the rest
of him at their own times, the same times in seconds as the air zip's) and goes back to the crawl as it fades.
Where the air zip tips his whole figure forward, this tips it up off the wall about his hips and holds his hips
further out from it, from one pair of settings in the first pose to another in the second (`tipStart`, `tipEnd`,
`outStart`, `outEnd`): that is what makes room for the tuck. The poses, those times and settings, the pull's speed
and how fast it fades (`HERO_MOVES.wallZip`) are in the moves editor too (Wall zip).

**Fast turns:** push the stick well off the way he's going (into a side street, or back the way he came) and press
a web button.
- **Hold it** to **whip round the corner** into the next street on that side. He remembers being asked (`planTurn`): as
  long as the button's held and the stick stays that way he keeps to the avenue, straightening up if he was drifting,
  and swings on if the street is still far off (up to 85 m). When it comes he throws a web to the near edge of the
  block, straight off the one he's swinging on if he's on one, and swings round it level, keeping all his speed. The
  stick only has to be ~40 degrees off the avenue. It can be asked for from the air, from a web with the other web
  button, or, with the street close, just by pushing the stick right over on the web he's holding. The way round is
  worked out from the buildings (`findTurn`): the lines down the new street that are open, and the widest circle into
  the middle of it that touches nothing. Flung out of it he goes straight on down the new street, and swings on if the
  button's still held. Why one web and not two: what turns you is a pull towards the inside of the turn, and two webs
  to opposite sides cancel each other's sideways pull, which is exactly why the double web and the slingshot go dead
  straight. With no street in reach, it's an ordinary swing web. The stick pulled right back takes him round the
  corner of a block and back the way he came (`shootWhip`). The camera turns with him, close behind (see **Camera** below).
  **From far off, on a web, it's a second web instead** (`shootSecond`, `stepSecond`): with more than about 35 m to go to
  the middle of the new street at full speed (`redirectRoom`: the room the wide turn needs, so it grows with his speed),
  his free hand webs the building on the inside of the turn, a little way down the new street. For a moment he's on
  both; then the new one takes over, he lets go of the old, comes round level and swings on from it. Any closer there's
  no room for that, and it's the corner web. So too with nothing to web there, or something in the way round.
  **Every third one he spins** once round the new web as it takes his weight, and throws himself open out of it (`whirled`).
- **His body in a hard turn** (`hardTurn`, `turnRoll`, `turnBend`): what he's turning on pulls him sideways with several
  times his own weight, so his hips and legs trail out level, away from the turn, while his arm goes along the web. If
  the web runs up, his back curves between the two: a smooth, tilted L. It comes in with the sideways pull itself
  (`ent.turnPull`, in g), so an ordinary swing looks as it did.
- **Tap it** for a **turning zip**: the zip goes to a building that way and turns his flight up to ~45 degrees
  towards it, at a little of his speed. Two zips turn a corner.

**On a web, the other button tapped** (let go within a fifth of a second; held, it asks for a turn) is a short, hard pull on a second web, which he
lets snap off again while the first goes on holding him (`tapSecond`, `shootTug`, `stepTug`). With the stick to a side it's a
**side yank**, up to 9 m that way and never nearer a wall than 3.5 m; with it ahead or centred he **pulls himself over**: 9 m up, and down again. The
tug moves him and the point he swings about together, so whatever it does, the swing he was on goes on just as it was. Let go
in the middle of it and he's flung off with the speed of it. Close to a corner a press waits an eighth of a second to be sure it isn't a tap.

**Stepping off a roof** (`EDGE`, `js/hero-edge.js`): standing or perched at a roof's edge (within 1.1 m of it, with a drop of 12 m or more), holding **L** or **R**
doesn't jump: he throws that hand's web, the other arm winds up at his hip and goes up to take hold of it too, and he leans out till his weight has him and
goes down the arc chest first. It's a captured move, Mixamo's "Start Swinging", on his own joints. Two things of it are left out: the fighting stance it begins with
(he goes into it from however he stands) and some of the wait after the throw. The other arm's wind-up isn't to be lost: it's what makes the move. His last foot leaves about
0.9 s after the press. Let go in the first half second and he stays on the roof; a quick tap jumps, as ever.
With less than 60 m to the building opposite he'd swing straight into it, so he turns as he throws and goes off along the street instead
(`edgeWay`), to the side of the hand he throws with, or where the stick points, or else the other, whichever is clear. The web is on a wall, but he hangs from over the street, not from
there, or it would take him across into that wall. He lets his weight take him before he pulls himself up a web that's too long for how high he is: pulled up at once, he went up instead of down. Where there's nothing
taller near enough to throw at, or nowhere clear to go, he jumps as before. The camera goes up over him as he leans out (`viewOverEdge`), or the roof would hide him as he drops; it sets off early so as never to
have to turn suddenly.

**Slingshot:** standing anywhere (the street, a roof), press **both** web buttons together. He shoots a web from each
hand at something ahead, one either side (a wall or a taller building; on an open roof, the roof itself). Pull the
stick down and he backs away from them, still facing them, sinking back against the webs as they stretch: a few steps,
~2 m, ever more slowly as they tighten, fully drawn in about two seconds. Each foot stays planted where it came down
until its next step (`stepFeet`). He faces, and is flung, the way the
camera looks: turn the view and he turns with it, and once it has left his webs ~20 degrees behind he throws them again
that way, one hand and then the other, keeping his draw. Each forearm lies along its own web, wherever that is stuck
(`armsToWebs`). Sideways, the stick steps him to that side, swinging him and the view slowly round the other way (a step
right aims left), just as pulling a slingshot's pouch does. Let go of either button and he's flung forward, from
~16 m/s barely drawn up to ~46 m/s fully drawn, and up at the angle of the webs. Let go before drawing back and the
webs just drop. (One web button alone on the ground waits ~0.1 s for the other before it jumps.)

**Camera:** behind Spider-Man the camera is a spring: it sets off gently when the view has to change, keeps its own
momentum for a moment when he is stopped or turned dead (`CAMERA_KICK_*`), and dips with a hard landing
(`CAMERA_SHOCK`). The Swing Cam lags like a hand-held one while he swings and flies between swings (slow to react to a new
direction, then catching up). Everywhere else (on foot, drawing a slingshot, whipping round a corner, on a wall, and for
a moment after, such as climbing over the top onto a roof or crawling round onto the next face of a building) it stays
locked on close behind him, turning with him just a touch late. On a wall it is gentler (`cameraSoft`): crawling sideways it comes in
behind him close to the wall and looks along it down the street, by an angle taken from the screen's own width so that the street has
its share of a phone held upright too (`alongWall`); it opens out again to see round a corner with him, or where there's no room behind him; and nearing the top it rises before he does. The stick is read against the camera as it was when
you pushed it that way, so a camera that follows him round never runs him in circles: hold it to the side and he
turns that way once and runs straight on while the camera swings in behind him; move it to steer again. On foot it goes over to the
camera's new direction bit by bit, with your thumb's own moves (`steerOnFoot`): lean it further and he turns by just that much more, ease it back up and he
straightens up and runs on the way he's going, flick it and he goes that way on the screen. He eases into each turn and out of it, more slowly the faster he runs
and the less the stick's pushed (`GROUND_TURN_*`, `RUN_TURN_RATE`); from a standstill he turns on the spot.
While swinging, the Swing Cam follows the swing, the same at any height: on the web it stays low behind him (1 m
below his feet), and up the far side it looks up with him towards the sky ahead, the way your head follows your body
up at the end of a swing. As he lets go it rises above him (5 m) and looks down on him, ready for the next swing,
staying up there through a dive; it sinks back slowly as he falls into the next swing (the lag is a time, so through
fast swings it trails a little behind, which livens the camera up). Climbing off the ground (the first zips and jumps,
before any swing) it stays a little below him, looking up past him to aim the webs. It never goes below the street.
(`SWING_CAM_*` in `js/cameras.js`, all scaled with the zoom.) Each time he lets go of a swing in mid-air the view also tips up over him by itself, the way a short
drag down the screen tips it (0.25 rad up its orbit round him: higher, a little closer, looking down on him more),
holds there for a second and a half and eases back through the next swing (`SWING_CAM_KICK` and the three constants
after it, in `js/cameras.js`). A locked view doesn't tip.
Down a street, the further over to one side he is, the further the camera goes round him (`keepToStreet`, `STREET_CAM_*`), the way a short
drag across the screen takes it: out over the roadway, and turned a little towards his side. He stays where he was in the view. Running along a
wall it goes about 9.5 degrees round on a side street and 8 on a wide avenue (`STREET_CAM_NARROW`, `STREET_CAM_WIDE`), which is about 2 m out from
the wall; straight behind him it went along the facade, and into it. Much further and, on a
phone held upright, the street ahead would be out of view. It goes round, and back, about as slowly as it pans round after him in a zigzag. Where the
street is comes from the map's own centrelines and widths (`streetAlong` in `js/city-config.js`). The stick is read without that turn, or straight up
would steer him into the wall. Running along a wall with no street in front of it (a courtyard, an alley, a park), it goes by the wall instead: about 9 degrees
round, out from it (`STREET_CAM_WALL`). Not on foot, crawling on a wall, or in a locked view.
On a wall the camera stands 10% further back from him (`WALL_CAM_FARTHER`) and frames him near the middle of the
view, looking up the wall as he climbs as it looks down it as he crawls down: climbing, it drops well below him (half
as far again as the tilt alone takes it, `WALL_CAM_BELOW`) and
looks up with him a little below the middle (most of the view the wall ahead of him); crawling down, it rises above
him and looks down with him a little above the middle (4° each way, `WALL_CAM_FRAMING`). Near the foot of a wall,
where it can't go below the street, it looks up at him less steeply rather than past him at the sky.

The game's version is shown very small at the top of the screen (`js/version.js`, one number that goes up by one with
every change pushed: `node tools/stamp-version.mjs` sets it, and a test fails if a change goes without).

**Dragging the view** never starts near the touch stick: a thumb landing just beside it takes hold of the stick, and one a little further off, or out in
its corner of the screen, does nothing (`nearStick` in `js/touch-controls.js`).

**Camera view lock:** dragging the view (or the right stick) turns the camera round him or tilts it up or down;
shortly after you let go it drifts back behind him at the usual tilt. The padlock button at the top right (next to
the clean-view eye, and still there in the clean view) or L locks it: then the view stays the way you put it, tilted and
looking the same way (it follows him about, but no longer swings round behind him as he turns), until you unlock it, which brings it back behind him at the usual tilt.
The choice is remembered.

**Glide:** in the air (or on a web: he lets go first), the glide button spreads the web wings under his arms. Hands
off he flies a shallow slope down at ~28 m/s, sinking ~3.4 m/s. On the wings the stick flies him like a plane rather
than pointing where to go: sideways banks him round, pushed on dips the nose and pulled back raises it, and speed and
height trade like a real glider's: diving speeds him up, climbing slows him down, and held up too long the nose drops
again by itself near a stall (~14-18 m/s) to get the speed back. A fast fall (or a dive) keeps its speed while the
wings pull it out level: dive, then glide, for the fastest way across a park or a river. Clicking the stick doesn't
dive while gliding (fold the wings first). Press glide again to fold the wings, or fire a web: a swing web or a zip
that sticks to something folds them (one with nothing to hit leaves him gliding). Landing or touching a wall folds
them too.

**Dive:** in the air, click the stick to dive head-first, falling fast. Click again, fire a web or land to stop. A
web fired out of a dive turns that speed into a big swing. **Swing Cam** (next to 3rd-Person Chase in the camera
menu) rides the arc with him: it leans gently with the swing and looks where he's flying.

The other vehicles (taxi, bike, helicopter) are still in the mode bar, and the time-of-day, teleport and map
controls work as in the original.

## How the swing works

All of the swinging lives in [`js/spiderman.js`](js/spiderman.js).

**1. The web sticks to real buildings.** Every building in the city has a box collider (some are rotated to follow
Broadway and other off-grid streets). Pressing a web button casts a fan of rays (ahead, upward, left and right) against
those boxes with a slab test. Each hit is scored on distance, height, how far ahead it is, which hand's turn it
is, and how low the resulting arc would dip. The winner is a point *on an actual facade*, with that face's
normal, so the white strand ends exactly on the wall.

**The web is one thin line** (`js/web-line.js`), drawn after a picture: near the wall it opens into a cone of spider
web, straight threads joined all the way round by curved ones. Two finer threads wind
close against it and tiny knots of silk sit along them, so that it reads as web and not as a wire; further off than that they
make it look unattached, and as thick as the line itself they read as a rope. They go round the line (`layExtras`): laid only to its two sides they were a flat sheet, and there was nothing of them to see from its edge. They're drawn as far from his hand as `detail` says, all of them (`knots`). They thin out to nothing on the way there (`thinning`), evenly as it's seen from behind him: they used to stop at
full thickness, and as the line alone is much fainter than the line with them on it, the web seemed to jump from thick to thin there. The further off it is,
the thinner it's drawn: how wide it is on the screen is set at seven distances from 5 to 70 m (`at5` to `at70`, `webWidth`) and goes over evenly
between them, never wider further off, and no step much thinner than the one before: with four, it lost most of its width between 15 and 35 m,
and that showed. (With one least width for everything, as it was, the whole web came out about equally wide, and
as all else gets smaller with distance it seemed to get thicker.) What's finer than a pixel is drawn a pixel wide and that much fainter instead, or it
would break up into dots. The ends of
the fan stay where they stuck while he swings under them, and the strand pulls on the point where it opens. A small round web
sits where it struck, and the cone, about half as wide, holds on within it, all the way round but unevenly, no two of its threads as far out or as far
apart (`CONE`, `fanEnds`). (Ending each on the end of one of the round web's own looked made by a machine; a flat slice, as it was at
first, was open on one side and landed beside it.) Its threads are finer than the line, or from a street away it's a white patch. Let go of, the fan sinks flat to the wall and joins it, and some of the threads of both snap, so that what
stays there for a few seconds looks torn, and never twice alike. It's the same fan and the same round web, so nothing pops.
Below his fist the web ends too. He never has it by its very end: a little hangs from each hand that holds one, on a swing, a zip, the
slingshot or a brake (`hangLoose`, `WEB.tail`). That end comes apart into a few threads, thinner and
thinner, no two as long, that hardly open (`layAlong`): cut off square, it looked like a rope.
Every number of all this, how it looks, how it moves and how heavy it is, is in one table (`WEB` in `js/web-style.js`), shaped live in
`web-editor.html`; `node tools/apply-editor-save.mjs web <save.json> --write` puts a save from there in the game.

**2. The pivot isn't quite where the web is (the visual trick).** If the pendulum really pivoted on a facade 20 m
to your side, gravity would swing you sideways into that wall. So the physics pivot is the anchor pulled 95% of
the way back over your line of travel, and eased toward the middle of the street (found with two sideways rays).
The strand is still drawn to the facade and the body hangs toward it, so it reads as a web stuck to the building
while you swing straight down the avenue. Alternating hands put the anchors left, right, left, right, the way it
looks in the films.

**3. The pendulum is real.** Gravity (a heavy 30 m/s², three times the real thing) pulls you down. It's one number,
`GRAVITY` in `js/spiderman.js`, and his kicks are tied to it: the jump, the zip's hop, the fling off a web and the
wall jump scale with its square root, so they reach the same heights whatever it is (only sooner), and the push
down a swing scales with it, so a swing climbs as high as it did. Much above 30 the web's soft catch and the glide
want retuning. The web is an inextensible rope: whenever
you're farther from the pivot than its length, you're projected back onto the sphere and the outward part of your
velocity is removed. That one constraint is what makes a natural arc, fast at the bottom and slow at the ends.
The web never hangs slack (moving in towards the anchor, it's taken in), so it can't snap tight again halfway down
the arc. And the catch is soft: for its first half second the web is a damped spring that firms up, so a fast fall eases
onto the arc instead of kinking into it in one frame. Hang on past the top and he swings back, turning round only
once he's really moving the other way, and the swing slowly dies down. A
gentle reel-in keeps the bottom of the arc ~4.5 m above the street.

**4. Easy mode is built in.** Letting go on the way up adds a small forward and upward fling, and each new web is
aimed along your line of travel. The upward fling fades out above ~55 m so chains stay among the buildings instead of climbing over them. With no steering input,
momentum within 25° of an avenue eases onto it (the city's axes follow Manhattan's grid).

**5. The body is one skin, in a suit.** Spider-Man stands on the same skeleton as the people on the sidewalks
(`js/pedestrians.js`), but his body is his own (`js/hero-body.js`). Theirs are a dozen tubes pushed into each other, which is
fine at a distance and comes apart at the joints up close. His is an artist's: the
"Superhero" of [Quaternius](https://quaternius.com)'s Universal Base Characters (CC0, kept in `tools/hero-source`), one closed skin.
`node tools/build-hero-body.mjs` puts it on our skeleton (his joints moved to where ours are, which every pose, step and grip is
made for), gives him a masked head and boots for his face and toes, slims him from a bodybuilder to an acrobat (`BUILD` in the
tool), and thins him to where he's curved (about 10,500 triangles, in `js/hero-mesh.js`; `tests/hero-body.test.cjs` checks
there's nowhere for it to open). He's written down with his arms half raised, so that neither hanging nor reaching up stretches him
far. Every joint has one
bone more, turning half as far as the joint does, which the skin goes over by way of, so elbows and knees bend in a curve
instead of caving in. Neck and shoulders have more: the neck leans from its root and the skull tips on top of it (looking ahead from a crouch, the neck goes on forward where the spine points and only the skull tips up; what folds in under the skull as it does is filled out again by a bone of its own, so the back of his neck stays one hollow: `NAPE`, in `tools/build-hero-body.mjs` and `js/hero-body.js`), so that looking
up from a crouch doesn't fold it; and an arm's roll about its own length comes in over the upper arm down to the elbow, not at the
shoulder, whose cap only swings with it (`writeHeroBones`); as an arm rises, the muscle over its shoulder bunches up into a ball, with a dip below it before the biceps (`raisedShoulder`: a second shape of his skin, blended in on the graphics chip by how far the arm is raised; `shoulderFlex` is how much), and as it's drawn back the chest beside it swells instead of being pulled flat (`drawnChest`, `chestFlex`); his collarbones carry the whole shoulder, arm and all, to where the arm points (`collarbone`: forward for a reach, most across him, up overhead, back behind him, not at all for an arm that hangs), by amounts taken from the artist's animation clips. And he has hands (`HANDS`): closed on a web, pressing the button in
his palm as he shoots one, flat on a wall, loose at a run (`handShape` in `js/spiderman.js`). He's drawn like the 1990s animated series:
- a toon material with flat cel lighting: one hard step from lit to shadow, one flat ambient colour for the shadow
  side (`uAmbientFlat`, set by each time of day), and the light's brightness but not its tint (the golden-hour sun
  would turn the red orange and the lenses cream), kept within the range where the colours stay vivid;
- shadows from the city looked up a few centimetres off his skin with a hard edge (the city's shadow map is coarse for
  a body, and its grazing self-shadow broke into dots);
- a black ink outline: the body again, pushed out along its normals and drawn inside out;
- the costume painted by where each point is when he stands with his arms hanging: flat red and blue, thin straight webbing radiating from between the
  eyes and from the chest spider, big pale almond lenses in thick black rims, a black chest spider, a big red back
  spider with hooked legs, a red belt, boots and stripes.

The look was matched against two stills from the show, through the game's own pipeline: `_spidey.html?shot=front`
and `?shot=back` pose him (forward kinematics), frame him and turn the light to match them, and
`tools/spidey-compare/run.sh <front still> <back still> <out dir>` renders both and sets each beside its still with
the share and mean colour of every cel tone. `_spidey.html?v=front|back|3q|3qb&t=midnight&face=1` previews him
standing. The lenses are an outline (`LENS_OUTLINE` in `js/pedestrians.js`: control points, sharp or smooth,
mirrored for the other eye), drawn in `lens-editor.html`: drag the handles on the game's own head (head-on, with a
reference picture traced underneath), see it in 3D, then Copy code or Save for Claude. His build is `HERO_SHAPE` in
`js/hero-shape.js` (neck, head, shoulders, chest, lats, waist, sides at the belt, arms, hands, legs, feet: shares of the size he was made; and `muscle`, how much more of it than he was made with, which fills out each muscle by itself, `TRUNK_MUSCLES`, `ARM_MUSCLES`, `LEG_MUSCLES`, and leaves his joints and waist as slim as they were),
shaped live in `body-editor.html`, by hand: drag his outline and the whole ring of him there follows (front, back and both sides), pull, puff up, slim, smooth
(in and out only: skin that also slid along him would bunch up into creases) or restore his skin under a finger, in any pose; or slide his parts to exact sizes. What's sculpted is how far each place on one half of him is moved
(`HERO_SCULPT`, packed as text; the other half mirrors it; `HERO_POINTS` are a few places pulled by the editor before it). His skin is stretched by place
alone, points in the same place always together, so nothing can open it, and moves his shoulders', head's and fingers' joints to match; limbs keep their lengths, which
his steps and grips are measured to. The suit's every setting (colours, gleam, which eyes, where red meets blue, webbing, which spiders, how bold his ink outline is and whether it runs on along his jaw) is `SUIT_STYLE`, shaped live in
`body-editor.html`'s Suit tab (or in `suit-editor.html`, the suit alone, of any version in the game on its own body) under the game's own lighting and grade. The blue of his back and of his arms is one edge from glove to glove: `Blue back top` takes the arms along, and the cap and stripe settings take the back along (`suitChange` in `js/pedestrians.js`). A suit is cut for a body, so the two are
kept as one, a version of him: `body-editor.html` opens, saves, renames and deletes them by name, `versions/<id>.json` keeps those in the game,
`HERO_VERSIONS` in `js/hero-shape.js` lists them ("Skinny one" is the first, slim with a bit of muscle on him, on a frame halfway up from the one he was first shaped with: his neck, wrists, hands, ankles and feet were so small for how tall he is that he looked like a doll, which more muscle didn't help; "Ultimate, round eyes" is broad in the shoulders, a cap that comes to a point on each arm, with Skinny one's eyes and spiders, thicker webbing, bigger hands and a bolder outline, along the jaw too), and `HERO_VERSION` is the one he starts as, whose numbers are in the code itself. Any of them
can be picked in the game, at the top left, and he changes on the spot (`changeSpiderMan`; `js/hero-versions.js` reads the others from their files and remembers the pick).
His web is shaped in `web-editor.html`: its weight, air resistance and stiffness, how it moves, the line, its end at his hand and its end at the wall
(`js/web-settings.js` lists them; a test checks that all of `WEB` is there), on a web to shake with a finger and in his own swings and zips, run by the game's own code.
In all the editors he stays in sight on a phone while the settings go by, as a slider can't be judged without seeing what it does to him: upright he
stays at the top, at half the screen at most (in the lens editor it's his head in 3D, over the drawing board), and with the phone on its side he fills the left and they go by on the right.
`node tools/apply-editor-save.mjs add <save.json> --write` adds a version or a newer save of one, `version` makes it the one he starts as too, `suit` puts a suit saved in the suit editor on its version, `drop <id>` takes one out;
after changing the code's body or suit by hand, `keep --write` brings its file up to date (a test checks they match). His skeleton's 15 bones are posed by forward kinematics from joint
angles that each move (swing, walk, run, crawl up, crawl down, zip, trick) eases between; his feet are then
placed on the floor (or the wall) by moving the whole posed body. On foot he either walks or runs, and
all of him goes over from the one to the other together, in about a step (`changeGait`: his feet, hips, arms and back by one
share, `ent.stride.run`): nobody moves at the paces between, so the stick has none (`paceOf`: a little way out it walks him,
past there, and all the way, he jogs). Running is a button (`ent.running`: the glide's, on his feet), pressed once: he runs until
the stick's let go for a moment or it's pressed again, through jumps too. Landing as fast as he runs, or faster, with the stick all the way out, he runs on by himself (`runIn`), until it's let go of
or comes back in (a jump from a jog, too, if the stick has had him gain that much in the air). With the stick less far out he comes down to a jog in about a second. A jog isn't a slow run but its own: under three long, springy steps a second (7 m/s, further than anyone jogs, on the same legs),
his hips going up and down a tenth of a metre, his chest a little over his feet, elbows square, his arms going straight forward and back, never across him, and hanging nearer his ribs than when he runs (`jogArmsOut`), his hands in easy fists, his foot swinging through low to where it lands; the reach, the high heels and the lean come with the pace (`strideFor`'s `fast`).
He's in no hurry (`cadence`), and a weight to get going and to stop: every push builds up and eases off into the pace he's after
(`ent.push`, `PACE_EASE`), as his turns do.
Over all of that lies what the forces on him do to him (`moveBody`, set by `HERO_MOVES.body`). It comes from one number, the load he
feels as the simulation moves him: nothing in free flight, two to four times his weight on a web. He's loose and
gathered while the strand still hangs in a curve; as it snaps tight the pull runs down him, shoulder, hips, knees, feet,
each a moment after the last, stretching him out while his weight drops on and is hauled back; his free limbs swing on as
weights on joints, held to the pose by muscle that braces under load; and let go, everything springs back up. A steady
pull leaves him exactly in the pose. How much a limb gives is up to his muscles, read off the pose itself (`firmLeg`, `firmArm`): legs pulled in are held firm and go round
with him as one block; stretched out, and most of all on a long web, he gives himself over to the pull in one line. Nothing swings to
and fro on its own. **What makes him alive under all that** (`SUPPLE`, set by `body.supple` and `body.steady`) is that he doesn't just take it, as a
doll would, its trunk one block, its head thrown about by its chest and every joint moving with every other. His back is
a chain: a third bone in the small of it (`heroTrunkSkin`, `layBack`) lets it bend in a curve, and his hips tuck under him as his knees come
up (`workHips`). A change of pose starts there and runs outwards, elbows and knees after shoulders and thighs, hands and feet last
(`passedOn`). His head is the steadiest part of him, held near level on where he's going and round into a turn before he's in it
(`steadyHead`). And he's never quite still: on a long way down he goes on drawing back until the kick lets it go (`heldOn`), and
what's free of him balances (`balance`). **Off the web** the same goes for his own weight (`body.weight`): he looks half a second ahead (`lookAhead`) and gets
his feet under him to land, or up ahead of him for a wall; his legs give to the landing and push back up; jumping, he leaves the ground
at once, as the button asks, but is drawn bending and pushing with his feet still down for a tenth of a second (`jumpLag`; the camera waits with him); and he leans into
setting off and back against stopping. **Jumping** (`hopPose`), he goes up off the foot that's down with the other knee driven ahead, or off both from
standing, gathers in over the top and opens again for the ground: the leg he'll run on from reaching, or both feet out ahead of him if you've
let the stick go. Landing to a stop (`startSettle`, `settlePose`) his feet stay just where they land; he stops over them, sinks for a sixth of a second and pushes himself
back up. Landing at a run he sinks onto the leading leg and comes up out of it over a few quick, short steps (`stride.quick`). **Landing fast** (over 22 m/s across the ground), he sticks a web from each hand to the floor behind him and they stop
him within a few metres. With the stick held he isn't stopping: he turns side on and skids, one web out behind him from his
trailing hand (`poses.brakeRun`), losing only what he has over a run, and the leg that trailed swings through into his first stride.
**On foot** (`js/hero-stride.js`), a stride starts from the floor. A foot that's down stays where it came down, however he speeds up,
slows or turns over it (`placeStride`), so everything else follows from that: his leg only reaches so far, so past a walk he has to leave
the ground between steps, and the faster he goes the longer he's off it. That's how he does 15 m/s on legs that take hardly three steps a second
(`cadence`). His hips carry his weight: down onto the leg and up off it running, vaulting over a straight one walking.
He comes down on his heel at a walk, nearly flat at a run, and pushes off his toes; his hips turn with his legs and his chest against
them; he looks into a turn before he's round it, and leans into it by how hard it is. Setting off, the leg that's further back steps
first; stopping, his feet stay where they stopped and step into his stance one after the other (`stepFeet`); landing, he
strides on from the foot that's ahead. The timing is an artist's (the walk, jog and sprint of the CC0
[Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html)); the shapes are his own (`HERO_MOVES.gait`). Each swing is ridden one of four ways,
picked as the web is thrown: usually legs trailing down the arc and kicked forward from the bottom on. Each way is two
poses (going down, going up) and its own timing for the change between them (`HERO_MOVES.swing`: where along the arc
the legs kick and the rest of him follows, and over how much of it), so the crouch can haul its web down at once while
the others take the whole arc. Riding it with both hands is kept for webs that go up close to overhead (within
`SWING_BOTH_TILT`), his two hands closing on it together over his head as it
catches, arms pulled all but straight by his weight, his shoulders square and his body hanging straight in line with it. On any web his hands are put on the strand itself
(`handsOnWeb`), climbing it too. Flung off one fast enough, he does a trick (`TRICKS`: the poses each goes through, and the turns laid on top). Which
one follows from how he got into the air. Letting go of a web leaves his feet swinging up ahead of him, so off a web he
always goes over backwards from the same shape: a quick tuck when the next web comes straight after, or, left to himself
for longer, one stretched-out backflip, a leap of faith (he falls head down, then zips himself out of it), or he
crouches in the air and keeps his balance by rolling his arms forwards like a swimmer's crawl (`flailPose`): five poses
make half a turn of it, and the other half is the same five with his arms, chest and head changed over, so that one arm
is always up as the other's down; his legs keep to their own sides, or he'd be pedalling. A swing that was turning spins him off it into a kick, on round the same way. Off his feet at a
run, or off the slingshot, with a long way to go, he goes over forwards with two twists; pushing off a wall, in a
forward tuck. After a trick come a flight or two with none (`TRICK_REST`), more before the same one again. Nothing to press: he goes by how long he's lately been left between webs and by the time there is before
the street. A move can be cut short at any moment
without a jump: his joints, his body and his hips each carry on from where they were, and a trick unwinds. Any pose can also lean him forward from the hips (`lean`): his pelvis and everything
above it tip about the hip joints with his back straight and his legs staying put, where bending the spine folds
him at the waist.
His crouch (the editors' 'Crouch' pose) is how he starts drawing the slingshot, both arms held out ahead along the webs
(forward and down for webs stuck to the floor ahead, up for ones high on a building); as he draws them back he leans
back against them, sat low on his heels with his feet braced out ahead. It is also how he **perches**: a double click of the stick within 6 m of a roof's edge sends him over to crouch on
it, facing out, both hands down on the roof between his knees, looking down, the camera looking down over it with him. The stick, a jump or another double click
stands him up.

All of his key poses, the numbers of his walk and run, how far the whole figure tips in some moves and the feel of
the motion are one table, `HERO_MOVES` (`js/spiderman.js`), shaped live in `pose-editor.html`: it runs this file's own
animation code on a made-up state, so you pick a move, drag its timeline (or play it, slowed down), stop on a pose and
bend his joints.

A shoulder's and a hip's three sliders there are not the game's three angles. The game turns such a joint sideways,
then about his upright, then forward, and with the middle turn at 90 degrees the other two are the same turn (the arm
could no longer be opened sideways). The sliders are forward, sideways and a twist about the limb's own length, which
never gets in the way of the other two; with no twist they are the game's own numbers. The editor works the game's
angles out of them each time one is moved (`ballSliders`, `ballAngles`); the game itself is as it was.

How far each of his joints goes before it looks unnatural is a table of its own, `JOINT_LIMITS`
(`js/joint-limits.js`). His elbows and knees are plain hinges, so an elbow pointing in at his ribs or a knee pointing
in or back comes from his shoulder or his hip, turned too far about the limb's own length. A shoulder or a hip
therefore has two ranges: how far the limb reaches each way round (twelve of them, like the hours of a clock), and how
far it may be turned in or out, which depends on where it points; a limb held nearly straight, where the turn hardly
shows, is let off some of it. The rest are how far the hinges, ankles, back and neck go. They're a gymnast's, not an
ordinary person's. The other half of `pose-editor.html` (Joint limits, `js/joint-limits-editor.js`) shows them on him
and sets them, by dragging; with his moves, whatever's past them is red on him and along the timeline, and it can go
through all his moves for the worst. They say which poses look wrong, and change none.

The game uses them on what comes between the poses. Two of them can both be fine and the way from one to the other not:
an arm turns the shortest way, and laid on the line of a web (`webArms`) it's swung there the shortest way too, and
neither knows about elbows, so for a moment one could point in at his ribs or his head with the forearm folding out.
While he's in the air or on a web, an arm on its way to a pose goes as far that way as an elbow can and then round by
the natural side (`keepElbow`). Once the webs have pulled his arms about, `keepElbows` sees to what's left: the arm
is swivelled about the line from his shoulder to his hand, so the hand stays put, to the nearest place an elbow can
be; it goes on from where the elbow was a moment ago, no faster than an arm could; and an arm a web would pull behind
his back is stopped 20 degrees past its reach and goes round by his side. An arm within its limits isn't touched, and
neither is a pose that was shaped past them, once he's in it. Hanging by both hands, the hands stay together over his head
when the web has gone by behind him, and stay on it as he throws the next one (`handsOnWeb`).

A pose held still shows its own ranges, so it can be nudged inside them by hand: under every slider a strip, green where
that joint is natural with the rest of him as posed; on him, the range of the arm or leg that's picked, moved by a ball
at its knee or elbow (the limb is carried there) and one at its foot or hand (it folds and turns about its length:
`createNudge`). An arm held by a web goes where the web does, so what moves it is his lean and his back.

The rest of how he moves: each joint follows its pose like a damped spring (quick, with a little overshoot and
settle); on a web he rides one of four ways, each a pair of poses (going down the arc, going up it) with the legs
snapping through at the bottom: the usual trail-then-pike; a crouch in which he draws the web down in front of him,
knees high and wide; a stride that ends in a high kick; and both hands on the web, arched with his legs trailing, then
one knee up (these three posed from pictures of him swinging); between webs he carries himself one of three ways, picked at each take-off (reaching for the next web, a
tucked float over the top of the arc, or swept back like an arrow), opening into a spread as he falls; a dive starts
as a swan dive and draws in to a dart at speed; hanging from one hand hitches that shoulder up; he leans into turns
and his head turns first towards where the stick points; a drop of 5 m or more with little pace lands on a knee and a
fist; and standing, he's at ease rather than to attention (the `stand` pose, its own move in the moves editor: it's laid
over what the walk leaves him at a standstill, so he fades out of it over his first steps, and sways and breathes on
top of it). That pose is only the moment he comes to a stop in, though: **left alone** (`js/hero-idle.js`), he goes straight on,
over a third of a second, into standing with his weight on one leg, looking about, and comes back to that between two others that take
turns: shifting his feet, and shaking his legs out. They're motion-captured (three Mixamo idles Jose picked, put on his joints by
`tools/build-hero-idle.mjs`; the files themselves aren't here, as Mixamo's may be used in a game but not handed on). Two of them are long, so they're
played in halves, cut where both his feet are down, and no round of it is over 10 s (`ROUNDS`); he looks at his watch in
the second half of the first. Each foot goes where the capture has it, but one that's on the floor stays there as one idle gives way to the next, and
gets to its new place by a step of its own or the next time it's lifted (`stepFeet`): only blended, both would skate. His stride, a jump or a web takes
over at once, a raised leg being put down from where it was. He points before he shoots: his web arm is turned onto
the stick point in a beat (`feel.webAim`) before the strand is seen to leave his wrist, and held on it while his body
turns to the web's line. The beat is only in what's drawn: the swing itself starts when it always did, so a longer
beat costs no responsiveness (the web starts springy, so he isn't hauled round by a strand that isn't there yet). The arm
goes onto that line and comes off it again through the front (raised or lowered about the shoulder, and out to the
side as far as the web is), never the short way round: so in the crouched swing, where the pose holds the web hand
low, he hauls the web down in front of his body instead of swinging the arm out sideways. On a web his body
hangs in line with it, so he leans over sideways to a web stuck to a building off to one side (`feel.webLean`: 1 all
the way, as it is; less and his body keeps nearer the line of his arc, his arm going out to the web instead).

A swing whose arc, as thrown, would take him into the street or a roof has its web taken in over the way down. Anyone
else would climb it hand over hand; he zips up it, with one pull. He hangs from it by one hand as his knees come up; that
elbow folds as his legs shoot out ahead of him; its fist comes down across him to the other hip, his chest turning and
bending a little after it; and he flies on up along the web, thrown, that fist still where it was on the web, until the other
hand catches it further up. That's the hand he rides the rest of the swing by, and the next web is from the free one. (It
was two pulls, one with each hand. However hard he pulled, he nearly stopped as they changed over, and that's what reads as
climbing. What makes it a zip is the flying: most of the web comes in after the pull is over.) His joints go on through the
poses in one line without coming to rest in each (`surgePose`), his shoulders by the shortest turn from one to the next: the
same arm can be written in quite different angles, and going from one set of numbers to another swung his elbows out and
back. For the same reason the arm on the web heads for each pose as it'll be seen there, its elbow already where an elbow
can be (`easePoseElbow`). It's his arm that brings the web in (`surgeUp`, `surgeIn`): none while he hangs from it straight,
then as the elbow folds and the fist comes down, so the fist stays where it has hold of the web and it's he who goes up past
it. That goes by when the poses are, wherever those are moved to. It takes in at least `least` metres, more than the street
asks for if need be, or there'd be no flying in it; beyond `most` the rest comes in evenly meanwhile. With under
`SURGE_HURRY` to go before the street he pulls at once instead of hanging first, and letting go in the middle he keeps the
speed it gave him. Hauled in while he swings on it, it swings him a little faster, and the pull is heard and shakes the web.
About to scrape the street anyway, it comes in evenly on top. When it's worth doing, how far, how long it takes and the rest
are `HERO_MOVES.surge`; the poses are `SURGE_POSES`, and all of it is a move in `pose-editor.html`.
Pulling at once skips the first two poses of it, and low down most zips are hurried ones (15 of 19 in a run of throws), so his
knees hardly came up in any of them. In a hurried one his legs and lean go through it a little behind his arms
(`SURGE_LATE`, `surgeLegs`) and have caught up by `SURGE_LEVEL`: the tuck is seen, and the web comes in as early as it did. Nor is
he in his flying pose any more, as he is on other webs till they pull tight (`stillFlying`): 70% of that, over the first of the zip,
flattened its tuck and any turn of his whole body set in `pose-editor.html`. The last pose is
played the other way round, being the other hand's, but for the turn of his whole body: that goes on the way it was (`surgeFrom`),
or he'd be whipped round by twice as much as his hands change.

**His fist keeps its place on the web.** However he pulls, on a zip, zipping up a swing's web or hauling himself along a second one, the hand
has one spot on the web and the web springs shorter above it, as elastic does. (It used to run down through his fist, and all that came through
hung below him: metres of it by the end.) So the knots and turns on it are counted from his fist while he has it (`gripOf`, `grip` in `layLine`),
as those near him sliding by would look like it running through his hand. When his other hand takes it further up, what was between the two hangs for a
moment and draws up (`hangLoose`, `LOOSE_BACK`).

**A loose web is a rope** (`js/loose-web.js`): that, and the end that always hangs below his fist. It's a row of points with weight, no further
apart than the web between them is long, that his hand holds only the top one of: so it hangs, trails and curls by itself, round his body and never
through the street. (It used to be laid as a straight piece on the tight part's line, and the two turned together like a tube.) Whatever web he lets go
of, a swing's, a zip's, both of a double or a slingshot, or the two that brake a landing, springs back to what it's stuck to
with what hung from it drawn up after it (`freeWeb`). No physics library: only this one thing needs simulating, and it's a few
dozen points while there's something loose, and nothing otherwise.

There's also rooftop landings, tricks between webs, a zip that goes from a reaching pose to a hauled-through one (two
poses with their own timing and a tip of the whole figure, `HERO_MOVES.zip`; no spin; how far the elbow of the arm he pulls with bends on the way from the one to the other is
`zip.bend`, 0 for an arm that stays straight, as the two poses say nothing of what's between them), a camera that orbits around him and won't pass
through buildings, a speed-based field-of-view kick, and a synthesized *thwip*.

Add `?debug` to the URL to expose the simulation as `window.spiderDebug` (the play tests use it).

**The same speed at any frame rate.** The city is stepped by the frame's time cut to 50 ms, so below 20 frames a
second it runs in slow motion. Spider-Man isn't: his simulation, and the camera on him, are stepped by the time the
frame really took, a slow frame in several equal steps of at most 50 ms (`stepSpiderMan` in `controllers.js`), up to
a quarter of a second (longer is a stall, and is dropped). He falls at 42 m/s on the clock at 60 frames a second or
at 7. Before, every frame slower than 50 ms lost him the difference, so the heavier the view, the slower he fell and
swung; a fall with the stick pushed took longer than the same fall hands off, only because moving across the city
makes for slower frames than dropping straight down.

## Street lights at night

Only the few dozen street lamps nearest the camera are real lights (they light everything round them, cars and
Spider-Man included, with reflections). Past them, every lamp in the city has its light on the ground baked into one
top-down light map, worked out with exactly the same intensity, cone and falloff as the real lights, which the road,
road markings, sidewalks and curbs add where the real lights fade out. So the streets stay lit into the distance,
and a far street is never brighter than a near one: it's the same light, cross-faded over the same distances. How
bright and far-reaching the lamps are is `COBRA_LIGHT` (and `POINT_LIGHT_BOOST` / `POINT_LIGHT_REACH` for the
post-top globes) in `js/street-details.js`, shared by both. On top of the lamps the ground gets a faint, even night
glow (the light of a whole city's windows, shopfronts and signs, `uCityGlow` in `js/tsl-materials.js`), so no stretch
between lamps goes black.

## Staying cool on a phone

A phone has no fan, so on touch screens the game does less where that doesn't show:

- it draws 60 frames a second at most however fast the screen, or 30 with the battery saver on: tap the frame counter
  at the top left (`FramePacer` in `js/device.js`). Computers draw as fast as their screens;
- the sun's shadows (`js/sun-shadows.js`) are drawn at half the detail (1536 x 1536 for each of the near and far maps, still
  finer than the picture), the far map only every fourth frame, or as soon as the view leaves what it covers, and lamp posts,
  signals and other small props cast shadows only into the near one (`NEAR_SHADOW_SIZE` in `js/scene-culling.js`);
- the wet street doesn't mirror the buildings and signs above it (screen space reflections, `js/main.js`). They need two
  more pictures of the whole view, at four samples a pixel, and seven passes of their own. Lamps still shine in the water, and wet
  ground keeps more of its own colour instead (`MIRROR` in `js/tsl-materials.js`);
- the glow round lights is made in five small passes rather than three.js's twelve (`js/glow.js`), with weights fitted to
  look the same;
- the panels are plain tinted glass, without the blur worked out afresh from the city behind them every frame.

On every device only the part of the city that can be seen is drawn (`js/scene-culling.js`). The map is split into 64 m
squares, and those outside the view or behind the buildings are left out each frame: the buildings' own boxes make up
a skyline round the camera (`js/skyline.js`), and what's behind them and below it is hidden. As the view
changes, what comes into it takes the place in memory of what left, so only the difference is sent to the graphics chip
(`Pool`). Lamp posts and signals turn to
simpler shapes some way off (`mesh.userData.farGeometry`). Road markings are split up the same way. That's about a sixth of the vertices, in under half the draws.
Cars and people behind the buildings aren't drawn either (its `movers`), and people far off or out of sight are stepped
only every second to fourth frame, by the time gone by (`framesApart` in `js/pedestrian-system.js`).
The buildings' small parts (ledges, water towers, fire escapes, awnings) are put in round the camera as it moves, one kind a
frame; the shadow maps get those, and the view just the patches of them that can be seen (`js/city-details.js`).
The near shadow map draws only the cars, people and rooftop details whose shadows can fall into what it covers
(`nearParts` in `js/sun-shadows.js`). The big buildings' shadows are drawn from stand-ins in 250 m pieces, set up once
while loading, and a square kilometre of them too far off to matter is switched off whole.

On every device the shadow maps hold no colour picture (nothing looks at it) and take one pass each, and the city isn't
drawn while the full map covers it.

## Tests

```sh
node --test tests/*.cjs tests/*.mjs
```

`tests/spiderman.test.cjs` covers the ray casts, anchor choice, the rope constraint, press-by-press swinging down a
synthetic avenue, landing, wall climbing and crawling, wall runs, tap zips, corner whips and turning zips, the slingshot, gliding, rooftop spawning
and camera clipping.

What only shows over a long time, or for a few frames, is looked for by letting the game play itself (`tools/motion-check`; needs
Playwright with its Chromium, and Python 3 with NumPy and Pillow, but no server). A made-up player swings him through made-up
streets by the game's own controls, the same to the frame every time, and any version that's in git can be played, so one is laid
beside another:

```sh
node tools/motion-check/play.cjs before.json --version v169     # 6 plays of 100 s; --seeds 12 for more
node tools/motion-check/play.cjs now.json                       # the files as they are
python3 tools/motion-check/report.py before.json now.json       # how often his arms go past the joint limits, how smoothly they move
node tools/motion-check/film.cjs strip.png 1,86.93,5,2 --versions v169,now   # what one of those moments looks like
node tools/motion-check/stand.cjs strip.png                     # left alone for 50 s, then sent off: if his feet slide or a joint jumps, and pictures
node tools/motion-check/boot.cjs phone.png                      # the whole game at phone size: errors, and a picture
node tools/motion-check/editors.cjs                            # he stays in sight in all the editors, on a phone (--out folder for pictures)
```

The report lists the worst moments with what to film them by (seed,time; then how many pictures, one every how many frames,
and from which side). The numbers say where to look and the film whether it's really wrong: neither is enough alone.

## Credits and license

City, renderer and everything except the Spider-Man mode: [mrdoob/slop-newyork](https://github.com/mrdoob/slop-newyork)
(MIT, see [LICENSE](LICENSE)). Geographic data: NYC Open Data and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
(ODbL). Third-party data and dependencies keep their own licenses.

Spider-Man is a trademark of Marvel. This is an unofficial fan project, not affiliated with or endorsed by Marvel
or Sony.
