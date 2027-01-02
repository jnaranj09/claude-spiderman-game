import * as THREE from 'three/webgpu';
import { lineMaterial, lineGeometry, looseGeometry, fanGeometry, layLine, layAlong, layWall, heldAt, fallenApex } from './web-line.js';
import { ISLAND_BOUNDS, streetZ } from './city-config.js';
import { PersonRig, createSpiderSuitMaterial, createInkOutlineMaterial, setSuitStyle, PERSON_BONES } from './pedestrians.js';
import { edgeMove, edgeShape } from './hero-edge.js';
import { HAND_NAMES, bindHero, changeHeroBody, handShare, heroGeometry, heroJoints, heroSkeleton, layHand, wristOf, writeHeroBones } from './hero-body.js';
import { RAD, turnFrom, keepReach } from './joint-limits.js';
import { WEB } from './web-style.js';
import { clearLoose, createLoose, looseAt, moveLoose } from './loose-web.js';
import { FOOT, BALL, cadence as strideCadence, strideFor, runShare, strideAt, phaseAt, footAt, hipsAt, reach, armsAt, rolled } from './hero-stride.js';
import { CHANNELS as IDLE_CHANNELS, JOINTS as IDLE_JOINTS, HIPS as IDLE_HIPS, FEET as IDLE_FEET, createIdle, stepIdle, stopIdle } from './hero-idle.js';

// js/spiderman.js
// Spider-Man: his own skinned body (hero-body.js) in a procedurally painted suit, posed by forward kinematics, and an
// arcade web-swinging controller.
//
// The swing is a real pendulum (gravity + an inextensible rope, solved as a distance constraint), with two
// tricks layered on top to keep it readable and easy to play:
//  1. The web is ray cast against the actual building colliders, so its end and the fan it leaves sit on a real
//     facade or roof edge. The pendulum's pivot, though, is that anchor pulled most of the way back over the
//     player's line of travel: the rope still visibly ends on the building, but the swing carries along the
//     street instead of slamming sideways into the wall the web hit.
//  2. One press, one web: he stays on it for as long as the button is held, swinging back and forth like a real
//     pendulum, and lets go when it is released (best on the way up the far side). The next swing takes a new
//     press. The stick (or W/A/S/D) only steers and pumps.
// A quick tap of the button zips a web straight ahead and yanks him forward (it works over open ground too); flying
// into a wall at speed runs along it (or up it) instead of stopping dead, and a slow touch sticks to it to crawl.

// m/s². Three times real gravity: he has weight. Falls gather speed fast, a swing drops hard into its arc, and he hangs
// only a moment at the top of a jump. (Much above 30, the web's soft catch and the glide want retuning: their tests fail)
const GRAVITY = 30;
// His kicks were set under a gravity of 22, and are tied to it here so that he's heavier without reaching less far.
// HEAVY scales what works against gravity over a distance (the push down a swing): a swing climbs as high as it did.
// KICK scales what throws him up against it (jump, zip hop, the fling off a web, wall jump): the same heights, in
// less time. What isn't tied to it (running, top speed, how fast webs fly, the dive's pull) is as it was
const HEAVY = GRAVITY / 22;
const KICK = Math.sqrt(HEAVY);
const MAX_SPEED = 48;            // m/s
const RUN_SPEED = 15;           // m/s, on foot (the strides get longer, not quicker: see cadence)
const GROUND_TURN_RATE = 7;      // rad/s: the fastest he turns to face the stick on the ground, standing or walking...
const RUN_TURN_RATE = 3.8;       // ...and at a run, when he has all his speed to bring round
const GROUND_TURN_EASE = [3, 5]; // 1/s: how he eases into where the stick points, barely pushed and pushed right over...
const GROUND_TURN_START = 16;    // 1/s: ...and how quickly a turn gets going
// How the stick is read against a camera that follows him round, on foot (see steerOnFoot)
const STICK_STILL = [0.05, 0.3]; // rad: a thumb isn't quite still: less than this is no move, pushed right over; and more on top the nearer the middle
const STICK_BACK = 0.4;          // rad: coming back towards straight up, how much of a move it takes to be read against the camera as it is now...
const STICK_FLICK = [4, 12];     // rad/s: ...as it is in no more than a flick, a thumb moving this fast
const AIR_TURN_RATE = 1.5;       // rad/s while swinging or falling
const WEB_RANGE = 115;           // m
const WEB_FLIGHT_MIN = 0.05;     // s: the least the strand is seen to take flying out, once it has left his wrist (see webShown)
const WEB_AIM_ROUND = 0.9;       // how much longer than the feel's webAim he takes to point at the web, with his arm all the way round from it (see webArms)
const GRIP_SPEED = 10;           // 1/s: how fast an arm takes to the line of the web it holds, or comes off it to its pose
const SECOND_HAND = 0.2;         // s: how long the other hand takes to join the first on the web, riding it with both...
const SECOND_HAND_LEAD = 0.1;    // ...and how long before the strand lands it sets off
const SECOND_HAND_BELOW = 0.042; // m: how far down the web from the first it takes hold (just under it: any further, and that arm is visibly the more bent)
                                 // (where the pose keeps the arm on the web: see aimWebArms)
const ZIP_AIM_TIME = 0.06;       // s: the same for a zip, which pulls at once: the arm points, then the strand shows
const ARC_WEB = 60;              // m: the web length a swing prefers high up...
const ARC_WEB_SHORT = 30;        // ...and low down
const ARC_FLAT = 0.55;           // rad above level the web prefers high up (~32 degrees)...
const ARC_STEEP = 1.1;           // ...and low down (~63 degrees)
const ARC_LOW = 4;               // m above the street where he's "low"...
const ARC_HIGH = 40;             // ...and where he's "high" (between the two, everything slides)
const ZIG_MARGIN = 4;            // m: a chosen-hand swing ends at least this far short of the facade...
const ZIG_REACH = 9;             // m: ...and carries him at most this far across
const ZIG_SHARE = 0.33 / KICK;   // the pivot's share of that: the swing and the flight after it carry him the rest (less of it under a
                                 // heavier gravity, which swings him across faster: the flight then carries him as far as it did)
const DOUBLE_BOOST = 1.4;        // the release fling of a double web, against a single one
const SCRAPE_PENALTY = 1.2;       // score lost per metre an anchor's arc would dip below the street
const COURSE_RATE = 0.9;         // 1/s: how fast that smoothed line of travel follows the real one
const COURSE_SNAP = 0.6;          // rad: a line of travel this close to the grid counts as along the street
const NEAR_SIDE = 0.7;           // score lost per metre the anchor lies across the street
const FACING_PENALTY = 14;       // score lost by a facade turned straight at him
const ROD_RATE = 6 * KICK;       // 1/s: how fast moving in towards the anchor turns into swinging, as a web catches
const ROPE_CATCH = 0.45;         // s: the web is springy this long as it catches, then rigid
const ROPE_SOFT = 80;            // 1/s²: its springiness as it starts to take his weight...
const ROPE_STIFF = 600;          // ...firming up to this
const ROPE_MAX_STRETCH = 3;      // m
const SWING_TURN_SPEED = 1.5;    // m/s back along the swing before he turns to face the other way
const AIR_LEAN = 0.45;           // rad: how far forward he leans flying at speed
const PIVOT_PULL = 0.95;         // share of the anchor's sideways offset the pendulum pivot moves back over the path
const RELEASE_BOOST_UP = 5.5 * KICK;
const RELEASE_BOOST_FWD = 5.0;
const RELEASE_UP_MAX = 15 * KICK;  // m/s: the most upward speed a release leaves him with
const RELEASE_RISE = 0.5;        // a held swing lets go once he's up past this (cosine of ~60 degrees) on the far side
const RELEASE_LIFT_CEILING = 68; // m above the street: the release's upward fling fades out towards this height
const DIVE_GRAVITY = 48.4 / GRAVITY; // gravity multiplier while diving (a dive pulls at 48 m/s², whatever a fall does)
const DIVE_MAX_FALL = 60;        // m/s
// (how fast he crawls a wall, his stride and how he turns on it: HERO_MOVES.crawl)
const WALL_RUN_MIN_SPEED = 9;    // hitting a wall faster than this runs along / up it
const WALL_RUN_STEER = 3.5;      // how fast the stick turns a run across the wall's face (1/s)
const WALL_RUN_BRAKE = 7;        // m/s² a run loses with the stick let go (until he stops and clings on)
const WALL_RUN_MAX = 30;         // m/s, running down a wall
const WALL_RUN_DRAG = 0.6;       // m/s² a run loses anyway, the stick held the way he runs
const WALL_RUN_STOP = 4.5;       // m/s: slower than this he's out of steam, and clings on
const CRAWL_GRIP = 9;            // 1/s: how quickly a crawl gets to the pace the stick asks for, and stops
const CLING_SPEED = 5;           // m/s: the most he still slides along a wall at as he takes hold of it...
const CLING_GRIP = 4;            // 1/s: ...slowing this quickly at first...
const CLING_TIME = 0.55;         // s: ...and as a crawl does by now
const CLING_TURN = 6;            // 1/s: how quickly his body comes down onto the wall as he does,
const CLING_SNAP = 11;           // ...and his arms and legs reach out for it (a crawl's own are HERO_MOVES.crawl.snap)
const CORNER_OPEN = 0.5;         // how much of the way round to looking along the wall the camera gives up going round one
const CORNER_SEE = 4.5;          // m: how far ahead along a wall he's seen to be coming to a corner of the building
const CORNER_ON = 0.6;           // m: how far short of its edge he starts to go round, and how far past it he's round
const CORNER_GAP = 0.42;         // m: how far from the edge he goes round it, as far as he is from any wall
const CORNER_TURN = 9;           // 1/s: how quickly he turns to the next face in an inside corner
const VIEW_EASE = 4.5;           // 1/s: how gently the camera tilts up or down a wall, slides along it, and draws back
const VIEW_ROUND = 3.6;          // 1/s: ...and round to look along it
const ROOM_BACK = 14;            // m: how far behind him along a wall the camera looks for room to follow him in
const VIEW_OVER = 1.5;           // m: nearing the top of a wall, the camera levels out over this much of it...
const VIEW_OVER_TIME = 0.6;      // s: ...and as much more as he climbs in this
const CAMERA_SOFT_TIME = 0.9;    // s: how long it goes on following him gently, off the wall
const WALL_ZIP_CONE = 1.75;      // rad: a stick within this of the way he's crawling zips along the wall; past it he jumps off
const WALL_JUMP_OUT = 12;        // m/s away from the wall jumping off it...
const WALL_JUMP_UP = 7 * KICK;   // ...and upwards
const GROUND_JUMP = 12.5 * KICK; // m/s up, jumping from the ground (about 3.5 m high)
const TAP_TIME = 0.2;            // s: a press shorter than this is a tap (web zip)
const ZIP_PUSH = 14;             // m/s forward per zip
const ZIP_MAX_SPEED = 44;
const ZIP_PULL_TIME = 0.25;      // s: the zip's push builds up over this long instead of all at once
const ZIP_LIFT = GRAVITY + 38 * KICK; // m/s² upward during the pull (38 more than gravity, at a gravity of 22): a small hop up, as if he hauled
                                 // himself up the web; a fall is softened, never stopped dead
const ZIP_SOFT_CAP = 32;          // m/s: the speed by which a zip's push has faded to almost nothing
const ZIP_RISE = 9.5 * KICK;     // m/s: the upward speed the pull lifts him to (about 3 m of height)...
const ZIP_RISE_UP = 6 * KICK;    // ...and up to this much more for a web aimed steeply up
const ZIP_AIM_LOW = 0.7;         // how far up (rise per metre ahead) a zip aims from the street...
const ZIP_AIM_HEIGHT = 30;       // ...levelling out by this height
const ZIP_CHAIN = 3;             // zips in a row before he has to land, swing or touch a wall
const ZIP_BELOW = 8;             // m: how far under his feet a roof, ledge or street light can be for a zip to stick to it
const ZIP_RANGE = 90;            // m
const SLING_PAIR = 0.09;          // s: from the ground, the other web button joining within this makes a slingshot
const SLING_REACH = 60;          // m: how far ahead the slingshot's webs look for something to stick to...
const SLING_RISE = 18;           // ...preferring a point about this far above him
const SLING_BACK_SPEED = 1.6;    // m/s backing away from the anchors (stick fully down), slowing as the webs stretch
const SLING_EASE = 9;            // 1/s: how quickly he gets going (and stops), rather than all at once
const SLING_DRAW = 2;            // m: the furthest he can pull the webs back: a few steps, about two seconds
const SLING_MIN_DRAW = 0.3;      // m: let go short of this and the webs just drop
const SLING_LAUNCH_MIN = 16;     // m/s at a short pull...
const SLING_LAUNCH_MAX = 46;     // ...and drawn all the way back
const SLING_SIDE_SPEED = 1.4;    // m/s stepping sideways with the stick, swinging the aim round the other way
const SLING_TURN_MAX = 9;        // rad/s: the fastest he turns to where the camera looks
const SLING_POINT = 0.07;        // s: his arm comes round to where a web's going before it leaves his wrist
const SLING_RETHROW = 0.35;      // rad: the view turned this far from where a web was thrown, that hand throws it again...
const SLING_RETHROW_STEADY = 1.2; // ...once the view turns slower than this (rad/s)...
const SLING_RETHROW_FAR = 0.8;   // ...or has turned this far, however fast
const SLING_RETHROW_GAP = 0.17;  // s: one hand, then the other
const GLIDE_ANGLE = 0.12;        // rad: the shallow downward path of a glide, hands off (a sink of about 3.4 m/s)
const GLIDE_SPEED = 28;          // m/s: the speed a hands-off glide settles at
const GLIDE_DIVE = 0.55;         // rad: how much further the nose goes down with the stick pushed on
const GLIDE_CLIMB = 0.4;         // rad: how far up it comes with the stick pulled back
const GLIDE_STALL = 14;          // m/s: near this the wings can't hold the nose up and it drops
const GLIDE_PITCH_RATE = 1.6;    // rad/s: how fast the path follows the nose (slower near a stall)
const GLIDE_TURN = 1.6;          // rad/s banking round
const SWING_LONG_PUSH = 0.6;     // extra share of the push down the arc on a long web (none at 15 m, all of it from 45 m)
const WHIP_ANGLE = 2.5;          // rad: a held web with the stick this far off his line of travel (right back) takes him round a corner and back the way he came
// Asked for a turn (a web button with the stick to the side), he remembers it until the side street comes, for as long as
// the button's held and the stick stays that way: he keeps to the avenue meanwhile, swinging on if it's still far off
const TURN_ANGLE = 0.7;          // rad: the stick this far off the street he's going down asks for the next one on that side
const TURN_PRESS = 0.3;          // s: a button pressed this lately counts with a stick pushed over after it
const TURN_OVER = [1.1, 0.12, 42]; // on a web with its button already down: a stick this far over (rad), for this long (s), with the street this near (m), asks too
const TURN_REACH = [60, 85];     // m: how far ahead that street can be: as far as he gets in...
const TURN_TIME = 1.8;           // s: ...this long, at least and at most (an avenue's blocks are about 80 m long)
const TURN_WIDTH = 6;            // m: the narrowest gap that's a street
const TURN_AHEAD = 0.42;         // s: how long before he starts to turn he throws the web...
const TURN_SWING = 0.55;         // s: ...and with longer than this to go, he swings on first
const TURN_STRAIGHTEN = 2.5;     // rad/s: how quickly he's back in line with the avenue, if he was drifting off it
const TURN_SLIDE = 6;            // 1/s: how quickly the web he's on is brought in line with the avenue
const TURN_CLEAR = 3.5;          // m: what he leaves between himself and the far side of the street
const TURN_RADII = [18, 15, 12, 10, 8]; // m: how wide he goes round: the widest of these that fits
const TURN_LOW = 14;             // m: lower than this he comes up a little as he goes round
const TURN_ON = 0.28;            // s: how long he flies on out of it before his next web, if the button's still held
// Asked for from far enough off, on a web, he keeps that web and throws a second from his free hand, to the building on the
// inside of the turn a little way down the new street: the two together sweep him round wide, and he swings on on the new
// one (see REDIRECT). Any nearer there's no room for that, and he whips round the corner itself
const REDIRECT_TIME = 0.86;      // s: how long he takes round, at speed...
const REDIRECT_RADIUS = [16, 28]; // m: ...as wide as that makes it, at least and at most
const REDIRECT_AIM = 0.12;       // s: he points...
const REDIRECT_TIGHT = 0.2;      // s: ...and the web's tight
const REDIRECT_SPARE = 0.1;      // s: more than that off as he asks counts as far enough
const REDIRECT_EARLY = 0.55;     // s: ...and as soon as this before he has to, if the web he's on is at the end of its arc
const REDIRECT_SPEED = 20;       // m/s: slower than this he always takes the corner
const REDIRECT_STEEP = 18;       // m/s: rising faster than this (at the end of a short web), he takes the corner instead...
const REDIRECT_REGAIN = 200;    // m/s²: how quickly he's back to the pace he keeps, coming round
const REDIRECT_RISE = 12;        // m/s: ...and coming round he levels out to no more than this
const REDIRECT_KEEP = 0.88;      // of the speed he came in at: he goes round at no less
const REDIRECT_SWAP = 0.36;      // of the way round: lets the old web go
const REDIRECT_UP = [19, 15, 11, 8]; // m above him: where the new web sticks (the highest of these there's building for)...
const REDIRECT_DEEP = [15, 21, 10, 27]; // m: ...how far down the new street...
const REDIRECT_OVER = [11, 28];  // m: ...and what he swings on under: how far on past the turn, and how high
const REDIRECT_SHORT = 0.62;     // how far on (and across) he gets, coming round, for each metre he flies: see redirectTurned
const REDIRECT_WHIRL = 3;        // every so many of them, he spins once round the new web as it takes him...
const WHIRL_TIME = 0.62;         // s: ...in this long, for the usual time round
// The other web button tapped, not held, on a web: his free hand fires a web for a short, hard pull, and lets it snap off. The stick to
// a side, it yanks him that way; ahead or centred, it's up in front of him and he hauls himself over. The web he's on never lets go
const TUG_STICK = 0.5;           // rad: the stick this far off the way he's going is to the side...
const TUG_BACK = 2.4;            // ...and this far, back: no pull that way
const TUG_TAP = 0.13;            // s: near a corner, how long a press is given to turn out a tap before it's a turn
const TUG_SNAP = 0.5;            // s: when he lets go of it
const TUG_REACH = [7, 60];       // m: how near and how far what it sticks to can be
const YANK_FAR = 9;              // m: how far to the side he's yanked...
const YANK_CLEAR = 3.5;          // m: ...never nearer than this to what's there...
const YANK_LEAST = 1.5;          // m: ...and not at all with less room than this
const YANK_QUICK = 0.2;          // s: how long the pull takes to have him going, and...
const YANK_SLOW = 3.2;           // 1/s: ...how quickly he's in his swing's own line again after it
const OVER_HIGH = 9;             // m: how far up he hauls himself over something...
const OVER_UP = 0.62;            // s: ...in this long...
const OVER_DOWN = 1.15;          // s: ...and how long he takes to come down again into the same swing
// [aside (his left: 1), up, ahead]: which ways he looks for something for it to stick to, the best first
const YANK_WAYS = [[1, 0.45, 1.1], [1, 0.3, 0.55], [1, 0.8, 1.4], [1, 0.15, 1.1], [1, 0.3, 2.2]];
const OVER_WAYS = [[1, 1.6, 1.75], [-1, 1.6, 1.75], [1, 1, 1.75], [-1, 1, 1.75], [1, 0.9, 3], [-1, 0.9, 3], [1, 0.45, 1.75], [-1, 0.45, 1.75]];
const TURN_AFTER = 1.2;          // s: how long a stick still held as it was means straight down the new street
const WHIP_REACH = 32;           // m: how far ahead that corner can be...
const WHIP_RADIUS_MIN = 4;       // ...and how far across, in towards the turn: the radius he swings round it
const WHIP_RADIUS_MAX = 28;
const WHIP_GRAVITY = 0.3;        // share of gravity he feels whipping round (the web's a little above him)
const WHIP_LEVEL = 9;            // 1/s: how quickly he stops falling, or rising, as he goes into it
const WHIP_MIN_SPEED = 16;       // m/s: the least he goes round a corner at
const WHIP_DONE = 0.2;           // rad: lets go once he's heading this close to where the stick points
const CAMERA_LOCK = 0.8;         // s: the follow camera stays locked on after a whip, a vault onto a roof, a corner
const ZIP_TURN_MIN = 0.35;       // rad: a tap with the stick this far off his line of travel zips that way...
const ZIP_TURN = 0.8;            // ...turning his flight by up to this much
const ZIP_TURN_COST = 0.92;      // the share of his speed the turn keeps
const PELVIS_HEIGHT = 0.96;      // the body's pelvis above the feet, standing
const WALK_SPEED = 2.25;         // m/s: over the ground faster than this, he's jogging or running
const JOG_SPEED = 5;             // m/s: an easy run
// The stick a little way out walks him, up to this pace; further than this share of the way he goes over to a jog, this fast,
// since nobody walks or runs at the paces between, and all the way out it's still a jog. He walks again with it back this much more.
// Running's its own button (the glide's, on his feet: pressed once, see ent.running): from RUN_EASY up to RUN_SPEED
const STICK_WALK = 1.25, STICK_WALKS = 0.45, STICK_EASED = 0.07, STICK_JOG = 4.5, STICK_FULL = 7;
const SET_OFF = 6.5;             // m/s²: how fast he picks up pace to a jog, at most, and slows from one to a walk...
const PICK_UP = 12;              // ...and from there on to a run
const PULL_UP = 22;              // ...and how hard he stops from one
const PACE_EASE = [3, 5];        // 1/s: he eases into the pace he's after rather than hitting it, and into a stop; and every push builds up, four times as quickly
const RUN_EASY = 10;             // m/s: running, with the stick only just far enough out for it
const EASE_DOWN = 9;             // m/s²: how he comes down out of a run to a jog, the stick still held
const RUN_KEEP = 0.25;           // s: let go of the stick for longer than this, he's done running...
const RUN_READY = 3;             // ...but asked to run while he stands, he waits this long for it
// Landing at a run's pace or faster with the stick this far out, he runs on without being asked (see runIn), until it comes back in
// further than this for as long as RUN_KEEP
const RUN_ON = [0.9, 0.8];
const GAIT_CHANGE = 5;           // 1/s: how quickly he goes over from a walk to a run, all of him together: about a step (into it and out of it smoothly)
const BRAKE_MIN_SPEED = 22;      // m/s over the ground: landing faster than this, he webs the floor behind him to stop
const BRAKE_RATE = 9;            // 1/s: the share of his speed those webs take off every second...
const BRAKE_DECEL = 25;          // ...plus this much (m/s²): from 48 m/s he has stopped in a third of a second, within 5 m
const BRAKE_HOLD = 0.4;          // s: the least he holds the webs (and the pose) before letting go
// With the stick held on he isn't stopping, only shedding what he can't run at: he turns side on and skids, one web out
// behind him from his trailing hand, down to a run and straight on into it
const SKID_RATE = 3.2;           // 1/s: the share of what he has over a run that it takes off him every second
const SKID_TIME = 0.42;          // s: how long he skids before he's running again
const SKID_TURN = 1.15;          // rad: how far round to the side he turns
const SKID_LEAN = 0.24;          // rad: ...and how far he leans back against the web
const SKID_STICK = 1.75;         // rad: a stick this far off the way he's going isn't running on: he stops, with both webs
const PERCH_RANGE = 6;            // m: a double click of the stick this near a roof's edge perches him on it
const PERCH_DROP = 2;             // m: the least drop that counts as an edge
const PERCH_DOUBLE = 0.4;         // s: two clicks within this are a double click
const PERCH_SPEED = 9;            // m/s over to the edge
const PERCH_INSET = 0.35;         // m: how far in from the edge his feet are (his knees and head hang out over it)
const SLING_STEP_TIME = 0.26;     // s: one foot's step as he backs off drawing a slingshot...
const SLING_STEP_GAP = 0.03;      // ...with both feet down at least this long in between
const SLING_STEP_LIFT = 0.075;    // m: how high the foot comes
const SLING_STEP_AT = 0.13;       // m: how far a foot gets from where his pose wants it before it steps
const SLING_STEP_APART = 0.17;    // m: how near the other foot it can come down, side to side
const HERO_LANDING_FALL = 15 * KICK; // m/s: landing from a fall faster than this (a drop of 5 m or so), he lands on a knee and a fist
const SETTLE_SPEED = 7.5;         // m/s: landing slower than this, with no more wanted of him, he stops on the spot where his feet come down...
const SETTLE_FALL = 5;            // m/s: ...from more than a step down...
const SETTLE_TIME = 0.85;         // s: ...and this long after he's up again
const HERO_LANDING_HOLD = 0.6;    // s: and holds it this long (or until he's moving off)
// The tricks he does between webs. Each is a little choreography: the poses he goes through (`pose`: [when, one of
// HERO_MOVES.poses], `when` from 0 to 1, ready for the next web; 'from' is however he was as it began), and turns laid
// one on the other (`turn`: [axis, [when, degrees], ...]: x head over heels, + forwards; y about his own length; z over
// sideways). He turns fastest while he's tightest, slows as he opens out, and ends on whole turns. `time` is how long
// it takes (s); a big one can be done in as little as `least` (or TRICK_HURRY) of that.
// What he can do depends on how he got into the air, as it does for a gymnast. Letting go of a web is a high bar's
// flyaway: his feet are already swinging up ahead of him, so he goes on over backwards, and every trick off a web
// begins in the same shape (trickOff) and with the turn the swing gave him (`carries`: it starts already going).
// Running off a roof his arms go up and he goes over forwards
const TRICKS = {
  // Quick, off a web: fits before the next one, thrown straight after
  tuck: { time: 0.66, carries: true,
    pose: [[0, 'from'], [0.16, 'trickOff'], [0.34, 'trickTuck'], [0.56, 'trickTuck'], [0.74, 'trickStar'], [0.86, 'trickStar'], [1, 'trickOpen']],
    turn: [['x', [0, 0], [0.14, -22], [0.28, -78], [0.64, -295], [0.82, -346], [1, -360]]] },
  // (only off a swing that was turning: it carries that spin on)
  kick: { time: 0.62, carries: true,
    pose: [[0, 'from'], [0.17, 'trickKickIn'], [0.32, 'trickKickOut'], [0.74, 'trickKickOut'], [1, 'trickOpen']],
    turn: [['x', [0, 0], [0.3, -20], [0.75, -20], [1, 0]], ['y', [0, 0], [0.7, -318], [1, -360]], ['z', [0, 0], [0.35, 30], [0.75, 26], [1, 0]]] },
  // Big, off a web he isn't following with another at once: one long backflip, stretched out
  layout: { time: 1.4, big: true, carries: true,
    pose: [[0, 'from'], [0.08, 'trickOff'], [0.24, 'trickArch'], [0.8, 'trickArch'], [1, 'trickFall']],
    turn: [['x', [0, 0], [0.12, -32], [0.4, -165], [0.62, -228], [1, -360]]] },
  // (half of one, and there he stays, falling head down, loose, until he zips himself out of it: `zip`, when. With
  // nothing to zip to, he goes on round by himself)
  leap: { time: 1.5, big: true, carries: true, zip: 0.64, least: 0.62,
    pose: [[0, 'from'], [0.08, 'trickOff'], [0.26, 'trickFall'], [0.72, 'trickFall'], [1, 'trickOpen']],
    turn: [['x', [0, 0], [0.1, -26], [0.36, -165], [0.66, -196], [1, -360]]] },
  // (no trick at all, really: crouched in the air, arms spread, he keeps his balance by rolling them forwards. See
  // flailPose; `flails`: and he rocks a little more one time, less another)
  flail: { time: 1.6, big: true, floats: true, upright: true, flails: true, least: 0.52,
    pose: [[0, 'from'], [0.22, 'flail'], [0.78, 'flail'], [1, 'trickFlailOut']],
    turn: [['x', [0, 0], [0.3, -30], [0.75, -24], [1, 0]], ['z', [0, 0], [0.34, 6], [0.7, -6], [1, 0]]] },
  // Pushing off something (a wall, the top of one, a short slingshot): the same tuck, over forwards
  front: { time: 0.64, upright: true,
    pose: [[0, 'from'], [0.12, 'trickReach'], [0.27, 'trickTuck'], [0.54, 'trickTuck'], [0.7, 'trickStar'], [0.86, 'trickStar'], [1, 'trickOpen']],
    turn: [['x', [0, 0], [0.14, 24], [0.28, 85], [0.64, 292], [0.82, 345], [1, 360]]] },
  // Off his feet at a run, or off a slingshot, with a long way to go: stretched out, over forwards, with two twists
  twist: { time: 1.35, upright: true,
    pose: [[0, 'from'], [0.12, 'trickReach'], [0.27, 'trickPencil'], [0.66, 'trickPencil'], [0.8, 'trickStar'], [1, 'trickOpen']],
    turn: [['x', [0, 0], [0.14, 26], [0.45, 175], [0.8, 318], [1, 360]], ['y', [0, 0], [0.16, 10], [0.7, 655], [0.84, 712], [1, 720]]] }
};
const BIG_TRICKS = Object.keys(TRICKS).filter((name) => TRICKS[name].big);
const FLOAT_TRICKS = BIG_TRICKS.filter((name) => TRICKS[name].floats); // (those that need no spin to begin with, which is all he can go into in mid-flight)
const TRICK_SHARE = 0.75;         // how often he feels like one as he takes to the air, once he's had his rest from the last:
const TRICK_REST = [1, 2];        // so many flights with none in them, at least and at most, and one more if it was the same trick as before
const TRICK_HIGH = 1;             // s: (off his feet, only a drop at least this long counts as a flight)
const TRICK_SPEED = 20;           // m/s: and how fast that has to fling him
const TRICK_TURN = 0.5;           // rad/s: a swing turning at least this fast as he lets go spins him off it (one going straight turns at 0.35 at most, a steered one at 0.6 to 1.3)
const TRICK_RUN = 7;             // m/s: and how fast he has to run off a roof for the one he does off his feet
const TRICK_WAIT = 0.3;           // s: hands free for this long with nothing going on, he goes for one in mid-flight...
const TRICK_COAST = 0.8;          // s: ...or, if he's lately been left this long between webs, for a big one as he lets go
const TRICK_HURRY = 0.7;          // (a big one's shortest, as a share of its time)
const TRICK_SPARE = 0.15;         // s: what he keeps in hand above the street or a roof
const TUMBLE_OUT = 10;            // 1/s: how quickly he comes out of one that's broken off
const TUMBLE_MIDDLE = 0.16;       // m: he turns about his middle, this far above his hips
const AIR_STYLES = ['reach', 'float', 'arrow']; // how he carries himself between webs (see airPose)
const CROUCH_PELVIS = 0.5;        // m: the pelvis above the floor in it
const SWING_STYLES = ['tuck', 'stride']; // the other ways he rides a web (see nextSwingStyle)
const SWING_PUMP_SHARE = 0.5;    // the share of swings ridden the usual way: legs trailing down the arc, kicked forward up it
const SWING_POSES = { pump: ['swingPumpDown', 'swingPumpUp'], tuck: ['swingTuckDown', 'swingTuckUp'], stride: ['swingStrideDown', 'swingStrideUp'], layout: ['swingLayoutDown', 'swingLayoutUp'] };
const SWING_BOTH_HANDS = 'layout';       // the way of riding a web that holds it in both hands: only for one that runs up more or less overhead...
const SWING_BOTH_TILT = 0.35;    // rad: ...no further off to his side than this (off to one side, the far hand would be reaching across him for it)
const SWING_BOTH_SHARE = 0.4;    // and the share of those webs that he rides that way
const GAIT_SNAP = 19;            // how quickly his joints follow the walk and run cycle (the feel's Snap, if that's quicker): fixed, so a soft feel doesn't smooth his stride away
const GAIT_SETTLE = 0.72;        // and the damping they follow it with
const LANDING_SNAP = 17;         // and how quickly they give as he lands, which is a blow, not a change of pose...
const LANDING_STEPS = 0.8;        // how much quicker his steps are as he lands running...
const LANDING_STEPS_FADE = 3.2;  // 1/s: ...and how soon they're back to his own
const LANDING_SHOCK = 0.3;       // ...for this long after it (s; longer down on a knee, or held back by his webs)
const SETTLE_SNAP = 26;          // onto both feet and down over them...
const HOP_SNAP = 15;             // and through the shapes of a jump off the ground
const TRICK_SNAP = 20;           // and how quickly he goes from one shape of a trick to the next...
const TRICK_CARRY = 0.3;         // (and how much of a trick's first turn he has from the start, off a web: the rest builds on what the swing itself gave him)
const TRICK_EASE = 9;            // ...and, to begin with, into it
const SURGE_SETTLE = 0.86;        // zipping up his web, how firmly his joints stop where they're going: thrown there, and there they stay
const SHARP_SETTLE = 0.75;       // and the damping of both
const LET_GO_SPIN = 7;           // rad/s: the most his arms carry on with as they let go of a web
const SPLATS = 8;

const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------------------------------------------
// Model: his own body (hero-body.js) wearing the suit, as an ordinary skinned mesh on the city people's skeleton
// (pedestrians.js), posed by PersonRig.poseFK
// ---------------------------------------------------------------------------------------------------------------

// (lean is not a joint of its own: its x is how far the pose tips his whole upper body forward from the hips, back
// straight, his legs staying where they are, and its y how far it turns the whole of him, legs and all, to his left.
// See leanFromHips)
const JOINTS = ['spine', 'neck', 'shL', 'elL', 'shR', 'elR', 'hipL', 'knL', 'ftL', 'hipR', 'knR', 'ftR', 'lean'];

function buildSpiderManModel(scene) {
  const geometry = heroGeometry(); // (hero-body.js: one skin, for the rig's bones and those writeHeroBones adds)
  // An athletic build; no hair under the mask
  const rig = new PersonRig({ seed: 1, scale: 1.0, girth: 1.0, hair: 0, bind: heroJoints() });
  FOOT.long = rig.bind[PERSON_BONES.TOE_L].z / BALL; // (as long as his feet are made: js/hero-shape.js)
  const { skeleton, matrices } = heroSkeleton(rig);
  const mesh = new THREE.SkinnedMesh(geometry, createSpiderSuitMaterial(null, 'paint'));
  mesh.name = 'SpiderMan';
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.frustumCulled = false; // it moves far from its bind-pose bounds
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  // The cartoon's ink outline: the same skinned body again, pushed out along its normals and drawn from the inside
  const outline = new THREE.SkinnedMesh(geometry, createInkOutlineMaterial());
  outline.name = 'SpiderManOutline';
  outline.bind(mesh.skeleton, new THREE.Matrix4());
  outline.frustumCulled = false;
  mesh.morphTargetInfluences = outline.morphTargetInfluences = matrices.raised; // (his shoulders bunch up as his arms rise)
  scene.add(outline);

  // The entity's mesh: an empty anchor the controller manager moves around (the body is skinned in world space)
  const root = new THREE.Group();
  root.name = 'PlayerSpiderMan';
  return { root, mesh, outline, matrices, rig, waist: new THREE.Quaternion(), grips: [handShare('relaxed'), handShare('relaxed')], hands: [new THREE.Vector3(), new THREE.Vector3()],
    laid: [0, 1].map(() => ({ turn: new THREE.Quaternion(), share: 0 })) }; // (his hands on a wall: see holdWall)
}

// Puts him in another of his versions (js/hero-versions.js: { shape, sculpt, suit }), as he is and wherever he is: the same pose,
// on a new body, in its own suit
function changeSpiderMan(ent, version) {
  const { mesh, outline, rig, matrices } = ent.model, old = mesh.geometry, pose = rig.pose.slice(), bones = matrices.map((m) => m.clone());
  mesh.geometry = outline.geometry = changeHeroBody(version.shape, version.sculpt);
  rig.bind = heroJoints();
  FOOT.long = rig.bind[PERSON_BONES.TOE_L].z / BALL;
  bindHero(rig, mesh.skeleton); // (which poses him as he was sculpted: he's put back)
  rig.pose.set(pose);
  matrices.forEach((m, b) => m.copy(bones[b]));
  setSuitStyle(version.suit);
  old.dispose();
}

const _boneQ = new THREE.Quaternion();
const _boneT = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------------------------
// Webs: the strand from the hand to the anchor (js/web-line.js), and the fans that stay on the walls for a few seconds
// ---------------------------------------------------------------------------------------------------------------

let _strandMaterial = null;
function buildStrand(geometry = lineGeometry()) {
  _strandMaterial ||= lineMaterial();
  const mesh = new THREE.Mesh(geometry, _strandMaterial);
  mesh.frustumCulled = false;
  mesh.renderOrder = 997; // (seen through, as thin as it is far off: drawn over what's behind it)
  return mesh;
}

const _webEye = new THREE.Vector3(0, 1.2, -5); // from him to about where he's seen from: a web shot straight at a wall opens across the view
// Lays the strand from `from` to `to`. `fan`: 0 none (a piece between his hands), FLYING its end's in the air, STUCK it's on the wall
// with outward normal `normal` (a zero normal: round a lamp). `fall` (0..1): let go of, its fan sinks flat to the wall
const FLYING = 1, STUCK = 2;
function layStrand(mesh, from, to, fan, normal, hang = 0, shake = 0, fall = 0, grip = undefined) {
  mesh.userData.at = fan === STUCK ? to : null;
  layLine(mesh, from, to, fan, normal, _webEye, hang, shake, fall, grip);
}
function layLoose(mesh, rope) {
  if (rope.count < 2 || rope.length < 0.05) { mesh.position.set(0, -500, 0); return; }
  layAlong(mesh, (u, out) => looseAt(rope, rope.length * u, out), rope.length, _webEye);
}

function buildWebs(scene) {
  const group = new THREE.Group();
  group.name = 'SpiderWebs';
  const strand = buildStrand();
  // Parked out of sight (rather than hidden) so its pipeline compiles behind the loading screen
  strand.position.set(0, -500, 0);
  group.add(strand);
  // The other hand's, for a double web
  const strand2 = buildStrand();
  strand2.position.set(0, -500, 0);
  group.add(strand2);
  // (the rest of a second web that's caught on a corner on its way: see createSecond)
  const strand3 = buildStrand();
  strand3.position.set(0, -500, 0);
  group.add(strand3);
  // What hangs loose from the hand that has each of the first two, and the webs he has let go of, with what hung from those
  const more = (loose) => { const mesh = buildStrand(loose ? looseGeometry() : undefined); mesh.position.set(0, -500, 0); group.add(mesh); return mesh; };
  const loose = [more(true), more(true)], freed = Array.from({ length: FREED }, () => ({ line: more(), loose: more(true) }));

  // What a web leaves where it stuck
  const splats = [];
  for (let i = 0; i < SPLATS; i++) {
    const mesh = new THREE.Mesh(fanGeometry(), lineMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    mesh.position.set(0, -500, 0);
    mesh.frustumCulled = false;
    mesh.renderOrder = 997;
    group.add(mesh);
    splats.push({ mesh, life: 0, held: false, laid: '', struck: false, at: new THREE.Vector3(), normal: new THREE.Vector3() });
  }
  // The glide's web wings: a membrane from each wrist to the shoulder and hip, and one between the legs
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  wingGeo.setIndex([0, 1, 2, 3, 4, 5, 2, 6, 7, 2, 7, 5]);
  const wings = new THREE.Mesh(wingGeo, new THREE.MeshBasicNodeMaterial({
    color: 0x7a0d16, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide
  }));
  wings.frustumCulled = false;
  wings.position.set(0, -500, 0);
  group.add(wings);
  scene.add(group);
  return { group, strand, strand2, strand3, lines: [strand, strand2, strand3, ...freed.map((F) => F.line)], loose, freed, wings, splats, next: 0 };
}

// Wing corners from the posed skeleton: where each bone's joint is (indexed as PERSON_BONES)
const WING_BONES = [
  [3, 7],  // left shoulder (upper arm), left hip (thigh)
  [5, 11], // right
  [9, 13]  // ankles (feet)
];

function layWings(model, mesh, open) {
  const rig = model.rig;
  const a = rig.pose;
  const arr = mesh.geometry.attributes.position.array;
  // (a bone's pose holds its rotation and the translation that puts its bind-pose joint where the joint now is)
  const bone = (b, o) => {
    _boneQ.set(a[b * 8], a[b * 8 + 1], a[b * 8 + 2], a[b * 8 + 3]);
    _boneT.copy(rig.bind[b]).applyQuaternion(_boneQ).multiplyScalar(rig.s);
    arr.set([a[b * 8 + 4] + _boneT.x, a[b * 8 + 5] + _boneT.y, a[b * 8 + 6] + _boneT.z], o * 3);
  };
  for (let i = 0; i < 2; i++) {
    bone(WING_BONES[i][0], i * 3 + 1);
    bone(WING_BONES[i][1], i * 3 + 2);
    // (the wrist end unfurls out from the shoulder as the wings open)
    const sh = (i * 3 + 1) * 3, hand = model.hands[i];
    arr[i * 9] = arr[sh] + (hand.x - arr[sh]) * open;
    arr[i * 9 + 1] = arr[sh + 1] + (hand.y - arr[sh + 1]) * open;
    arr[i * 9 + 2] = arr[sh + 2] + (hand.z - arr[sh + 2]) * open;
  }
  bone(WING_BONES[2][0], 6);
  bone(WING_BONES[2][1], 7);
  // (between the legs, reaching only part way down to the ankles until fully open)
  for (const o of [6, 7]) {
    const hip = o === 6 ? 2 : 5;
    for (let k = 0; k < 3; k++) arr[o * 3 + k] = arr[hip * 3 + k] + (arr[o * 3 + k] - arr[hip * 3 + k]) * open;
  }
  mesh.geometry.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry queries against the city's building colliders (axis-aligned boxes, or oriented ones with `obb`)
// ---------------------------------------------------------------------------------------------------------------

function boxFrame(c) {
  const o = c.obb;
  return o
    ? { cx: o.cx, cz: o.cz, hx: o.hx, hz: o.hz, cs: o.cs, sn: o.sn }
    : { cx: (c.minX + c.maxX) * 0.5, cz: (c.minZ + c.maxZ) * 0.5, hx: (c.maxX - c.minX) * 0.5, hz: (c.maxZ - c.minZ) * 0.5, cs: 1, sn: 0 };
}

function footprintContains(c, x, z, pad = 0) {
  if (x < c.minX - pad || x > c.maxX + pad || z < c.minZ - pad || z > c.maxZ + pad) return false;
  if (!c.obb) return true;
  const f = boxFrame(c);
  const dx = x - f.cx, dz = z - f.cz;
  const lx = dx * f.cs - dz * f.sn, lz = dx * f.sn + dz * f.cs;
  return Math.abs(lx) <= f.hx + pad && Math.abs(lz) <= f.hz + pad;
}

// Slab test of a ray against a (possibly oriented) box; fills hit with the distance and the face normal
function rayBox(c, ox, oy, oz, dx, dy, dz, maxT, hit) {
  const f = boxFrame(c);
  const rx = ox - f.cx, rz = oz - f.cz;
  const lo = [rx * f.cs - rz * f.sn, oy, rx * f.sn + rz * f.cs];
  const ld = [dx * f.cs - dz * f.sn, dy, dx * f.sn + dz * f.cs];
  const lo3 = [-f.hx, c.minY ?? 0, -f.hz];
  const hi3 = [f.hx, c.maxY, f.hz];
  let tNear = -Infinity, tFar = Infinity, axis = -1, sign = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ld[i]) < 1e-9) {
      if (lo[i] < lo3[i] || lo[i] > hi3[i]) return false;
      continue;
    }
    const t1 = (lo3[i] - lo[i]) / ld[i];
    const t2 = (hi3[i] - lo[i]) / ld[i];
    const enter = Math.min(t1, t2), exit = Math.max(t1, t2);
    if (enter > tNear) { tNear = enter; axis = i; sign = ld[i] > 0 ? -1 : 1; }
    if (exit < tFar) tFar = exit;
    if (tNear > tFar) return false;
  }
  if (axis < 0 || tNear < 0.5 || tNear > maxT) return false; // starts inside, or out of reach
  const lnx = axis === 0 ? sign : 0, lny = axis === 1 ? sign : 0, lnz = axis === 2 ? sign : 0;
  hit.t = tNear;
  hit.nx = lnx * f.cs + lnz * f.sn;
  hit.ny = lny;
  hit.nz = -lnx * f.sn + lnz * f.cs;
  hit.top = c.maxY;
  return true;
}

// Street, sidewalk, park lawn, or the roof underfoot (a roof counts once the feet were at or above it)
function groundAt(controllers, x, z, fromY) {
  let ground = controllers.getGroundHeight(x, z, 'person');
  for (const c of controllers.nearColliders(x, z, 0.5)) {
    if (c.maxY > ground && c.maxY <= fromY + 0.75 && footprintContains(c, x, z)) ground = c.maxY;
  }
  return ground;
}

// The longest web whose arc still clears every roof, ledge and the street ahead of him along the swing (dir), with
// the hips CLEAR above them. The arc is sampled from where he is to well up the far side.
const ARC_CLEAR = 3.5;
const REEL_TIME = 1.0;           // s: the longest a web takes to be taken in to clear what's under the arc
const REEL_START = 0.4;          // s: how long the pull of that takes to build up as the web catches
const REEL_HASTE = 1.8;         // and how much quicker it then is, to make up for that
const SCRAPE_AHEAD = 0.25;       // s: how far ahead he looks for what he's about to scrape along
function clearRopeLength(controllers, web, p, dx, dz) {
  const piv = web.pivot;
  const ox = p.x - piv.x, oz = p.z - piv.z;
  const now = ox * dx + oz * dz;
  const latX = ox - dx * now, latZ = oz - dz * now;
  const lat2 = latX * latX + latZ * latZ;
  const far = web.length * 0.75;
  let best = Infinity;
  for (let k = 0; k <= 8; k++) {
    const s = now + (far - now) * k / 8;
    const x = piv.x + dx * s + latX, z = piv.z + dz * s + latZ;
    const g = groundAt(controllers, x, z, p.y);
    const room = piv.y - g - ARC_CLEAR;
    if (room < 2) continue; // as high as the anchor: a wall to run into, not a roof to clear
    best = Math.min(best, Math.sqrt(room * room + s * s + lat2));
  }
  return best;
}

// Zipping up his web. A swing whose arc, as thrown, would take him into the street (or a roof) has its web taken in
// over the down-swing (see the swing update): `need` is how much of it is still to come in. Anyone else would climb it hand
// over hand. He's strong enough to throw himself up it: one pull, his fist driven down past his hip, and he flies on up along the web
// till his other hand catches it further up, and that's the one he rides the rest of the swing by. (It was two pulls, one with each
// hand, stopping in between: that's climbing, however hard he does it.) It takes in at least `least` metres, or it wouldn't be flying,
// and no more than `most`; what's still to come in after that is worth another, with the hand that has it now.
// (its size, pace and poses are the moves' own: HERO_MOVES.surge), and what isn't worth one is still taken in evenly.
// `web.surge` is how far through it he is (0..1; -1: not in one), `surgeTake` how much web it takes in, `surgeShare` how much of him
// is in it (0..1), and `surgeRate` how fast it's coming in
const SURGE_WIND = 0.5;          // how much slower he goes gathering for it, out of whatever his legs were doing
function noSurge(web) { web.surge = -1; web.surgeLate = web.surgeFrom = 0; web.surgeTake = 0; web.surgeShare = 0; web.surgeRate = 0; }
// How much of its web is in, `u` of the way through it. It's his arm that lifts him, so it comes in as his fist comes down and
// not before: his fist stays where it has hold of the web, and it's he who goes up past it, the web springing shorter above him. None while he hangs from a straight arm;
// then as that elbow folds (fist at his shoulder), faster as he drives it down to his hip; and the most of it he flies, thrown, with
// that fist still where it was on the web, slowing till the other hand has it. When that is, his poses say (surgeWhen), and his joints get to each of
// those a moment late
const SURGE_FOLDED = 0.1, SURGE_DOWN = 0.36; // how much of it is in by the time his fist's at his shoulder, and at his hip
const _surgeStroke = [0, 0, 0, 0];
function surgeStroke() {
  const C = HERO_MOVES.surge, when = surgeWhen(), late = 2 * SURGE_SETTLE / Math.max(6, C.snap) / Math.max(0.2, C.beat);
  const S = _surgeStroke;
  S[0] = Math.max(0, Math.min(0.6, when[1] + late));
  S[1] = Math.max(S[0] + 0.05, Math.min(0.75, when[2] + late));
  S[2] = Math.max(S[1] + 0.05, Math.min(0.9, when[3] + late));
  S[3] = Math.max(S[2] + 0.05, 1 - 0.25 * Math.max(0.05, Math.min(0.8, C.reach)));
  return S;
}
function surgeIn(u) {
  const [from, folded, down, over] = surgeStroke();
  if (u <= from) return 0;
  if (u >= over) return 1;
  // (the speed it's going at with his fist at his shoulder, and at his hip)
  const a = SURGE_FOLDED / (folded - from), b = (SURGE_DOWN - SURGE_FOLDED) / (down - folded), c = (1 - SURGE_DOWN) / (over - down);
  const atFolded = 2 * a * b / (a + b), atDown = 2 * b * c / (b + c);
  return u < folded ? eased(u, from, folded, 0, SURGE_FOLDED, 0, atFolded) : u < down ? eased(u, folded, down, SURGE_FOLDED, SURGE_DOWN, atFolded, atDown) : eased(u, down, over, SURGE_DOWN, 1, atDown, 0);
}
// (from a at `from` to b at `to`, going at `going` and `coming` a unit there)
function eased(u, from, to, a, b, going, coming) {
  const span = to - from, x = (u - from) / span, left = 1 - x;
  return a * left * left * (1 + 2 * x) + b * x * x * (1 + 2 * left) + span * x * left * (going * left - coming * x);
}
// Goes on with it, and says how much web comes in now. `room`: about how long he has before he's on what's under him, as he's falling now
const SURGE_HURRY = 0.75;        // s: with less room than that he doesn't hang from it first, but pulls at once
// ...but his knees still come up to his chest: near the street most of his zips are hurried ones, and the tuck was over before his legs
// had got to it. So then his legs, and how he leans, are a little behind his arms in it (as a share of the zip), and have caught up with
// them by SURGE_LEVEL. When the web comes in is his arm's doing, so that's as early as it was
const SURGE_LATE = 0.25, SURGE_LEVEL = 0.75;
function surgeLegs(web, u) {
  const from = surgeWhen()[1];
  return web.surgeLate > 0 && u >= from ? Math.max(from, u - web.surgeLate * (1 - smoothstep01((u - from) / Math.max(0.1, SURGE_LEVEL - from)))) : u;
}
function surgeUp(ent, need, room, dt) {
  const C = HERO_MOVES.surge, web = ent.web;
  let taken = 0;
  if (web.surge < 0) {
    if (need >= C.minHaul && !web.double && !ent.second.on && !web.passedBottom && web.swingTime > 0.05) {
      web.surge = room < SURGE_HURRY ? surgeWhen()[1] : 0;
      web.surgeLate = web.surge > 0 ? SURGE_LATE : 0;
      if (web.style === SWING_BOTH_HANDS) web.style = ent.lastSwingStyle = 'pump'; // (from here on it's one hand at a time)
      web.surgeTake = Math.min(Math.max(C.least, Math.min(need, Math.max(C.least, C.most))), Math.max(0, web.length - 6));
      web.targetLength = Math.min(web.targetLength, web.length - web.surgeTake);
    }
  } else {
    const was = web.surge, now = was + dt / C.beat * (was < C.kneesAt ? SURGE_WIND : 1);
    taken = web.surgeTake * (surgeIn(Math.min(1, now)) - surgeIn(was));
    web.surgeRate = taken / Math.max(dt, 1e-3);
    const heard = surgeStroke()[1] - 0.06; // (as his fist comes down; and the web's shaken by it, see webShake)
    if (was < heard && now >= heard) { ent.plucked = 0; if (typeof ent.onWebPull === 'function') ent.onWebPull(); }
    web.surge = now;
    if (now >= 1) {
      web.surge = -1;
      // The hand that caught it further up is the one he has it by now, and the next web's from the other. (But if that one's busy with
      // a second web, the first keeps it)
      web.surgeFrom = web.side;
      if (!ent.second.on) { web.side = -web.side; ent.nextSide = -web.side; }
    }
  }
  if (web.surge < 0) web.surgeRate = 0;
  const want = web.surge >= 0 ? 1 : 0;
  web.surgeShare = Math.max(0, Math.min(1, web.surgeShare + Math.sign(want - web.surgeShare) * dt / Math.max(want ? C.ease : C.easeOut, 0.02)));
  return taken;
}
// Where in it he is. `side`: the hand he pulls with (1 his left, -1 his right), the web's own. How far its fist has come down to his hip
// (`pull`), and the other hand gone on the web further up (`reach`), each 0..1. How much each of the two has hold of it (`grip`,
// `caught`): only ever both for the moment it changes hands. And how far ahead of the web's coming in he's thrown (`heave`)
const _surgeAt = { side: 1, pull: 0, reach: 0, grip: 1, caught: 0, heave: 0 };
function surgeAt(web) {
  const C = HERO_MOVES.surge, u = Math.max(0, Math.min(1, web.surge)), up = Math.max(0.05, Math.min(0.8, C.reach));
  _surgeAt.side = web.side > 0 ? 1 : -1;
  _surgeAt.pull = smoothstep01((u - C.shootAt) / Math.max(0.05, C.swapAt - C.shootAt));
  _surgeAt.reach = smoothstep01((u - 1 + up) / up);
  // (closing on it over most of that, not snatched onto it from where its pose has it)
  _surgeAt.caught = smoothstep01((u - 1 + up) / (up * 0.8));
  _surgeAt.grip = 1 - smoothstep01((_surgeAt.reach - 0.6) / 0.35);
  _surgeAt.heave = surgeIn(u) - u;
  return _surgeAt;
}
// The poses he goes through in it, and when (0 to 1): he hangs, his knees come up, his legs shoot out as he pulls, and he flies up it
// with that fist at his hip and the other hand going up. The last is the one he rides on in, until he's back to the swing's own, and
// it's the other way round: by then it's the other hand that has the web
const SURGE_POSES = ['swingSurgeCaught', 'swingSurgeKnees', 'swingSurgeShoot', 'swingSurgeSwap', 'swingSurgeAgain', 'swingSurgeRide'];
const SURGE_WHEN = ['', 'kneesAt', 'shootAt', 'swapAt', 'againAt', ''];
const _surgeWhen = SURGE_POSES.map(() => 0);
function surgeWhen() {
  const C = HERO_MOVES.surge, last = SURGE_POSES.length - 1;
  _surgeWhen[0] = 0; _surgeWhen[last] = 1;
  // (in order, whatever the settings)
  for (let i = 1; i < last; i++) _surgeWhen[i] = Math.max(_surgeWhen[i - 1] + 0.02, Math.min(1 - 0.02 * (last - i), C[SURGE_WHEN[i]]));
  return _surgeWhen;
}

// The building in front of a wall contact, to find how high the wall goes
function wallTopAt(controllers, x, y, z) {
  let top = -Infinity;
  for (const c of controllers.nearColliders(x, z, 0.5)) {
    if (y + 0.2 >= (c.minY ?? 0) && y < c.maxY && footprintContains(c, x, z, 0.05)) top = Math.max(top, c.maxY);
  }
  return top;
}

const _hit = { t: 0, nx: 0, ny: 0, nz: 0, top: 0 };
const _dir = new THREE.Vector3();

// Horizontal clearance to the facades on either side, for keeping swings in the middle of the street canyon.
// Returns how far the middle of the canyon lies to the left (negative: to the right), or 0 in the open.
function canyonCentreOffset(controllers, cx, cy, cz, fx, fz) {
  const lx = fz, lz = -fx;
  const reach = 45;
  let left = reach, right = reach;
  for (const c of controllers.nearColliders(cx, cz, reach)) {
    if (c.maxY < cy + 2) continue;
    if (rayBox(c, cx, cy, cz, lx, 0, lz, left, _hit)) left = _hit.t;
    if (rayBox(c, cx, cy, cz, -lx, 0, -lz, right, _hit)) right = _hit.t;
  }
  return left < reach && right < reach ? (left - right) * 0.5 : 0;
}

// Ray casts a fan of candidate web directions, ahead and up, favouring the side the next hand swings from.
// Returns the best anchor on a real building surface, or null over open ground (parks, rivers, low rooftops).
// `strict`: the player chose this hand, so only that side counts (the other one only if there's nothing at all on
// it), and no preference for the near side. Which side is which is then the left of (sideX, sideZ), the course he's
// on, not of his exact line of travel (after a swing out to the left he's still flying a little leftwards, and a fan
// of rays to the right of that would find the left side of the street ahead)
function findAnchor(controllers, cx, cy, cz, fx, fz, side, out, ground = 0, strict = false, sideX = fx, sideZ = fz) {
  const lx = fz, lz = -fx; // the figure's left, for a heading (fx, fz)
  const candidates = controllers.nearColliders(cx + fx * 40, cz + fz * 40, 85).filter((c) => c.maxY > cy + 7);
  if (!candidates.length) return null;
  let best = null, bestScore = -Infinity;
  // What sort of web suits his height, sliding smoothly from one to the other: low down there's no room for a long
  // arc (it would swing him through the street), so a short web, steeply up and only a little ahead, to climb;
  // high up, a long one far ahead and low, for a long arc
  const reach = Math.max(0, Math.min(1, (cy - 1.3 - ground - ARC_LOW) / (ARC_HIGH - ARC_LOW)));
  const wantLength = ARC_WEB_SHORT + (ARC_WEB - ARC_WEB_SHORT) * reach;
  const wantAngle = ARC_STEEP + (ARC_FLAT - ARC_STEEP) * reach;
  const elevations = [0.35, 0.45, 0.55, 0.7, 0.85, 1.2, 1.7, 2.4];
  // (0.05: almost along a wall he's right up against, to a point on it ahead)
  const laterals = [0.05, 0.15, 0.4, 0.7, 1.05];
  for (const pass of strict ? [true, false] : [false]) {
    if (strict && !pass && best) break;
    for (const s of [side, -side]) {
      for (const lat of laterals) {
        for (const elev of elevations) {
          _dir.set(fx + lx * lat * s, elev, fz + lz * lat * s).normalize();
          let tBest = WEB_RANGE, found = false, nx = 0, ny = 0, nz = 0;
          for (const c of candidates) {
            if (rayBox(c, cx, cy, cz, _dir.x, _dir.y, _dir.z, tBest, _hit)) {
              tBest = _hit.t; nx = _hit.nx; ny = _hit.ny; nz = _hit.nz; found = true;
            }
          }
          if (!found) continue;
          const hx = cx + _dir.x * tBest, hy = cy + _dir.y * tBest, hz = cz + _dir.z * tBest;
          const rise = hy - cy;
          const ahead = (hx - cx) * fx + (hz - cz) * fz;
          if (rise < 7 || ahead < 5) continue;
          // (strict, first pass: only hits on the chosen side of the screen)
          if (pass && ((hx - cx) * sideZ - (hz - cz) * sideX) * side < 0.5) continue;
          // The bottom of the arc this web would swing through: keep it low in the street canyon (~10 m up), where
          // swinging looks best, rather than climbing a little higher with every web until the buildings run out
          const bottom = hy - tBest * 0.94;
          // (and an arc that would dip into the street is far worse: the web would have to be taken in while he
          // swings, which shows)
          const scrape = Math.max(0, ground - bottom);
          // Facades along his way (an avenue's sides) beat ones turned towards him (the end of a block ahead)
          const facing = ny > 0.5 ? 0 : Math.abs(nx * fx + nz * fz);
          // ...and the near side of the street beats the far one (alternating hands only tips an even choice)
          const across = Math.abs((hx - cx) * lx + (hz - cz) * lz);
          const angle = Math.atan2(rise, Math.hypot(hx - cx, hz - cz));
          const score = -Math.abs(tBest - wantLength) * 0.25 - Math.abs(angle - wantAngle) * 12
            - Math.abs(bottom - ground - 12) * 0.3 + ahead * 0.3 * reach + (s === side ? 2 : 0) - facing * FACING_PENALTY
            - (strict ? 0 : across * NEAR_SIDE) - scrape * SCRAPE_PENALTY
            - (ny > 0.5 ? 3 : 0); // a facade reads better than a roof edge
          if (score > bestScore) {
            bestScore = score;
            best = out;
            out.x = hx; out.y = hy; out.z = hz;
            out.nx = nx; out.ny = ny; out.nz = nz;
            out.side = pass ? side : s;
          }
        }
      }
    }
  }
  return best;
}

// Keeps the follow camera out of the buildings: swinging and climbing put Spider-Man right against the facades,
// where an unobstructed chase camera would end up inside them. Pulls `camera` in along the line from `target`.
function clipCameraToBuildings(controllers, target, camera) {
  const dx = camera.x - target.x, dy = camera.y - target.y, dz = camera.z - target.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.5) return false;
  const ux = dx / dist, uy = dy / dist, uz = dz / dist;
  let t = dist;
  const midX = (camera.x + target.x) * 0.5, midZ = (camera.z + target.z) * 0.5;
  for (const c of controllers.nearColliders(midX, midZ, dist * 0.5 + 1)) {
    if (c.maxY < Math.min(camera.y, target.y)) continue;
    if (rayBox(c, target.x, target.y, target.z, ux, uy, uz, t, _hit)) t = _hit.t;
  }
  if (t >= dist) return false;
  const keep = Math.max(0.6, t - 0.45);
  camera.set(target.x + ux * keep, target.y + uy * keep, target.z + uz * keep);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Entity
// ---------------------------------------------------------------------------------------------------------------

// Everything the controller simulates (no meshes): also what the unit tests drive
function createSpiderManState(x = 0, y = 0, z = 0, heading = 0) {
  const pose = {};
  for (const name of JOINTS) pose[name] = { x: 0, y: 0, z: 0 };
  return {
    type: 'spider',
    label: 'Spider-Man',
    pose,
    position: new THREE.Vector3(x, y, z),
    velocity: new THREE.Vector3(),
    heading,
    speed: 0,
    state: 'ground', // 'ground' | 'air' | 'swing' | 'wall' (crawling) | 'wallrun' | 'sling' (drawing a slingshot) | 'whip' (round a corner)
    web: {
      phase: 'none', // 'none' | 'shooting' | 'attached'
      anchor: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      // A double web (both buttons): the second anchor, on the other side of the street
      double: false,
      anchor2: new THREE.Vector3(),
      normal2: new THREE.Vector3(),
      headTip: new THREE.Vector3(),
      distance2: 0,
      splat2: null,
      // Where the body hangs towards: the anchor, or between the two of a double web
      aim: new THREE.Vector3(),
      // Fired from a chosen hand (L or R) rather than the automatic web: swings out towards that side
      chosen: false,
      towardX: 0, // (across the street, towards that side)
      towardZ: 0,
      pivot: new THREE.Vector3(),
      tip: new THREE.Vector3(),
      length: 0,
      targetLength: 0,
      travelled: 0,
      shotTime: 0, // seconds since he fired (see webShown)
      aimTime: 0,  // and how long he points before the strand leaves his wrist
      distance: 0,
      side: 1,
      splat: null,
      swingTime: 0,
      // How he rides this web ('pump': legs trailing on the way down, kicked forward from the bottom on; or one of
      // SWING_STYLES), and where on the arc he is (-1 well before the bottom .. 0 the bottom .. 1 well up the far side)
      style: 'pump',
      arc: -1,
      passedBottom: false,
      caught: false,
      turned: false, // has swung back (hanging on past the top of the arc)
      rising: false,
      // Zipping up the web as it's taken in: see surgeUp
      surge: -1, surgeLate: 0, surgeFrom: 0, surgeTake: 0, surgeShare: 0, surgeRate: 0,
      loose: null, // (m of it hanging from his hand: null, as much as there is; the moves editor sets it, where he stays in one place)
      // Whipping round a building's corner: the heading that ends it, and how far he has turned so far
      whip: false,
      whipYaw: 0,
      whipTurned: 0,
      whipRadius: 0,
      dirX: 0,
      dirZ: 1
    },
    // The quick forward web of a tap (drawn for a moment, while it yanks)
    zip: { time: -1, anim: -1, side: 1, last: 0, anchor: new THREE.Vector3(), tip: new THREE.Vector3(), normal: new THREE.Vector3(), cooldown: 0, pull: 0, rise: ZIP_RISE,
      targetSpeed: 0, chain: 0 },
    nextSide: 1,
    webHeld: false,
    webSpent: false, // this press already threw its web
    wantL: false,    // the hands asked for since the press (L, R, or both: a double web)
    wantR: false,
    pressAir: false, // whether this press began in the air (only then can a tap zip)
    stickYaw: null,  // where the stick points (camera-relative), while it's pushed
    stickRef: null,  // the camera's direction the stick is read against (see the update), and the stick's own angle
    stickAngle: 0,   // when it was pushed that way
    stickSpeed: 0,   // (how fast the thumb is moving it round, rad/s, and how fast he is turning to it on foot: see steerOnFoot)
    turnRate: 0,
    push: 0,                 // m/s²: how hard he's picking up pace on foot, or slowing (see PACE_EASE)
    courseX: Math.sin(heading), // his line of travel, smoothed
    courseZ: Math.cos(heading),
    pressTime: 0,
    second: createSecond(),
    // A turn he's been asked for: the side (1 his left), the street he's on and the one he's turning into (yaw), the corner
    // and the middle of the circle he'll go round it on; and, after it, how long the stick still means that new street
    turn: { on: false, side: 1, yaw: 0, to: 0, x: 0, z: 0, width: 0, cx: 0, cz: 0, radius: 0, stick: 0, after: 0, over: 0, fresh: false, slide: false, line: 0, far: false, since: Infinity, had: 0 },
    webCooldown: 0,
    webRetry: 0,
    groundTime: 0,
    // Wall contact: outward normal, how high it goes, time on it, the direction of travel when it was hit, the
    // crawl direction in the wall's plane (the body's up while crawling) and how fast the stick is moving him
    // ...and a web pulled along it: speed (fading) and direction (the figure's left, up) of the pull, and whether
    // this press has been used on the wall already (and the face he's on, for the camera to swing round a corner)
    // (perched: turned round on the wall to look out over the street. perchTurn: how far round he is, 0 .. 1)
    wall: { nx: 0, nz: 0, faceX: 0, faceZ: 0, top: 0, time: 0, tx: 0, tz: 0, ux: 0, uy: 1, uz: 0, move: 0, dash: 0, dashS: 0, dashV: 1, perched: false, perchTurn: 0, perchSide: 1,
      used: false,
      // (how fast he's crawling, to his left and up; how much he's still sliding from a run or a jump onto it, 1 .. 0;
      // how far he has yet to turn to face the wall he's on, having come onto it round an inside corner; and the outside
      // corner he's on his way round: see crawlRound)
      vs: 0, vu: 0, slide: 0, lag: 0, lagSpeed: 0,
      // (how near one he is, 0 .. 1)
      cornering: 0,
      round: { on: false, s: 0, edge: 0, gap: 0, length: 0, x: 0, z: 0, nx: 0, nz: 0, tx: 0, tz: 0, dir: 1 } },
    // His hands and feet on the wall as he crawls (left hand, right hand, left foot, right foot): see holdWall
    hold: { on: 0, near: 0, along: 0, limbs: [0, 1, 2, 3].map(() => ({ by: new THREE.Vector3(), turn: new THREE.Quaternion(), toes: new THREE.Quaternion(), n: new THREE.Vector3(), push: new THREE.Vector3(), free: 1, share: 0, down: false })) },
    // Running along / up a wall: direction (in the wall's plane) and speed
    // (side: which way his chest turns sliding along it, +1 or -1 round the wall's normal from the way he's going)
    wallRun: { dx: 0, dy: 1, dz: 0, speed: 0 },
    // Landing at speed: a web from each hand to the floor behind him holds him back (time: seconds since they stuck,
    // -1 without them)
    brake: { time: -1, anchors: [new THREE.Vector3(), new THREE.Vector3()], tips: [new THREE.Vector3(), new THREE.Vector3()],
      splats: [null, null], from: 0, hand: 0 },
    lastSwingStyle: 'pump',
    // A hard landing on a knee and a fist: seconds since it (-1: none)
    landing: -1,
    // (for the look: how his joints are moving, for their springiness; how he carries himself through this flight;
    // how far he's banked into a turn; and what he was doing a frame ago)
    poseSpeed: null,
    // His arms on the web (see webArms). For each: how much of the way it's turned from its pose onto the line of the
    // web it holds (and how fast that's changing), and how it was last seen; how fast its shoulder is turning; and for
    // hands that share a web (see handsOnWeb), how much of the way there the second is, how far each is from where its
    // pose has it (`off`, in his chest's frame), and how much of that is left once they've let go
    armAim: {
      shot: Infinity,
      zip: Infinity,
      each: [0, 1].map(() => ({ weight: 0, speed: 0, at: new THREE.Vector3(), held: false, off: new THREE.Vector3(), shown: new THREE.Quaternion(), turn: new THREE.Vector3(), el: 0, elSpeed: 0, kept: false, ask: new THREE.Vector3(), way: new THREE.Vector3(), lean: new THREE.Quaternion(), line: new THREE.Vector3(), fold: new THREE.Vector3(), roll: 0, want: new THREE.Quaternion(), room: 0 })),
      spin: [new THREE.Vector3(), new THREE.Vector3()],
      second: 0, top: 0, from: new THREE.Vector3(),
      busy: false,
      back: 0
    },
    airStyle: 'reach',
    bank: 0,
    animState: 'ground',
    animHeading: heading,
    // Perched on a roof's edge (a double click of the stick near one): on his way over to it (going), crouched there
    // looking down (on), where, and the time left for a second click to make a double
    perch: { going: false, on: false, x: 0, z: 0, heading: 0, click: 0, time: 0 },
    // Stepping off a roof's edge into a swing: how long ago he began (-1: he isn't), and from where (see startEdge)
    edge: { time: -1, side: 1, run: false, wait: 0, lead: 0, sure: 0, yaw: 0, began: 0, y: 0, high: 0, lift: 0, outX: 0, outZ: 1, edge: 0, fresh: false, view: false, posing: false, feetOn: false, at: new THREE.Vector3(), from: new THREE.Vector3(), pace: new THREE.Vector3(), turn: new THREE.Quaternion(), wasTurn: new THREE.Quaternion(), pose: {}, last: {}, move: edgeShape(), feet: [new THREE.Vector3(), new THREE.Vector3()], off: [new THREE.Vector3(), new THREE.Vector3()] },
    flip: 1,
    trick: 'tuck', trickSide: 1, trickTime: 1, // (which one, turned which way, and how long it takes: see startTrick)
    trickFrom: null, // (and the pose he went into it from)
    bigTrick: '',   // the last of the big ones
    tookOff: false, // off his feet, and nothing since
    showy: false,   // he feels like a trick this flight; and how many more he'll do without, and the last one he did
    trickRest: 0, lastTrick: '',
    trickSeed: 0,   // (what makes one flail unlike another)
    wentX: 0, wentZ: 0, // m/s: his speed over the ground a frame ago
    turnBent: 0,    // rad: how far his back's curved up to the web in one
    turnPull: 0,    // g: how hard the web's pulling him round to the side (+ to his left): see hardTurn
    swingTurn: 0,   // rad/s: how fast the swing he's on is turning (+ to his left)
    freeTime: 0,    // s: with his hands free and nothing going on
    flown: -1, coast: 0.6, // s: since he let go of the last web; and how long he's been left between webs lately
    landIn: Infinity, wallIn: Infinity, wallOn: 0, // s: till he comes down, or meets a wall, as he's going; and how squarely
    // Off the ground on his own legs: jumping, which knee leads (1 his left, -1 his right), whether he ran into it; whether
    // he's going to run on as he lands (0 .. 1); and landing to a stop, s since he came down, how hard, and his braking (m/s²)
    hop: { on: false, lead: 1, ran: false }, goesOn: 0, settle: { time: -1, hard: 0, brake: 0, lead: 1 },
    pushed: Infinity, pushFrom: 0, pushDip: 0, pushLag: 0, pushBelow: 0, // s: since he pushed off; from how high; how much he bends for it (0 .. 1), and m: how far behind himself that has him, at most and now
    impact: 0,      // how hard he has just come down, or been caught by his web (0 .. 1), for the follow camera to take up (see cameras.js)
    crouch: 0,
    // (for the look: how far off the floor a running stride's flight has him, and how firmly his feet are placed)
    footLift: 0,
    footing: 0,
    // (and how far the whole figure tips into a walk or a run, how much of his feet's rise and fall his body follows,
    // and the level it otherwise glides at)
    gaitPitch: 0,
    footBob: 1,
    gaitShare: 0,
    plantLevel: 0,
    // (and his stride: how much of him's in it, how high it has his hips, where he's looking round a turn, and where each
    // foot is over where the stride alone would have it. See placeStride)
    stride: { on: 0, hips: 0, look: 0, foot: 0, turned: 0, sunk: 0, quick: 1, quickWas: 1, low: 0, run: 0, going: 0, runWas: 0, asked: 0, was: false, lastShare: 0, speed: 0, last: null, feet: [0, 1].map(() => ({ set: false, down: false, x: 0, z: 0, yaw: 0, pitch: 0, toes: 0, rise: 0, at: new THREE.Vector3(), off: new THREE.Vector3() })) },
    runPhase: 0,
    climbPhase: 0,
    bodyQuat: new THREE.Quaternion(),
    // (how he's carried, before any somersault, and how fast that's turning; and the somersault: how far round it he is,
    // how fast, and, broken off by a web or a landing, the angle he comes out of it to. See turnBody)
    carryQuat: new THREE.Quaternion(),
    carrySpin: new THREE.Vector3(),
    tumble: { trick: 'tuck', side: 1, on: false, angle: [0, 0, 0], speed: [0, 0, 0], to: [0, 0, 0] }, // (each of the trick's turns, rad)
    // Moved bodily in an instant (over a parapet, round a corner): how far, for the figure and for the camera to take up
    // smoothly, each in its own time (see easeHips, and cameras.js)
    jolt: new THREE.Vector3(),
    cameraJolt: new THREE.Vector3(),
    still: createIdle(), // (what he does standing about, see hero-idle.js)
    alive: createAlive(), // (his back, hips and head, see SUPPLE)
    body: createBodyForces(), // (and what the swing's pull does to him: see moveBody)
    hips: { state: 'ground', at: new THREE.Vector3(), off: new THREE.Vector3(), speed: new THREE.Vector3() },
    pelvisOffset: new THREE.Vector3(0, PELVIS_HEIGHT, 0),
    onWebShot: null,
    onWebPull: null, // (called at each pull up his web)
    plucked: 9, // s since the last of those
    // Tilt for the follow camera (-1 look down .. 1 look up): up or down the wall he's crawling or running
    cameraPitch: 0,
    // Seconds left of the follow camera locked on behind him (whipping round a corner, and a moment after)
    cameraLock: 0,
    // How far he has turned the view himself (rad), stepping round a slingshot's webs, that the camera hasn't taken up yet
    cameraTurn: 0,
    cameraSide: 0,
    // (and how much of its usual distance it has there, back along the wall behind him)
    cameraRoom: 1,
    // How far the follow camera has pulled back for the wall (0 .. 1: on it), see cameras.js
    cameraFar: 0,
    // (how fast those three are changing; how gently the camera follows him round, 0 .. 1: on a wall; and how far it's
    // to turn ahead of him, rad: towards the face he's about to crawl round a corner onto)
    viewSpeed: { cameraPitch: 0, cameraSide: 0, cameraFar: 0, cameraRoom: 0 },
    cameraSoft: 0,
    cameraLead: 0,
    // For the swing cam's height: above the street, how far up the swing he is, and whether he's swinging
    // ('swing'), still climbing off the ground ('launch') or neither ('off')
    altitude: 0,
    swingRise: 0,
    swingLookUp: 0,
    launching: true,
    swingCam: 'off',
    // On a swing's web right now: the swing cam lifts for a moment each time this goes false in mid-air (a let-go)
    swingOnWeb: false,
    // The swing camera's up: leans (gently) with his body along the web while he swings, world up otherwise
    swingUp: new THREE.Vector3(0, 1, 0),
    // The slingshot: a web from each hand to something ahead (left hand, right hand), how far they've flown, how far
    // he has pulled them back, and the time left for the other button to join the first (from the ground)
    sling: {
      phase: 'none', // 'none' | 'shooting' | 'set'
      anchors: [new THREE.Vector3(), new THREE.Vector3()],
      normals: [new THREE.Vector3(), new THREE.Vector3()],
      tips: [new THREE.Vector3(), new THREE.Vector3()],
      splats: [null, null],
      flying: [false, false],
      distance: [0, 0],
      travelled: [0, 0],
      thrown: [0, 0], // the way he was aiming as each was thrown (a heading)...
      yaw: 0,         // ...and is now: where the camera looks
      turnRate: 0,
      again: 0,       // time until a hand can throw its web again
      x: 0,           // where his last step put him
      z: 0,
      draw: 0,
      backSpeed: 0, // how fast he's backing off and stepping to his right (m/s)
      sideSpeed: 0,
      wait: 0
    },
    // His arms along the slingshot's webs (see armsToWebs): how much of the way, and for each the web it's on, the way
    // it pointed before it swung to that one (and how long ago), and how it lies (upper arm, forearm: in his chest's frame)
    webArms: {
      weight: 0,
      each: [0, 1].map(() => ({ at: new THREE.Vector3(), from: new THREE.Vector3(), now: new THREE.Vector3(), t: 1, upper: new THREE.Vector3(), fore: new THREE.Vector3() }))
    },
    // His feet as he backs off drawing a slingshot (see stepFeet): each planted where it came down until it steps.
    // `off` is how far each is from where his pose has it
    feet: {
      stepping: false,
      placed: false,
      since: 0,
      sink: 0,
      midX: 0,
      midZ: 0,
      vx: 0,
      vz: 0,
      out: [0, 0],  // rad: how far each is turned out, standing about
      each: [0, 1].map(() => ({ x: 0, z: 0, fromX: 0, fromZ: 0, t: -1, off: new THREE.Vector3() }))
    },
    // Gliding on the web wings under his arms: on, how far the wings are out (for the look), the bank of a turn and
    // the nose down of a stick pushed on (-1 flaring .. 1 diving)
    gliding: false,
    glideHeld: false,
    glidePresses: 0,
    // (and on his feet the same button has him run: on, and how much longer without the stick)
    running: false,
    runFor: 0,
    ranIn: false, // (running since he landed at that pace, and not by the button)
    glide: 0,
    glideBank: 0,
    glidePitch: 0,
    glidePath: null,
    diving: false,
    diveClicks: 0,
    cameraTargetOffset: new THREE.Vector3(0, 1.3, 0),
    chaseDistance: 4.6,
    chaseHeight: 1.7,
    // The follow view starts well back (about 11 m), with the street and the buildings either side in view
    chaseZoom: 2.4
  };
}

function createSpiderManEntity(scene) {
  const model = buildSpiderManModel(scene);
  scene.add(model.root);
  // Starts on 5th Ave at 37th St, looking south down the avenue to the Empire State Building
  const ent = createSpiderManState(-11.6, ISLAND_BOUNDS.sidewalkHeight, streetZ(37) + 12, 0);
  ent.mesh = model.root;
  ent.model = model;
  ent.webs = buildWebs(scene);
  return ent;
}

function resetSpiderMan(ent) {
  ent.velocity.set(0, 0, 0);
  ent.speed = 0;
  ent.state = 'ground';
  ent.web.phase = 'none';
  ent.zip.time = ent.zip.anim = -1;
  ent.zip.pull = 0;
  releaseSplat(ent);
  dropSling(ent);
  dropBrake(ent);
  ent.landing = ent.settle.time = ent.edge.time = -1;
  ent.edge.run = false;
  ent.edge.posing = ent.edge.feetOn = ent.edge.view = false;
  ent.hop.on = false;
  ent.gliding = ent.diving = ent.running = ent.ranIn = false;
  ent.webCooldown = 0;
  ent.crouch = 0;
  ent.flip = 1;
  ent.turnRate = 0;
  ent.push = 0;
  ent.stickRef = null; // (a stick still held is read afresh, against the view he arrives in)
  ent.bodyQuat.setFromAxisAngle(UP, ent.heading);
  ent.carryQuat.copy(ent.bodyQuat);
  ent.carrySpin.set(0, 0, 0);
  endTumble(ent.tumble);
  Object.assign(ent.second, { move: 'turn', live: false, on: false, turning: false, whirl: false, share: 0, gone: 0, pressed: 0 });
  ent.second.rate.set(0, 0, 0); ent.second.jolt.set(0, 0, 0);
  ent.turnPull = ent.swingTurn = ent.freeTime = ent.trickRest = 0;
  ent.tookOff = ent.showy = false;
  ent.flown = -1;
  ent.jolt.set(0, 0, 0);
  ent.cameraJolt.set(0, 0, 0);
  ent.hips.state = '';
  ent.landIn = ent.wallIn = ent.pushed = Infinity;
  ent.pushLag = ent.pushBelow = 0;
  stopIdle(ent.still);
  stillBody(ent.body);
}

// Puts Spider-Man on the nearest rooftop of a mid-rise (12-60 m) within ~30 m of where he stands: every swing
// starts better from up high, and it's where he belongs. Stays put when there is none (parks, waterfronts).
function perchOnRooftop(controllers, ent) {
  const p = ent.position;
  for (let r = 0; r <= 30; r += 3) {
    const steps = r ? 16 : 1;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      let top = -Infinity;
      for (const c of controllers.nearColliders(x, z, 0.5)) {
        if (footprintContains(c, x, z, -1.2)) top = Math.max(top, c.maxY);
      }
      if (top >= 12 && top <= 60) {
        p.set(x, top, z);
        ent.velocity.set(0, 0, 0);
        ent.state = 'ground';
        return true;
      }
    }
  }
  return false;
}

function releaseSplat(ent) {
  if (ent.web.splat) ent.web.splat.held = false;
  if (ent.web.splat2) ent.web.splat2.held = false;
  ent.web.splat = ent.web.splat2 = null;
}

function dropSling(ent) {
  const sling = ent.sling;
  for (let i = 0; i < 2; i++) {
    if (sling.splats[i]) sling.splats[i].held = false;
    sling.splats[i] = null;
  }
  sling.phase = 'none';
  sling.flying[0] = sling.flying[1] = false;
  sling.draw = 0;
  sling.wait = 0;
  ent.feet.stepping = false;
}

// Landing at speed: a web from each hand sticks to the floor just behind where he touched down (either side of his
// line of travel), and holds him back as he slides on. Running on (the stick held, `on`), only the one, from the hand he
// turns back towards it
function startBrake(ent, speed, on = false) {
  const b = ent.brake;
  const p = ent.position;
  const v = ent.velocity;
  const dx = v.x / speed, dz = v.z / speed;
  b.time = 0;
  b.from = speed;
  ent.heading = Math.atan2(dx, dz);
  b.hand = on ? ent.nextSide || 1 : 0;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1; // his left, his right
    if (b.hand === -side) continue;
    b.anchors[i].set(p.x - dx * 0.9 + dz * side * 0.4, p.y + 0.02, p.z - dz * 0.9 - dx * side * 0.4);
    if (ent.webs) b.splats[i] = stickSplat(ent, b.anchors[i], UP, true);
  }
}

function dropBrake(ent) {
  const b = ent.brake;
  for (let i = 0; i < 2; i++) {
    if (b.splats[i]) b.splats[i].held = false;
    b.splats[i] = null;
  }
  b.time = -1;
}

// Whether the stick, held, asks him to run on the way he's going (so he skids, rather than stops: see startBrake)
function runsOn(wantYaw, stickMag, v) {
  return wantYaw !== null && stickMag > 0.3 && Math.abs(angleDiff(wantYaw, Math.atan2(v.x, v.z))) < SKID_STICK;
}

// Coming down onto his feet as fast as he runs, or faster, with the stick all the way out: he runs on, for as long as it's held there.
// (A jump from a jog too, if the stick had him gain that much in the air; eased in the air, he lands slower, and jogs on)
function runIn(ent, speed, wantYaw, stickMag) {
  if (ent.running || speed < RUN_EASY || stickMag < RUN_ON[0] || !runsOn(wantYaw, stickMag, ent.velocity)) return;
  ent.running = ent.ranIn = true;
  ent.runFor = RUN_KEEP;
}

// A double click of the stick near a roof's edge: looks all round him for the nearest place the floor drops away
// (favouring the way he faces a little) and sends him over to crouch on it, facing out. False with no edge in reach
function startPerch(controllers, ent) {
  const p = ent.position;
  const drops = (x, z) => groundAt(controllers, x, z, p.y) < p.y - PERCH_DROP;
  let best = null, bestScore = Infinity;
  for (let i = 0; i < 24; i++) {
    const a = ent.heading + (i / 24) * Math.PI * 2;
    const dx = Math.sin(a), dz = Math.cos(a);
    for (let r = 0.3; r <= PERCH_RANGE + 1e-6; r += 0.3) {
      const ground = groundAt(controllers, p.x + dx * r, p.z + dz * r, p.y);
      if (ground > p.y + 0.4) break; // (a step up or a wall in the way)
      if (ground >= p.y - PERCH_DROP) continue;
      // (the edge itself, to a couple of centimetres)
      let inside = r - 0.3, outside = r;
      for (let k = 0; k < 4; k++) {
        const mid = (inside + outside) * 0.5;
        if (drops(p.x + dx * mid, p.z + dz * mid)) outside = mid; else inside = mid;
      }
      const score = inside * (1.25 - 0.25 * Math.cos(a - ent.heading));
      if (score < bestScore) { bestScore = score; best = { r: inside, dx, dz, a }; }
      break;
    }
  }
  if (!best) return false;
  const perch = ent.perch;
  const r = Math.max(0, best.r - PERCH_INSET);
  perch.x = p.x + best.dx * r;
  perch.z = p.z + best.dz * r;
  perch.heading = best.a;
  perch.going = true;
  perch.on = false;
  perch.time = 0;
  return true;
}

// ---- Stepping off a roof's edge into a swing (js/hero-edge.js): instead of jumping, with a web button held at the edge, standing or
// perched there. (`on`: its mock lays it beside the jump it took the place of)
const EDGE = {
  on: true,
  running: false, // (the same move at a run, in the air of his jump off the roof: only in its mock so far)
  spare: 1,       // m: how far short of the edge he jumps then
  lead: 0.14,     // s: his hands and torso come into it from his run over this long, his last stride, so that in the air he does all of it
  ease: 0.35,     // s: and as he rides off, his weight gets hold of him again over this long
  legs: [0.3, 0.3], // s: when in the move his legs go over to it from the jump's, and how long they take
  reach: 1.1,     // s: how far off the edge can be
  near: 1.1,      // m: how near the edge ahead of him has to be
  drop: 12,       // m: and how far down from it
  toes: 0.64,     // m: from where the captured move has him to the edge, his front toes just short of it
  off: 0.83,      // s: his last foot leaves the roof
  commit: 0.45,   // s: let go of before this, he stays where he is
  into: 0.18,     // s: from however he had his arms into the move...
  settle: 0.42,   // s: ...and the rest of him, slower: he goes from standing (or perched) into the throw, never by way of the stance it was captured from
  aim: 0.3,       // s: the first web goes as that arm's all the way out, the other drawn back to his hip...
  swing: 0.1,     // s: ...which it gets to in this long, from its wind-up
  grab: 0.46,     // s: and that other hand, on its way round and up, makes for the web
  lift: 0.4,      // s: his back foot stays where he stood till this
  goes: 0.5,      // s: how long after leaving the roof the move still has him...
  open: 60,       // m: with less than this to the building opposite he'd swing straight into it, so he goes off along the street instead...
  along: 32,      // m: ...if it's clear this far that way...
  wide: 7,        // m: ...and at least this wide
  heights: [-3, -9, -16], // (m from the roof, where that's looked for)
  turn: 0.9,      // rad: how far round that way he turns on the roof as he throws (the web does the rest)
  out: [0.42, 9], // and how far out over the street he swings: this share of its width, at most so many m
  look: 0.3,      // s: the camera sets off up over him...
  rise: 0.95,     // s: ...takes this long over it...
  up: 0.7,        // rad: ...and goes up this much
  pace: 1.7,      // rad/s: and no quicker than this, ever
  over: 0.45      // s: ...and how long it takes to give him over to the swing
};
const _edgeWas = new THREE.Vector3();
const edging = (ent) => !ent.edge.run && ent.edge.time >= 0 && ent.edge.time < EDGE.off;
// (at a run: on his way to the edge, or just off it)
const dashing = (ent) => ent.edge.run && ent.edge.time >= 0 && ent.edge.time < EDGE.off;
// The edge ahead of him, if it's near enough: how far off
function edgeAhead(controllers, ent) {
  const p = ent.position, yaw = ent.perch.on ? ent.perch.heading : ent.heading, dx = Math.sin(yaw), dz = Math.cos(yaw);
  const down = (r) => groundAt(controllers, p.x + dx * r, p.z + dz * r, p.y);
  let inside = 0, outside = EDGE.near;
  if (down(outside) > p.y - EDGE.drop) return -1;
  for (let k = 0; k < 7; k++) { const mid = (inside + outside) / 2; if (down(mid) < p.y - EDGE.drop) outside = mid; else inside = mid; }
  return inside;
}
// How far it's clear from (x, z) that way, at the heights he'll go by as he drops from `y`
function edgeClear(controllers, x, y, z, dx, dz, far, heights = EDGE.heights) {
  for (const c of controllers.nearColliders(x + dx * far / 2, z + dz * far / 2, far / 2 + 1)) {
    for (const up of heights) if (y + up > 1 && rayBox(c, x, y + up, z, dx, 0, dz, far, _hit)) far = _hit.t;
  }
  return far;
}
const _edgeOut = { x: 0, z: 0, yaw: 0, off: 0, wide: 0, along: 0 };
// Which way to go from the edge `far` ahead of him: straight out, if there's room for a swing; or, with a building in the way, along
// the street, to the side of the hand he throws with (or the stick, or else the other, whichever is clear; `not`: a side there's nothing to throw at on). False: nowhere to swing
function edgeWay(controllers, ent, request, far, way, not = 0) {
  const p = ent.position, dx = Math.sin(ent.heading), dz = Math.cos(ent.heading);
  way.x = dx; way.z = dz; way.yaw = ent.heading; way.off = far; way.along = 0;
  const x = p.x + dx * (far + 0.6), z = p.z + dz * (far + 0.6);
  if (edgeClear(controllers, x, p.y, z, dx, dz, EDGE.open) >= EDGE.open) return true;
  // (square to the wall under the edge, however he's standing to it)
  let near = 6, found = false;
  for (const c of controllers.nearColliders(p.x, p.z, 3)) if (rayBox(c, p.x + dx * (far + 2), p.y - 0.5, p.z + dz * (far + 2), -dx, 0, -dz, near, _hit) && _hit.ny === 0) { near = _hit.t; way.x = _hit.nx; way.z = _hit.nz; found = true; }
  if (!found) return false;
  way.yaw = Math.atan2(way.x, way.z);
  way.off = far * Math.max(0, dx * way.x + dz * way.z);
  const edge = way.off + 0.6;
  way.wide = edgeClear(controllers, p.x + way.x * edge, p.y, p.z + way.z * edge, way.x, way.z, 60) + 0.6;
  if (way.wide < EDGE.wide) return false;
  const stick = ent.stickYaw === null ? 0 : angleDiff(ent.stickYaw, way.yaw), first = Math.abs(stick) > 0.4 && Math.abs(stick) < 2.6 ? Math.sign(stick) : request;
  const over = way.off + Math.min(EDGE.out[1], way.wide * EDGE.out[0]);
  for (const side of [first, -first]) {
    if (side === not) continue;
    const ax = way.z * side, az = -way.x * side; // (his left, for 1)
    // (and no taller wall next to him that way, which he'd lean out into)
    if (edgeClear(controllers, p.x, p.y, p.z, ax, az, 3, [0.5, 1.5]) < 3 || edgeClear(controllers, p.x, p.y, p.z, ax + way.x * 0.8, az + way.z * 0.8, 3, [0.5, 1.5]) < 3) continue;
    if ([way.off + 1.5, over].every((o) => edgeClear(controllers, p.x + way.x * o, p.y, p.z + way.z * o, ax, az, EDGE.along) >= EDGE.along)) { way.along = side; return true; }
  }
  return false;
}
// Running at the edge: he runs on to it, jumps as ever, and does it all on the way up: one arm reaches out as the other winds up, he throws, the first
// draws back to his hip, and the web has him as he comes over the top, where that arm goes up to it too
function startDash(controllers, ent, request) {
  const E = ent.edge, p = ent.position, v = ent.velocity, pace = Math.hypot(v.x, v.z);
  if (!EDGE.running || Math.abs(request) !== 1 || pace < WALK_SPEED) return false;
  const dx = v.x / pace, dz = v.z / pace, most = pace * EDGE.reach;
  let far = 0;
  while (far < most && groundAt(controllers, p.x + dx * far, p.z + dz * far, p.y) > p.y - 0.4) far += 0.25;
  if (far >= most || groundAt(controllers, p.x + dx * (far + 1), p.z + dz * (far + 1), p.y) > p.y - EDGE.drop) return false;
  if (edgeClear(controllers, p.x + dx * (far + 0.6), p.y, p.z + dz * (far + 0.6), dx, dz, EDGE.open) < EDGE.open) return false;
  Object.assign(E, { run: true, time: -1, lead: 0, wait: Math.max(0, (far - EDGE.spare) / pace), side: request, yaw: ent.heading, y: p.y, outX: dx, outZ: dz, edge: (p.x + dx * far) * dx + (p.z + dz * far) * dz });
  ent.sling.wait = 0;
  return true;
}
function stepDash(controllers, ent, held, dt) {
  const E = ent.edge, p = ent.position, web = ent.web, foot = ent.state === 'ground';
  E.yaw = ent.heading;
  if (E.time < 0) {
    if (!held || !foot) { E.run = false; if (foot) groundJump(ent); return; } // (let go of before he's there: a press always jumps)
    if ((E.wait -= dt) < EDGE.lead) E.lead += dt;
    if (E.wait > 0) return;
    shootWeb(controllers, ent, E.side);
    groundJump(ent);
    if (web.phase === 'none') { E.run = false; return; }
    web.style = ent.lastSwingStyle = SWING_BOTH_HANDS;
    E.side = web.side; E.time = 0; E.view = true;
    return;
  }
  E.time += dt; E.lead += dt;
  if ((web.phase === 'none' && E.time > 0.05) || E.time > EDGE.off + EDGE.goes + EDGE.over || foot) { E.time = -1; E.run = false; }
}
function startEdge(controllers, ent, request) {
  if (startDash(controllers, ent, request)) return true;
  if (!EDGE.on || Math.abs(request) !== 1 || Math.hypot(ent.velocity.x, ent.velocity.z) > 1.5) return false;
  const far = edgeAhead(controllers, ent), E = ent.edge, p = ent.position, web = ent.web, way = _edgeOut;
  if (far < 0) return false;
  const { heading, courseX, courseZ, stickYaw } = ent;
  if (ent.perch.on) ent.heading = ent.perch.heading;
  const began = ent.heading;
  for (let tried = 0, go = edgeWay(controllers, ent, request, far, way); go; go = way.along && !tried && edgeWay(controllers, ent, request, far, way, tried = way.along)) {
    if (way.along) {
      // (thrown as if he were already on his way down the street)
      ent.heading = way.yaw + way.along * Math.PI / 2; ent.courseX = Math.sin(ent.heading); ent.courseZ = Math.cos(ent.heading); ent.stickYaw = null;
    }
    shootWeb(controllers, ent, request);
    ent.stickYaw = stickYaw;
    if (web.phase !== 'none') break;
    ent.heading = began;
  }
  if (web.phase === 'none') { ent.heading = heading; ent.courseX = courseX; ent.courseZ = courseZ; return false; }
  web.style = ent.lastSwingStyle = SWING_BOTH_HANDS;
  E.from.set(p.x, p.y, p.z); E.began = began; E.yaw = began; E.side = web.side;
  let by = far - EDGE.toes;
  if (way.along) {
    // He hangs from over the street, not from the wall the web's on: that would take him across into it. And it's the hand that was asked for
    // (the web's nearly dead ahead of him, turned as he is: either will do)
    const along = (web.anchor.x - p.x) * web.dirX + (web.anchor.z - p.z) * web.dirZ, over = way.off + Math.min(EDGE.out[1], way.wide * EDGE.out[0]);
    web.pivot.set(p.x + way.x * over + web.dirX * along, web.anchor.y, p.z + way.z * over + web.dirZ * along);
    web.towardX = way.x; web.towardZ = way.z;
    web.side = E.side = request; ent.nextSide = -request;
    E.yaw = way.yaw + way.along * EDGE.turn;
    by = way.off - EDGE.toes * Math.cos(EDGE.turn);
  }
  ent.heading = began;
  E.time = 0; E.y = p.y; E.outX = way.x; E.outZ = way.z;
  E.edge = (p.x + way.x * way.off) * way.x + (p.z + way.z * way.off) * way.z;
  E.at.set(p.x + way.x * by, p.y, p.z + way.z * by);
  E.fresh = E.view = true;
  ent.perch.on = ent.perch.going = false;
  ent.sling.wait = 0;
  ent.velocity.set(0, 0, 0);
  ent.settle.time = ent.landing = -1;
  return true;
}
// Where the move has his hips, in the world
function edgeHips(E, t, out) {
  const M = edgeMove(t, E.side, E.move), s = Math.sin(E.yaw), c = Math.cos(E.yaw);
  return out.set(E.at.x + c * M.hips[0] + s * M.hips[2], E.y + M.hips[1], E.at.z - s * M.hips[0] + c * M.hips[2]);
}
function stepEdge(controllers, ent, held, dt) {
  const E = ent.edge, p = ent.position, v = ent.velocity, web = ent.web;
  if (E.run) { stepDash(controllers, ent, held, dt); return; }
  if (E.time < 0) return;
  const was = E.time;
  E.time += dt;
  if (was >= EDGE.off) { E.yaw = ent.heading; if (E.time > EDGE.off + EDGE.goes + EDGE.over || ent.state !== 'swing') E.time = -1; return; }
  if (web.phase === 'none' && E.time < EDGE.commit) { E.time = -1; v.set(0, 0, 0); return; } // (let go of: he stays)
  const into = smoothstep01(E.time / EDGE.settle);
  ent.heading = E.began + angleDiff(E.yaw, E.began) * into;
  edgeHips(E, Math.min(E.time, EDGE.off), _edgeWas);
  // (he's under his hips, which come over to where the move has them as he gets into it)
  if (E.fresh) { E.fresh = false; E.from.copy(p); }
  const x = mix(E.from.x, _edgeWas.x, into), z = mix(E.from.z, _edgeWas.z, into);
  if (dt > 0) v.set((x - p.x) / dt, 0, (z - p.z) / dt);
  p.set(x, E.y, z);
  if (E.time < EDGE.off) return;
  // His foot's off: his weight's on the web, which is tight already, and it's all swing from here
  const up = _edgeWas.y - PELVIS_HEIGHT - p.y;
  p.y += up; ent.jolt.y += up; ent.cameraJolt.y += up;
  const t = 0.05;
  v.copy(_edgeWas).sub(edgeHips(E, EDGE.off - t, _edgeWas)).divideScalar(t);
  E.pace.copy(v);
  ent.tookOff = true;
  ent.pelvisOffset.set(0, PELVIS_HEIGHT, 0);
  if (web.phase === 'attached') {
    ent.state = 'swing';
    web.swingTime = 0; web.caught = true;
    web.length = web.targetLength = _center.set(p.x, p.y + 1, p.z).distanceTo(web.pivot);
  } else { ent.state = 'air'; v.y = Math.max(v.y, 2); if (web.phase === 'none') E.time = -1; }
}
// Dropping off the edge he's soon below the roof the camera's still over, which would bring it in close with a jump: it goes up
// over him instead, as far as it takes to see him past the edge, and comes down again behind him, at its own pace, as he swings
// away. `target`: him; `at`: the camera; `look`: what it looks at, which goes along
function viewOverEdge(ent, target, at, look, dt) {
  const E = ent.edge;
  if (!E.view) { E.lift = 0; return false; }
  const out = target.x * E.outX + target.z * E.outZ - E.edge, past = at.x * E.outX + at.z * E.outZ - E.edge, x = at.x - target.x, y = at.y - target.y, z = at.z - target.z, far = Math.hypot(x, y, z), flat = Math.max(1e-3, Math.hypot(x, z));
  // (over the edge, or, if that's less, in front of the wall under it)
  // (and nothing, once it's out past the edge itself)
  const over = 1 - smoothstep01(past / 3), need = over * Math.min(1.3, Math.atan2(E.y + 0.9 - target.y, Math.max(0.05, out + 0.5)), Math.acos(Math.max(0, Math.min(1, (out - 1.5) / Math.max(1e-3, far))))), pitch = Math.atan2(y, flat);
  // (it sets off while he's still leaning out, or it would have to get there all at once; and never goes up faster than this)
  const since = E.time - EDGE.look, early = !E.run && E.time >= 0 && since < EDGE.rise ? over * EDGE.up * smoothstep01(since / EDGE.rise) : 0;
  E.lift = Math.min(E.lift + EDGE.pace * dt, Math.max(need - pitch, early, E.lift * Math.exp(-dt * 2)));
  if (E.lift < 0.003 && (out > 15 || (past > 3 && E.time < 0))) E.view = false;
  if (E.lift <= 0.003) return false;
  const p = Math.min(1.4, pitch + E.lift), k = far * Math.cos(p) / flat;
  at.set(target.x + x * k, target.y + far * Math.sin(p), target.z + z * k);
  look.lerp(target, smoothstep01(E.lift / 0.5));
  return true;
}
// How much of him the move has (1, then less and less once he's on the web)
const edgeShare = (ent) => (ent.edge.time < 0 ? 0 : 1 - smoothstep01((ent.edge.time - EDGE.off - EDGE.goes) / EDGE.over));
// (at a run his arms have it from the throw on; his legs, and how his whole body's turned, only once he's off the roof)
const edgeArms = (ent) => edgeShare(ent) * (ent.edge.run ? smoothstep01(ent.edge.time / EDGE.into) : 1);
const edgeLegs = (ent) => edgeShare(ent) * (ent.edge.run ? smoothstep01((ent.edge.time - EDGE.legs[0]) / EDGE.legs[1]) : 1);
function edgePose(t, ent) {
  const arms = edgeArms(ent), legs = edgeLegs(ent), own = 1 - smoothstep01(ent.web.surgeShare); // (less of it once he pulls himself up the web: that has poses of its own)
  if (arms <= 0) return;
  const M = edgeMove(ent.edge.time, ent.edge.side, ent.edge.move).joints;
  for (const name of JOINTS) {
    const arm = name.startsWith('sh') || name.startsWith('el'), to = M[name];
    setPose(_other, name, to?.x || 0, to?.y || 0, to?.z || 0);
    const k = own * (arm ? arms : legs), a = t[name], b = _other[name];
    if (k > 0) { if (arm && name.startsWith('sh')) anglesOfQuat(a, quatOfAngles(_qMixA, a).slerp(quatOfAngles(_qMixB, b), k)); else { a.x = mix(a.x, b.x, k); a.y = mix(a.y, b.y, k); a.z = mix(a.z, b.z, k); } }
  }
}
// On the roof he's posed by the move itself, from however he was as it began
const _edgeQ = new THREE.Quaternion(), _edgeYaw = new THREE.Quaternion();
function edgeTurn(E, t, out) {
  const M = edgeMove(t, E.side, E.move);
  return out.set(...M.turn).premultiply(_edgeYaw.setFromAxisAngle(UP, E.yaw));
}
function edgeBody(ent, dt) {
  const E = ent.edge;
  // (at a run it has his hands and torso just as much, from his last stride on; his legs are still the run's, and then the jump's)
  const run = E.run && E.lead > 0 && E.time < EDGE.off, on = run || edging(ent);
  // (and nothing else sways his body off it: not the jump's push, nor his run's lean)
  E.sure = run ? smoothstep01(E.lead / EDGE.lead) : Math.max(0, E.sure - dt / EDGE.ease);
  if (!on) { E.posing = false; return; }
  const at = Math.max(0, Math.min(E.time, EDGE.off)), lead = smoothstep01(E.lead / EDGE.lead);
  const M = edgeMove(at, E.side, E.move), arms = run ? lead : smoothstep01(E.time / EDGE.into), into = run ? lead : smoothstep01(E.time / EDGE.settle);
  if (!E.posing) {
    E.posing = true;
    for (const name of JOINTS) { const a = E.pose[name] ||= { x: 0, y: 0, z: 0 }, b = ent.pose[name]; a.x = b.x; a.y = b.y; a.z = b.z; }
    E.last = {};
    E.turn.copy(ent.carryQuat); E.wasTurn.copy(ent.carryQuat);
    E.high = ent.hips.at.y;
    for (let i = 0; i < 2; i++) E.feet[i].copy(ent.stride.feet[i].at);
  }
  if (dt <= 0) return;
  for (const name of JOINTS) {
    if (run && isLegJoint(name)) continue;
    const cur = ent.pose[name], to = M.joints[name], from = E.pose[name], speed = ent.poseSpeed[name];
    const last = E.last[name] ||= { x: from.x, y: from.y, z: from.z }, arm = name.startsWith('el') ? arms : into;
    _edgeWas.set(last.x, last.y, last.z);
    if (!to) { cur.x = mix(from.x, 0, into); cur.y = mix(from.y, 0, into); cur.z = mix(from.z, 0, into); continue; }
    if (name === 'shL' || name === 'shR') {
      const spin = ent.armAim.spin[name === 'shL' ? 0 : 1];
      const was = quatOfAngles(_edgeQ, last);
      quatOfAngles(_qArmNow, from).slerp(quatOfAngles(_qMixA, to), arms);
      turnBetween(spin, was, _qArmNow).divideScalar(dt);
      anglesOfQuat(cur, _qArmNow);
      last.x = cur.x; last.y = cur.y; last.z = cur.z;
      continue;
    }
    if (isLegJoint(name) && name.startsWith('hip')) anglesOfQuat(cur, quatOfAngles(_qMixA, from).slerp(quatOfAngles(_qMixB, to), into));
    else { cur.x = mix(from.x, to.x, arm); cur.y = mix(from.y, to.y, arm); cur.z = mix(from.z, to.z, arm); }
    speed.x = (cur.x - _edgeWas.x) / dt; speed.y = (cur.y - _edgeWas.y) / dt; speed.z = (cur.z - _edgeWas.z) / dt;
    last.x = cur.x; last.y = cur.y; last.z = cur.z;
  }
  ent.bodyQuat.copy(E.turn).slerp(edgeTurn(E, at, _qWant), into);
  turnBetween(ent.carrySpin, E.wasTurn, ent.bodyQuat).divideScalar(dt);
  E.wasTurn.copy(ent.bodyQuat);
  ent.carryQuat.copy(ent.bodyQuat);
  if (!run) ent.pelvisOffset.set(0, mix(E.high, edgeMove(E.time, E.side, E.move).hips[1], into), 0);
}
// His feet: the front one steps to where the move has it, as he throws; the other stays where he stood till the move lifts it
function edgeFeet(ent, model, dt) {
  const E = ent.edge, on = edging(ent);
  if (!on && !E.feetOn) return;
  const M = edgeMove(Math.min(E.time, EDGE.off), E.side, E.move), s = Math.sin(E.yaw), c = Math.cos(E.yaw);
  for (let i = 0; i < 2; i++) {
    const front = (i === 0 ? 1 : -1) === E.side, off = E.off[i];
    readBone(model.rig, PERSON_BONES[LEG_BONES[i][2]], _legQ[0], _legA);
    if (on) {
      const f = M.feet[i], u = smoothstep01((E.time - (front ? 0.06 : EDGE.lift)) / (front ? 0.24 : 0.2)), from = E.feet[i];
      const x = E.at.x + c * f[0] + s * f[2], z = E.at.z - s * f[0] + c * f[2];
      const far = Math.hypot(x - from.x, z - from.z);
      off.set(mix(from.x, x, u), mix(from.y, E.y + f[1], u) + Math.min(0.14, far * 0.5) * Math.sin(Math.PI * u), mix(from.z, z, u)).sub(_legA);
      moveFoot(model.rig, i, off);
      // (and never into the roof)
      const under = E.y - footLow(model.rig, i, 0, 1, 0);
      if (under > 0) { off.y += under; moveFoot(model.rig, i, _legWant2.set(0, under, 0)); }
    } else {
      off.multiplyScalar(Math.exp(-dt * 12));
      moveFoot(model.rig, i, off);
    }
  }
  E.feetOn = on || E.off[0].lengthSq() + E.off[1].lengthSq() > 1e-6;
}
const _legWant2 = new THREE.Vector3();

// How he rides the next web: with both hands, now and then, if it runs up near enough overhead (`tilt`: how far off to
// his side, rad); otherwise the usual way half the time, or one of the others (never the same twice running)
function nextSwingStyle(ent, tilt) {
  if (tilt < SWING_BOTH_TILT && ent.lastSwingStyle !== SWING_BOTH_HANDS && Math.random() < SWING_BOTH_SHARE) return (ent.lastSwingStyle = SWING_BOTH_HANDS);
  if (Math.random() < SWING_PUMP_SHARE) return (ent.lastSwingStyle = 'pump');
  const others = SWING_STYLES.filter((style) => style !== ent.lastSwingStyle);
  return (ent.lastSwingStyle = others[Math.floor(Math.random() * others.length)]);
}

// ---------------------------------------------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------------------------------------------

const _center = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _anchorOut = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, side: 1 };
const _anchorOut2 = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, side: 1 };
const _before = new THREE.Vector3();
const _paceBefore = new THREE.Vector3();
const _jump = new THREE.Vector3();
const _went = new THREE.Vector3();

function travelDirection(ent) {
  const v = ent.velocity;
  const h = Math.hypot(v.x, v.z);
  // While moving, the swing follows the momentum; from a standstill it follows the facing
  return h > 3 ? { x: v.x / h, z: v.z / h } : { x: Math.sin(ent.heading), z: Math.cos(ent.heading) };
}

// `request`: 0 for the automatic web (near side, alternating hands, an assisted swing down the middle of the
// street), +1 / -1 for the left / right hand (a real swing out towards that side), 2 for both (a double web)
function shootWeb(controllers, ent, request = 0, hand = 0) {
  const p = ent.position;
  const dir = travelDirection(ent);
  const cy = p.y + 1.3;
  const web = ent.web;
  const ground = controllers.getGroundHeight(p.x, p.z, 'person');
  const chosen = request !== 0;
  // A chosen hand's left and right (see findAnchor) are those of where he's headed, never the camera's: while the
  // stick is held, where it points (the way the player means by forward, whatever angle the camera sees him
  // from); with it centred, the street he's travelling along, his line of travel snapped to the city's grid, so
  // the diagonal he flies after swinging out to one side still reads as straight down the avenue (his line of
  // travel smoothed over a second or so, too, so a sideways burst doesn't turn it; a real turn does)
  let courseYaw = Math.atan2(ent.courseX, ent.courseZ);
  if (ent.stickYaw !== null) {
    courseYaw = ent.stickYaw;
  } else {
    const grid = Math.round(courseYaw / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(angleDiff(grid, courseYaw)) < COURSE_SNAP) courseYaw = grid;
  }
  const sideX = Math.sin(courseYaw), sideZ = Math.cos(courseYaw);
  // (and a chosen hand looks for its anchor between his line of travel and that course: flying diagonally after
  // a swing out, a fan round his line alone hardly reaches across to the other side)
  let fanX = dir.x, fanZ = dir.z;
  if (chosen && dir.x * sideX + dir.z * sideZ > 0) {
    fanX += sideX; fanZ += sideZ;
    const n = Math.hypot(fanX, fanZ);
    fanX /= n; fanZ /= n;
  }
  const anchor = findAnchor(controllers, p.x, cy, p.z, fanX, fanZ, request === 1 || request === -1 ? request : hand || ent.nextSide,
    _anchorOut, ground, chosen, sideX, sideZ);
  if (!anchor) {
    // Nothing to stick to: no web at all (a web only ever leaves his wrist to hit something); look again shortly
    ent.webRetry = 0.15;
    return;
  }
  web.side = anchor.side;
  ent.nextSide = -web.side; // alternate hands, like the real thing
  ent.gliding = false;
  web.travelled = 0;
  web.shotTime = 0;
  web.aimTime = HERO_MOVES.feel.webAim;
  web.swingTime = 0;
  web.arc = -1;
  noSurge(web);
  web.passedBottom = web.rising = web.caught = web.turned = false;
  web.dirX = dir.x;
  web.dirZ = dir.z;
  web.phase = 'shooting';
  web.whip = false;
  web.chosen = chosen;
  ent.webSpent = true;
  web.anchor.set(anchor.x, anchor.y, anchor.z);
  web.normal.set(anchor.nx, anchor.ny, anchor.nz);
  web.distance = web.anchor.distanceTo(_center.set(p.x, cy, p.z));
  web.aim.copy(web.anchor);
  // A double web: the other hand to the other side of the street, if there's something there too
  web.double = false;
  if (request === 2) {
    const other = findAnchor(controllers, p.x, cy, p.z, fanX, fanZ, -web.side, _anchorOut2, ground, true, sideX, sideZ);
    if (other && other.side === -web.side) {
      web.double = true;
      web.anchor2.set(other.x, other.y, other.z);
      web.normal2.set(other.nx, other.ny, other.nz);
      web.distance2 = web.anchor2.distanceTo(_center);
      web.aim.set((web.anchor.x + web.anchor2.x) * 0.5, (web.anchor.y + web.anchor2.y) * 0.5, (web.anchor.z + web.anchor2.z) * 0.5);
    }
  }
  const ox = anchor.x - p.x, oz = anchor.z - p.z;
  const ahead = ox * dir.x + oz * dir.z;
  const latX = ox - dir.x * ahead, latZ = oz - dir.z * ahead;
  // (a double web has a hand on each already)
  web.style = nextSwingStyle(ent, web.double ? Infinity : Math.atan2(Math.hypot(latX, latZ), Math.max(0.1, anchor.y - cy)));
  if (web.double) {
    // Hanging between the two: a dead straight swing down the middle
    web.pivot.copy(web.aim);
  } else if (chosen) {
    // A chosen hand swings for real towards its side. A pendulum carries him about as far past its pivot as he
    // starts short of it (and flies on a little after), so the pivot sits only far enough over that he ends ZIG_MARGIN short of the
    // facade, and never more than ZIG_REACH across. That's the zigzag: each swing carries him over to its side,
    // and the next, from the other hand, back. In a narrow street it reaches across; in a wide one it's a weave
    // (across measured square to his course, the street's axis, not to his line of travel: flying
    // diagonally, "over his path" would land the pivot far ahead on that line, in the buildings opposite)
    const leftX = sideZ, leftZ = -sideX;
    const acrossSigned = ox * leftX + oz * leftZ;
    const across = Math.abs(acrossSigned);
    const shift = Math.max(0, Math.min(ZIG_REACH, across - ZIG_MARGIN) * ZIG_SHARE) * Math.sign(acrossSigned);
    web.pivot.set(anchor.x - leftX * (acrossSigned - shift), anchor.y, anchor.z - leftZ * (acrossSigned - shift));
    web.towardX = leftX * Math.sign(acrossSigned);
    web.towardZ = leftZ * Math.sign(acrossSigned);
  } else {
    // The automatic web: the pendulum pivot is the anchor, brought most of the way back over the line of travel
    // (see the header), and eased towards the middle of the street, so a chain of swings settles into the centre
    // of the canyon
    const centre = canyonCentreOffset(controllers, p.x, cy, p.z, dir.x, dir.z) * 0.6;
    web.pivot.set(anchor.x - latX * PIVOT_PULL + dir.z * centre, anchor.y, anchor.z - latZ * PIVOT_PULL - dir.x * centre);
  }
  // (one that's too long for what's under it he'll be zipping up, one hand at a time: see surgeUp)
  if (web.style === SWING_BOTH_HANDS) {
    web.length = _center.distanceTo(web.pivot);
    if (web.length - clearRopeLength(controllers, web, p, dir.x, dir.z) > HERO_MOVES.surge.minHaul * 0.5) web.style = ent.lastSwingStyle = 'pump';
  }
}

function attachWeb(controllers, ent) {
  const web = ent.web;
  const p = ent.position;
  _center.set(p.x, p.y + 1.0, p.z);
  const dist = _center.distanceTo(web.pivot);
  // (the web starts as long as it is: if the arc would scrape the street or a roof, it's taken in over the
  // down-swing, see the swing update, not hauled in at once)
  web.length = dist;
  web.targetLength = dist;
  web.phase = 'attached';
  ent.state = 'swing';
  // The splat stays on the wall while the web holds, then fades
  web.splat = ent.webs ? stickSplat(ent, web.anchor, web.normal, true) : null;
  web.splat2 = ent.webs && web.double ? stickSplat(ent, web.anchor2, web.normal2, true) : null;
}

// Whether (x, z) at height y is inside a building
function solidAt(controllers, x, y, z) {
  for (const c of controllers.nearColliders(x, z, 0.5)) {
    if (c.maxY > y && (c.minY ?? 0) <= y && footprintContains(c, x, z)) return true;
  }
  return false;
}

// The corner to whip round, on the inside of a turn (side: 1 his left, -1 his right): the edge of a block he's coming
// up to (or has just passed) with the street opening up beyond it on that side. That block lies behind the corner
// and towards the inside, so the circle he swings round it stays out in the streets. Fills out with the point on
// the edge the web sticks to, the pivot just off it (diagonally out of the corner) and that diagonal
function findCorner(controllers, cx, cy, cz, fx, fz, side, out) {
  const ix = fz * side, iz = -fx * side; // towards the inside of the turn
  let best = null, bestScore = -Infinity;
  for (const c of controllers.nearColliders(cx + fx * 12, cz + fz * 12, WHIP_REACH + 12)) {
    if (c.maxY < cy + 2 || (c.minY ?? 0) > cy) continue;
    const f = boxFrame(c);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        // The box's two axes at this corner, pointing out of it (its local x and z in the world)
        const ax = sx * f.cs, az = -sx * f.sn;
        const bx = sz * f.sn, bz = sz * f.cs;
        const kx = f.cx + ax * f.hx + bx * f.hz, kz = f.cz + az * f.hx + bz * f.hz;
        const ox = (ax + bx) * Math.SQRT1_2, oz = (az + bz) * Math.SQRT1_2;
        // (the block behind and inside: out of the corner is ahead of him and back across his path)
        if (ox * fx + oz * fz < 0.3 || ox * ix + oz * iz > -0.3) continue;
        const rx = kx - cx, rz = kz - cz;
        const ahead = rx * fx + rz * fz, across = rx * ix + rz * iz;
        if (ahead < -8 || ahead > WHIP_REACH || across < WHIP_RADIUS_MIN || across > WHIP_RADIUS_MAX) continue;
        // A real corner, not where one building of a block meets the next: just past it along either face, the street
        const ay = Math.min(c.maxY - 0.5, cy + 4);
        if (solidAt(controllers, kx + bx * 1.5 - ax * 0.5, ay, kz + bz * 1.5 - az * 0.5)
          || solidAt(controllers, kx + ax * 1.5 - bx * 0.5, ay, kz + az * 1.5 - bz * 0.5)) continue;
        // ...and in sight
        const px = kx + ox * 0.6, pz = kz + oz * 0.6;
        const dx = px - cx, dy = ay - cy, dz = pz - cz;
        const d = Math.hypot(dx, dy, dz);
        let blocked = false;
        for (const o of controllers.nearColliders(cx + dx * 0.5, cz + dz * 0.5, d * 0.5 + 1)) {
          if (rayBox(o, cx, cy, cz, dx / d, dy / d, dz / d, d - 0.3, _hit)) { blocked = true; break; }
        }
        if (blocked) continue;
        // The corner he's at beats one further on; a radius of a street's half width or so swings best
        const score = -Math.abs(ahead) * 0.3 - Math.abs(across - 14) * 0.2;
        if (score > bestScore) {
          bestScore = score;
          best = out;
          out.x = kx; out.y = ay; out.z = kz;
          out.px = px; out.pz = pz;
          out.nx = ox; out.nz = oz;
        }
      }
    }
  }
  return best;
}

// The next street on one side (1 his left) of the one he's going down (`yaw`): fills out `turn` with its near corner, how
// wide it is, which way it runs, and the circle that takes him round into the middle of it
function findTurn(controllers, p, yaw, side, speed, turn) {
  const reach = Math.max(TURN_REACH[0], Math.min(TURN_REACH[1], speed * TURN_TIME));
  const fx = Math.sin(yaw), fz = Math.cos(yaw), ix = fz * side, iz = -fx * side, y = p.y + 1;
  const found = [];
  for (const c of controllers.nearColliders(p.x + fx * reach * 0.45, p.z + fz * reach * 0.45, reach * 0.55 + 20)) {
    if (c.maxY < 6 || (c.minY ?? 0) > y) continue;
    const f = boxFrame(c);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const ax = sx * f.cs, az = -sx * f.sn, bx = sz * f.sn, bz = sz * f.cs;
        const ox = ax + bx, oz = az + bz;
        if (ox * fx + oz * fz < 0.4 || ox * ix + oz * iz > -0.4) continue; // (the block behind and inside)
        const x = f.cx + ax * f.hx + bx * f.hz, z = f.cz + az * f.hx + bz * f.hz;
        const ahead = (x - p.x) * fx + (z - p.z) * fz, across = (x - p.x) * ix + (z - p.z) * iz;
        if (ahead < -20 || ahead > reach || across < 2 || across > 34) continue;
        // (which way the new street runs: along whichever of the block's faces goes in)
        const a = ax * ix + az * iz, b = bx * ix + bz * iz, on = Math.abs(a) > Math.abs(b) ? [ax, az, a] : [bx, bz, b];
        found.push({ x, z, ahead, across, height: c.maxY, dx: on[0] * Math.sign(on[2]), dz: on[1] * Math.sign(on[2]) });
      }
    }
  }
  found.sort((a, b) => a.ahead - b.ahead);
  for (const k of found) {
    // How wide it is: the lines straight in from the avenue and a good way down it that are open
    let from = -1, width = 0;
    for (let w = 1; w < 30; w += 1.2) {
      let open = true;
      for (let deep = 6 - k.across; deep < 40 && open; deep += 6) open = !solidAt(controllers, k.x + fx * w + k.dx * deep, y, k.z + fz * w + k.dz * deep);
      if (open && from < 0) from = w - 1;
      if (from >= 0) { if (!open) break; width = w - from; }
      else if (w > 9) break;
    }
    if (width < TURN_WIDTH) continue;
    // Round into the middle of it, or, seen late, as near the far side as leaves him clear of it: as wide as he can go
    // without touching anything
    const edge = Math.min(TURN_CLEAR, width / 2), middle = k.ahead + from + width / 2, last = k.ahead + from + width - edge;
    let r = 0, in_ = 0;
    for (const radius of TURN_RADII) {
      if (radius > Math.max(8, k.across + 2)) continue;
      for (const line of [middle, (middle + last) / 2, last]) {
        if (line < radius || (r = radius) === 0) { r = 0; continue; }
        for (let a = 0.15; a < 1.6 && r; a += 0.2) {
          const along = line - radius + Math.sin(a) * radius, over = radius - Math.cos(a) * radius;
          if (solidAt(controllers, p.x + fx * along + ix * over, y, p.z + fz * along + iz * over)) r = 0;
        }
        if (r) { in_ = line; break; }
      }
      if (r) break;
    }
    if (!r) continue;
    // (where two buildings stand wall to wall, that's the seam between them: the block's own corner is the last before it opens)
    let corner = k;
    if (from > 0.5) for (const q of found) if (q.ahead > corner.ahead && q.ahead < k.ahead + from + 1.3 && Math.abs(q.across - k.across) < 6) corner = q;
    turn.x = corner.x; turn.z = corner.z; turn.width = k.ahead + from + width - corner.ahead; turn.radius = r;
    turn.cx = p.x + fx * (in_ - r) + ix * r; turn.cz = p.z + fz * (in_ - r) + iz * r;
    turn.ahead = in_ - r;
    turn.line = middle;
    turn.to = Math.atan2(k.dx, k.dz);
    return true;
  }
  return false;
}
// What the stick and the buttons make of that: starts it, keeps it up to date and gives it up. Returns the way he's to
// steer while it's on (and for a moment after it), or null for wherever the stick says
function planTurn(controllers, ent, wantYaw, stickMag, held, pair, dt) {
  const T = ent.turn, v = ent.velocity;
  if (ent.second.turning) return Math.atan2(v.x, v.z); // (on his way round already)
  if (T.after > 0) {
    T.after -= dt;
    if (stickMag > 0.3 && Math.abs(angleDiff(ent.stickAngle, T.stick)) < 0.35) return T.to;
    T.after = 0;
  }
  const flying = ent.state === 'air' || ent.state === 'swing';
  if (ent.state === 'whip') return null; // (on his way round)
  if (!flying || !held || wantYaw === null || stickMag < 0.4) { T.on = false; return null; }
  if (!T.on) {
    if (pair || ent.web.whip || Math.hypot(v.x, v.z) < 8) return null;
    // (off the street he's on, not the way he's drifting across it)
    let yaw = Math.atan2(ent.courseX, ent.courseZ);
    const grid = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(angleDiff(grid, yaw)) < COURSE_SNAP) yaw = grid;
    const off = angleDiff(wantYaw, yaw);
    T.over = Math.abs(off) > TURN_OVER[0] && stickMag > 0.8 ? T.over + dt : 0;
    if (Math.abs(off) < TURN_ANGLE || Math.abs(off) > WHIP_ANGLE) return null;
    const pressed = T.since <= TURN_PRESS || (!ent.webSpent && ent.state === 'air');
    if (!pressed && T.over < TURN_OVER[1]) return null;
    T.side = Math.sign(off); T.yaw = yaw; T.stick = ent.stickAngle;
    T.on = findTurn(controllers, ent.position, yaw, T.side, Math.hypot(v.x, v.z), T) && (pressed || T.ahead < TURN_OVER[2]);
    T.far = T.line > redirectRoom(ent) + REDIRECT_SPARE * Math.hypot(v.x, v.z);
    T.fresh = ent.web.swingTime < 0.3;
    T.slide = ent.web.phase !== 'none';
  } else {
    const off = angleDiff(wantYaw, T.yaw);
    T.on = off * T.side > TURN_ANGLE * 0.6 && (ent.web.whip || findTurn(controllers, ent.position, T.yaw, T.side, Infinity, T));
  }
  if (!T.on) return null;
  // (a web already carrying him across the avenue takes him straight on down it instead: what he swings about slides over
  // in line with him, and, if the web's only just gone out, ahead of him, the web let out or taken in as it does. Eased,
  // once it's holding him: moved all at once, it would snap him over with it)
  const web = ent.web, p = ent.position;
  if (web.phase === 'none') T.slide = false; // (his next one's thrown that way anyway)
  if (T.slide && !web.whip && !web.double) {
    const fx = Math.sin(T.yaw), fz = Math.cos(T.yaw), holding = web.phase === 'attached', k = holding ? 1 - Math.exp(-dt * TURN_SLIDE) : 1;
    _center.set(p.x, p.y + 1, p.z);
    const was = _center.distanceTo(web.pivot), bx = web.pivot.x - p.x, bz = web.pivot.z - p.z;
    const ahead = bx * fx + bz * fz, across = bx * fz - bz * fx;
    const on = T.fresh && (!holding || !web.caught) ? Math.max(0, web.pivot.y - p.y - ahead) : 0;
    web.pivot.x += (fx * on - fz * across) * k; web.pivot.z += (fz * on + fx * across) * k;
    const now = _center.distanceTo(web.pivot) - was;
    if (holding) { web.length = Math.max(6, web.length + now); web.targetLength = Math.max(6, web.targetLength + now); }
    if (T.fresh) { web.dirX = fx; web.dirZ = fz; }
    web.chosen = false;
  }
  // (drifting over to that side already, he straightens up first: he'd be on the wall before the corner)
  const drift = angleDiff(Math.atan2(v.x, v.z), T.yaw) * T.side;
  if (!ent.web.whip && drift > 0.05) steerVelocity(ent, -T.side * Math.min(1, drift * 4) * TURN_STRAIGHTEN / AIR_TURN_RATE, dt);
  return T.yaw;
}
// Throws the web that takes him round: to the near corner, or, too low for that, to whatever stands high enough by the
// mouth of the street, and lets go of the one he's on
function shootTurn(controllers, ent) {
  const T = ent.turn, p = ent.position, y = p.y + 5;
  const fx = Math.sin(T.yaw), fz = Math.cos(T.yaw), dx = Math.sin(T.to), dz = Math.cos(T.to);
  const spots = [[0, 0]];
  for (const deep of [0, 12, 26, 40]) spots.push([T.width, deep], [0, deep]);
  for (const [w, deep] of spots) {
    // (just inside its face)
    const out = w ? 1 : -1, x = T.x + fx * (w + out * (w ? 1.6 : 0.6)) + dx * (deep + 0.6), z = T.z + fz * (w + out * (w ? 1.6 : 0.6)) + dz * (deep + 0.6);
    if (!solidAt(controllers, x, y, z)) continue;
    const web = ent.web;
    if (web.phase !== 'none') releaseWeb(controllers, ent, false);
    _cornerOut.x = x - fx * out * 0.6 - dx * 0.6; _cornerOut.y = y; _cornerOut.z = z - fz * out * 0.6 - dz * 0.6;
    const nx = -fx * out - (deep ? 0 : dx), nz = -fz * out - (deep ? 0 : dz), n = Math.hypot(nx, nz);
    _cornerOut.nx = nx / n; _cornerOut.nz = nz / n;
    _cornerOut.px = T.cx; _cornerOut.pz = T.cz;
    startWhip(ent, _cornerOut, T.side, T.to, { x: fx, z: fz });
    return true;
  }
  return false;
}

// A second web, thrown from his free hand while the first still holds him: it goes to the building on the inside of the turn, a
// little way down the new street (caught, till he's come round to it, on the corner between), and takes him over from the
// first as he comes round. Two pulls add up: the way he turns is worked out for him, square to his motion, so he
// keeps all his speed; the rest of it is the swing he's on, and then the one he goes on into
function createSecond() {
  const at = () => new THREE.Vector3();
  return {
    move: 'turn',      // what it's for: a turn, or a tug on it to one side ('yank') or up ('over')
    live: false,       // there's one, or the last of one to be seen
    on: false,         // it's his free hand's (and not yet the web he swings on)
    turning: false,    // he's on his way round
    time: 0, side: 1, hand: 1,   // s since he fired; the side he turns to (1 his left); the hand it's from
    round: 1, along: 0, yaw: 0, to: 0, // how long he takes round it (of REDIRECT_TIME), how far he is, and from which way to which
    clock: 0, straight: 0,       // s into it, not counting any it's still too soon to turn for; m he goes straight on for first
    length: 1, pace: 0, swapped: false, gone: 0, share: 0, bent: false, splat: null,
    anchor: at(), normal: at(), hold: at(), over: at(), from: at(), speed: at(), first: at(), firstNormal: at(),
    cornerX: 0, cornerZ: 0, dirX: 0, dirZ: 1,
    whirl: false, count: 0, swapAt: 0, // he spins round it this time; turns made on one; its `clock` as he let the old web go
    far: 0, aside: at(),               // a tug: how far (m) it takes him, and which way...
    rate: at(), jolt: at(),            // ...how fast it's doing that just now (m/s), and how much that has changed since he last felt it
    pressed: 0, pressTime: 0, pressYaw: null // the other web button, pressed while he's on a web (which hand's), for how long, and the stick meanwhile
  };
}
// How far he's come round, `u` of the way along it: eased in, hardest in the middle, eased out
function redirectTurned(u) {
  u = Math.max(0, Math.min(1, u));
  return u - Math.sin(2 * Math.PI * u) / (2 * Math.PI) * 0.75;
}
// How far before the middle of the new street he has to throw it, at the speed he's going
function redirectRoom(ent) {
  const pace = Math.hypot(ent.velocity.x, ent.velocity.z);
  return pace * REDIRECT_TIGHT + Math.max(REDIRECT_RADIUS[0], Math.min(REDIRECT_RADIUS[1], pace * REDIRECT_TIME * REDIRECT_SHORT));
}
function shootSecond(controllers, ent) {
  const T = ent.turn, S = ent.second, p = ent.position, v = ent.velocity, web = ent.web;
  const pace = Math.hypot(v.x, v.z), fx = Math.sin(T.yaw), fz = Math.cos(T.yaw), dx = Math.sin(T.to), dz = Math.cos(T.to);
  if (v.y > REDIRECT_STEEP) return false;
  const radius = Math.min(T.line, redirectRoom(ent)) - pace * REDIRECT_TIGHT, straight = Math.max(0, T.line - redirectRoom(ent)), length = radius / REDIRECT_SHORT, by = angleDiff(T.to, T.yaw);
  // The way round has to be clear, with some to spare on each side
  let x = p.x + fx * (pace * REDIRECT_TIGHT + straight), z = p.z + fz * (pace * REDIRECT_TIGHT + straight);
  for (let i = 0; i < 16; i++) {
    const yaw = T.yaw + by * redirectTurned((i + 0.5) / 12), sx = Math.sin(yaw), sz = Math.cos(yaw);
    x += sx * length / 12; z += sz * length / 12;
    for (const w of [-2.2, 0, 2.2]) if (solidAt(controllers, x + sz * w, p.y - 4, z - sx * w)) return false;
  }
  let found = false;
  for (const up of REDIRECT_UP) {
    for (const deep of REDIRECT_DEEP) {
      const ax = T.x + dx * deep, az = T.z + dz * deep;
      if (!solidAt(controllers, ax - fx * 0.7, p.y + up + 0.5, az - fz * 0.7) || solidAt(controllers, ax + fx * 1.2, p.y + up, az + fz * 1.2)) continue;
      S.anchor.set(ax, p.y + up, az); found = true;
      break;
    }
    if (found) break;
  }
  if (!found) return false;
  S.live = S.on = S.turning = true;
  S.move = 'turn'; S.whirl = ++S.count % REDIRECT_WHIRL === 0;
  S.swapped = S.bent = false;
  S.time = S.clock = S.along = S.gone = S.share = 0;
  S.straight = straight;
  S.splat = null;
  S.side = T.side; S.hand = -web.side;
  S.yaw = T.yaw; S.to = T.to; S.length = length;
  S.round = Math.max(0.7, Math.min(1.5, length / pace / REDIRECT_TIME));
  S.pace = pace;
  S.normal.set(fx, 0, fz);
  S.hold.copy(S.anchor);
  S.cornerX = T.x; S.cornerZ = T.z; S.dirX = dx; S.dirZ = dz;
  S.over.set(p.x + fx * T.line + dx * (radius + REDIRECT_OVER[0]), p.y + REDIRECT_OVER[1], p.z + fz * T.line + dz * (radius + REDIRECT_OVER[0]));
  T.on = false;
  ent.webSpent = true;
  if (web.style === SWING_BOTH_HANDS) web.style = ent.lastSwingStyle = 'pump'; // (his other hand's needed)
  if (typeof ent.onWebShot === 'function') ent.onWebShot(S.anchor.distanceTo(p));
  return true;
}
// A tap of the other web button (`asked`: where the stick points, or null): the tug, to that side or over. False with nothing to
// throw it at that way, or no room to go
const _tugHit = { t: 0, nx: 0, ny: 0, nz: 0, top: 0 };
function shootTug(controllers, ent, asked) {
  const S = ent.second, web = ent.web, p = ent.position, v = ent.velocity, dir = travelDirection(ent);
  const off = asked === null ? 0 : angleDiff(asked, Math.atan2(dir.x, dir.z));
  if (Math.abs(off) > TUG_BACK) return false;
  const yank = Math.abs(off) > TUG_STICK, side = yank ? Math.sign(off) : -web.side;
  const lx = dir.z * side, lz = -dir.x * side; // (to that side)
  let far = OVER_HIGH;
  if (yank) {
    // As far as there's room for, all along the way he goes meanwhile
    const pace = Math.hypot(v.x, v.z);
    far = YANK_FAR;
    for (let on = 0; on <= 1; on += 0.2) {
      const x = p.x + dir.x * pace * on, z = p.z + dir.z * pace * on;
      for (let w = 1; w < far + YANK_CLEAR; w++) if (solidAt(controllers, x + lx * w, p.y + 1, z + lz * w) || solidAt(controllers, x + lx * w, p.y - 3, z + lz * w)) far = w - YANK_CLEAR;
    }
    if (far < YANK_LEAST) return false;
  }
  let found = false;
  const oy = p.y + 1.3;
  for (const [aside, up, ahead] of yank ? YANK_WAYS : OVER_WAYS) {
    let dx = lx * aside + dir.x * ahead, dy = up, dz = lz * aside + dir.z * ahead, best = TUG_REACH[1];
    const n = Math.hypot(dx, dy, dz);
    dx /= n; dy /= n; dz /= n;
    for (const c of controllers.nearColliders(p.x + dx * 30, p.z + dz * 30, 34)) {
      if (!rayBox(c, p.x, oy, p.z, dx, dy, dz, best, _tugHit)) continue;
      best = _tugHit.t; found = true;
      S.anchor.set(p.x + dx * best, oy + dy * best, p.z + dz * best); S.normal.set(_tugHit.nx, _tugHit.ny, _tugHit.nz);
    }
    if (found && best >= TUG_REACH[0]) break;
    found = false;
  }
  if (!found) return false;
  S.move = yank ? 'yank' : 'over';
  S.live = S.on = true;
  S.turning = S.swapped = S.bent = S.whirl = false;
  S.time = S.clock = S.gone = S.share = 0;
  S.round = 1; S.splat = null;
  S.hand = -web.side; S.side = yank ? side : S.hand;
  S.far = far;
  S.aside.set(yank ? lx : 0, yank ? 0 : 1, yank ? lz : 0);
  S.rate.set(0, 0, 0);
  S.hold.copy(S.anchor);
  ent.turn.on = false; ent.turn.over = -1; ent.turn.since = Infinity; // (a tap, so not a turn)
  if (web.style === SWING_BOTH_HANDS) web.style = ent.lastSwingStyle = 'pump';
  if (typeof ent.onWebShot === 'function') ent.onWebShot(S.anchor.distanceTo(p));
  return true;
}
// The other web button, down on a web he goes on holding: let go of quickly it's a tug. (Till then it may still be: see tapping)
function tapSecond(controllers, ent, now, had, held, asked, dt) {
  const S = ent.second, fresh = now & ~had & 3, web = ent.web;
  const on = ent.state === 'swing' && web.phase === 'attached' && !web.double && !web.whip && held;
  if (!on) { S.pressed = 0; return; }
  if (fresh && ent.webHeld && !S.live) { S.pressed = fresh & 1 ? 1 : 2; S.pressTime = 0; S.pressYaw = asked; return; }
  if (!S.pressed) return;
  S.pressTime += dt;
  if (asked !== null) S.pressYaw = asked; // (stick and button let go together, the stick still counts)
  if (S.pressTime >= TAP_TIME) S.pressed = 0;
  else if (!(now & S.pressed)) { S.pressed = 0; shootTug(controllers, ent, S.pressYaw); }
}
// How fast the tug takes him `t` s after it's tight, for each metre it does in all. Over: up, and back down into the same swing
function tugRate(move, t) {
  if (t <= 0) return 0;
  const wave = (u) => (u <= 0 || u >= 1 ? 0 : 2 * Math.sin(Math.PI * u) ** 2);
  if (move === 'over') return wave(t / OVER_UP) / OVER_UP - wave((t - OVER_UP) / OVER_DOWN) / OVER_DOWN;
  return smoothstep01(t / YANK_QUICK) * Math.exp(-YANK_SLOW * Math.max(0, t - YANK_QUICK)) / (YANK_QUICK / 2 + 1 / YANK_SLOW);
}
const _tugWas = new THREE.Vector3();
// He's moved by it with what he swings about, the two together, so whatever it does the swing he's on goes on just as it was
// (see where he's moved). Let go in the middle of it, he takes it with him
function stepTug(ent) {
  const S = ent.second, t = S.time - REDIRECT_TIGHT;
  S.clock = S.time;
  _tugWas.copy(S.rate);
  S.rate.copy(S.aside).multiplyScalar(S.far * tugRate(S.move, t));
  S.jolt.addScaledVector(S.rate, 1).addScaledVector(_tugWas, -1);
  S.share = smoothstep01(t / 0.12) * (1 - smoothstep01((S.time - TUG_SNAP) / 0.35));
  if (S.on && S.time >= TUG_SNAP) dropSecond(ent, true);
}
function tugOver(S) { return S.move === 'turn' || S.time - REDIRECT_TIGHT > (S.move === 'over' ? OVER_UP + OVER_DOWN : 1.5); }
// How much he's up over what he's hauled himself over
function tugOverIt(S) {
  const t = S.live && S.move === 'over' ? S.time - REDIRECT_TIGHT : 0;
  return smoothstep01((t - 0.1) / 0.3) * (1 - smoothstep01((t - OVER_UP - 0.3) / 0.6));
}
// How far round he is, spinning round the new web of a turn (0: he isn't)
function whirled(S) {
  if (!S.live || !S.whirl || !S.swapped) return 0;
  const u = (S.clock - S.swapAt) / (WHIRL_TIME * S.round);
  return u >= 1 ? 0 : -S.hand * Math.PI * 2 * smoothstep01(u);
}
// Lets go of it (or gives it up): it springs back to the wall. (A tug goes on moving him a while after: `on`)
function dropSecond(ent, on = false) {
  const S = ent.second;
  if (S.move !== 'turn' && !on) {
    const up = Math.max(0, S.rate.y);
    ent.velocity.x += S.rate.x; ent.velocity.z += S.rate.z; ent.velocity.y += up;
    S.jolt.x -= S.rate.x; S.jolt.y -= S.rate.y; S.jolt.z -= S.rate.z;
    S.rate.set(0, 0, 0);
    S.far = 0;
  }
  if (S.on) {
    S.on = false; S.gone = 1e-4;
    if (S.splat) S.splat.held = false;
    S.speed.copy(ent.velocity).multiplyScalar(0.8);
    S.first.copy(S.anchor); S.firstNormal.copy(S.normal);
  }
  S.turning = false;
}
const _firstWay = new THREE.Vector3();
function stepSecond(controllers, ent, dt) {
  const S = ent.second;
  if (!S.live) return;
  const web = ent.web, p = ent.position, v = ent.velocity, T = ent.turn, before = S.time;
  S.time += dt;
  if (S.time <= REDIRECT_TIGHT || S.straight <= 0) S.clock += dt;
  if (S.gone > 0) { S.gone += dt; S.from.addScaledVector(S.speed, dt * Math.max(0, 1 - S.gone / 0.5)); }
  if (ent.state !== 'swing') { dropSecond(ent); S.share = Math.max(0, S.share - dt * 5); }
  if (before <= REDIRECT_TIGHT && S.time > REDIRECT_TIGHT && S.on) S.splat = ent.webs ? stickSplat(ent, S.anchor, S.normal, true) : null;
  if (S.move !== 'turn' && ent.state === 'swing') stepTug(ent);
  else if (S.turning) {
    S.share = Math.min(1, S.share + (S.time > REDIRECT_TIGHT ? dt / 0.2 : 0));
    // (what he has lost of it on the way in comes back over a few frames, not in one)
    const flat = Math.hypot(v.x, v.z), pace = Math.max(flat, Math.min(S.pace * REDIRECT_KEEP, flat + REDIRECT_REGAIN * dt));
    if (v.y > REDIRECT_RISE) v.y += (REDIRECT_RISE - v.y) * (1 - Math.exp(-dt * WHIP_LEVEL));
    // (the old web only holds him up by now: past the bottom of its arc it would have him up it, and slow him down)
    if (S.on) {
      const carry = smoothstep01(S.time / 0.15) * smoothstep01((web.arc + 0.35) / 0.45) * dt;
      web.pivot.x += v.x * carry; web.pivot.z += v.z * carry;
    }
    if (S.time > REDIRECT_TIGHT && S.straight > 0) S.straight -= pace * dt;
    else if (S.time > REDIRECT_TIGHT) {
      if (S.along === 0) S.yaw = Math.atan2(v.x, v.z);
      S.along = Math.min(1, S.along + pace * dt / S.length);
      const yaw = S.yaw + angleDiff(S.to, S.yaw) * redirectTurned(S.along);
      v.x = Math.sin(yaw) * pace; v.z = Math.cos(yaw) * pace;
    }
    const past = (p.x - S.cornerX) * S.normal.x + (p.z - S.cornerZ) * S.normal.z; // (m past the corner's face)
    if (S.on && S.along > REDIRECT_SWAP && (past > -0.5 || S.along > REDIRECT_SWAP + 0.2)) {
      // It has his weight now: it's the web he's on, and the first is let go
      S.on = false; S.swapped = true; S.gone = 1e-4; S.swapAt = S.clock;
      S.first.copy(web.anchor); S.firstNormal.copy(web.normal);
      S.speed.copy(v).multiplyScalar(0.8);
      if (ent.model) S.from.copy(ent.model.hands[web.side > 0 ? 0 : 1]);
      releaseSplat(ent);
      web.side = S.hand; ent.nextSide = -web.side;
      web.anchor.copy(S.anchor); web.aim.copy(S.anchor); web.normal.copy(S.normal); web.pivot.copy(S.over);
      web.dirX = S.dirX; web.dirZ = S.dirZ;
      web.chosen = web.passedBottom = web.rising = web.turned = false;
      web.caught = true;
      web.swingTime = 0.5; web.arc = -1; noSurge(web);
      web.distance = web.anchor.distanceTo(p); web.travelled = web.distance; web.style = 'pump';
      attachWeb(controllers, ent);
      if (web.splat && web.splat !== S.splat) { web.splat.held = false; web.splat.life = 0; }
      web.splat = S.splat;
    }
    if (S.along >= 1) {
      // Round: straight on down the new street, whatever the stick was doing to ask for it
      S.turning = false;
      ent.courseX = S.dirX; ent.courseZ = S.dirZ;
      T.to = S.to; T.stick = ent.stickAngle; T.after = TURN_AFTER;
    }
  } else S.share = Math.max(0, S.share - dt / 0.5);
  // Round the corner of the block from him it's caught on the corner's edge, and straightens as he comes round it
  S.bent = false;
  S.hold.copy(S.anchor);
  if (S.on || (S.move !== 'turn' && S.share > 0 && web.phase === 'attached')) {
    const short = S.move !== 'turn' ? 0 : (S.cornerX - p.x) * S.normal.x + (S.cornerZ - p.z) * S.normal.z;
    if (short > 0) {
      const near = Math.hypot(S.cornerX - p.x, S.cornerZ - p.z), far = Math.hypot(S.anchor.x - S.cornerX, S.anchor.z - S.cornerZ);
      S.hold.set(S.cornerX, p.y + 1.5 + (S.anchor.y - p.y - 1.5) * near / (near + far), S.cornerZ);
      S.bent = S.time > REDIRECT_TIGHT;
    }
    // (which way is up to him, between the two)
    _firstWay.subVectors(web.anchor, p).normalize();
    _center.subVectors(S.hold, p).normalize();
    web.aim.copy(p).addScaledVector(_firstWay, 30 * (1 - 0.55 * S.share)).addScaledVector(_center, 30 * 0.55 * S.share);
  } else if (!S.swapped && web.phase !== 'none' && !web.double) web.aim.copy(web.anchor);
  if (!S.turning && S.share <= 0 && (S.gone <= 0 || S.gone > 0.7) && (tugOver(S) || ent.state !== 'swing')) { S.live = false; S.rate.set(0, 0, 0); }
}
// Where its strand runs (or the first's, let go of): false when there's nothing to see
function secondStrand(ent, hands, from, to) {
  const S = ent.second;
  if (!S.live) return false;
  if (S.gone > 0) {
    if (S.gone >= 0.7) return false;
    const u = S.gone / 0.7;
    from.lerpVectors(S.from, S.first, 0.97 * u * u); to.copy(S.first);
    return true;
  }
  const t = Math.min(1, (S.time - REDIRECT_AIM) / (REDIRECT_TIGHT - REDIRECT_AIM));
  if (!S.on || t <= 0) return false;
  const hand = hands[S.hand > 0 ? 0 : 1];
  S.from.copy(hand); from.copy(hand); to.lerpVectors(hand, S.hold, t);
  return true;
}
// The shapes he goes through on it: [s, for the usual time round; pose], and back into the swing's own
const REDIRECT_POSES = [[0, null], [0.12, 'redirectAim'], [0.24, 'redirectAim'], [0.42, 'redirectBoth'], [0.54, 'redirectBoth'], [0.74, 'redirectSweep'], [1.1, 'redirectSweep'], [1.5, null]];
const WHIRL_POSES = [[0, null], [0.12, 'redirectAim'], [0.24, 'redirectAim'], [0.42, 'redirectBoth'], [0.5, 'redirectBoth'], [0.66, 'redirectWhirl'], [0.94, 'redirectWhirl'], [1.14, 'redirectOpen'], [1.3, 'redirectOpen'], [1.65, null]];
const YANK_POSES = [[0, null], [0.12, 'redirectAim'], [0.21, 'redirectAim'], [0.36, 'sideYank'], [0.56, 'sideYank'], [0.78, 'sideYankOut'], [1, 'sideYankOut'], [1.35, null]];
const OVER_POSES = [[0, null], [0.12, 'pullOverAim'], [0.21, 'pullOverAim'], [0.4, 'pullOver'], [0.74, 'pullOver'], [0.98, 'sideYankOut'], [1.1, 'sideYankOut'], [1.4, null]];
const _secondA = {}, _secondB = {};
function secondPose(t, ent) {
  const S = ent.second, P = HERO_MOVES.poses;
  if (!S.live || (S.move === 'turn' && !S.on && !S.swapped)) return;
  if (!_secondA.spine) for (const name of JOINTS) { _secondA[name] = { x: 0, y: 0, z: 0 }; _secondB[name] = { x: 0, y: 0, z: 0 }; }
  const u = S.clock <= REDIRECT_TIGHT ? S.clock : REDIRECT_TIGHT + (S.clock - REDIRECT_TIGHT) / S.round;
  const keys = S.move === 'yank' ? YANK_POSES : S.move === 'over' ? OVER_POSES : S.whirl ? WHIRL_POSES : REDIRECT_POSES;
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const k = smoothstep01((u - keys[i][0]) / (keys[i + 1][0] - keys[i][0])), a = keys[i][1], b = keys[i + 1][1];
  const into = (out, pose) => {
    for (const name of JOINTS) setPose(out, name, 0, 0, 0);
    addPose(out, P[pose], 1, S.hand);
    // (from the hand on the outside, across him: his chest and head still turn the way he's going)
    if (S.hand !== S.side) for (const name of ['spine', 'neck']) { out[name].y *= -1; out[name].z *= -1; }
  };
  into(_secondA, a || b); into(_secondB, b || a);
  mixPose(_secondA, _secondB, k);
  const w = (a ? 1 - k : 0) + (b ? k : 0), bend = ent.web.phase === 'attached' ? turnBend(ent) * hardTurn(ent) : 0;
  _secondA.spine.z += bend * 0.7; _secondA.neck.z += bend * 0.4;
  mixPose(t, _secondA, w);
}

const _cornerOut = { x: 0, y: 0, z: 0, px: 0, pz: 0, nx: 0, nz: 0 };

// A web to the corner on the inside of a turn (see findCorner), to whip round it until he heads `yaw`
function shootWhip(controllers, ent, side, yaw) {
  const p = ent.position;
  const dir = travelDirection(ent);
  const corner = findCorner(controllers, p.x, p.y + 1.0, p.z, dir.x, dir.z, side, _cornerOut);
  if (!corner) return false;
  startWhip(ent, corner, side, yaw, dir);
  return true;
}
function startWhip(ent, corner, side, yaw, dir) {
  const p = ent.position;
  const web = ent.web;
  web.side = side;
  ent.nextSide = -side;
  ent.gliding = false;
  web.travelled = 0;
  web.shotTime = 0;
  web.aimTime = HERO_MOVES.feel.webAim;
  web.swingTime = 0;
  web.style = nextSwingStyle(ent, Infinity);
  web.arc = -1;
  noSurge(web);
  web.passedBottom = web.rising = web.caught = web.turned = false;
  web.dirX = dir.x;
  web.dirZ = dir.z;
  web.phase = 'shooting';
  web.chosen = web.double = false;
  web.whip = true;
  web.whipYaw = yaw;
  web.whipTurned = 0;
  ent.webSpent = true;
  web.anchor.set(corner.x, corner.y, corner.z);
  web.normal.set(corner.nx, 0, corner.nz);
  web.aim.copy(web.anchor);
  web.pivot.set(corner.px, corner.y, corner.pz);
  web.distance = web.anchor.distanceTo(_center.set(p.x, p.y + 1.3, p.z));
}

function attachWhip(ent) {
  const web = ent.web;
  const p = ent.position;
  // The radius he'll go round at: how far across from the corner he is, square to the way he was going when he threw
  // the web (steering in towards the corner as it flies doesn't tighten it into a hairpin)
  const ix = web.dirZ * web.side, iz = -web.dirX * web.side;
  const d = Math.hypot(p.x - web.pivot.x, p.z - web.pivot.z);
  web.whipRadius = Math.max(WHIP_RADIUS_MIN, Math.min(d, (web.pivot.x - p.x) * ix + (web.pivot.z - p.z) * iz));
  web.length = Math.max(web.whipRadius, d);
  web.phase = 'attached';
  ent.state = 'whip';
  web.splat = ent.webs ? stickSplat(ent, web.anchor, web.normal, true) : null;
}

// Flung through the air fast enough, he shows off: one of TRICKS (`side`: -1 mirrors it), in `time` seconds
function startTrick(ent, name = 'front', side = 1, time = TRICKS[name].time) {
  ent.flip = 0;
  ent.trick = name;
  ent.trickSide = side;
  ent.trickTime = time;
  ent.trickFrom = null;
  ent.tookOff = ent.showy = false; // (one to a flight)
  ent.trickRest = TRICK_REST[0] + Math.floor(Math.random() * (TRICK_REST[1] - TRICK_REST[0] + 1)) + (name === ent.lastTrick ? 1 : 0);
  ent.lastTrick = name;
  ent.trickSeed = Math.random();
}

// Taking to the air: does he feel like a trick this time? Not for a flight or two after the last one
function feelsShowy(ent) {
  ent.showy = ent.trickRest <= 0 && Math.random() < TRICK_SHARE;
  if (ent.trickRest > 0) ent.trickRest--;
  return ent.showy;
}

// (a trick off a web is mirrored for the hand that let go of it)
function webSide(ent) {
  return ent.web.side > 0 ? 1 : -1;
}

// How long he'll be in the air, if nobody does anything about it: to the street, or to a roof under where he's going
function airTimeLeft(controllers, ent) {
  const p = ent.position, v = ent.velocity;
  let floor = -Infinity;
  for (const t of [0, 0.5, 1]) floor = Math.max(floor, groundAt(controllers, p.x + v.x * t, p.z + v.z * t, p.y));
  return (v.y + Math.sqrt(v.y * v.y + 2 * GRAVITY * Math.max(0, p.y - floor))) / GRAVITY;
}

// One of `tricks`, not the last one again, if there's the time for it: `left` seconds of it, at most
function startBigTrick(controllers, ent, tricks, left = Infinity) {
  const time = Math.min(left, airTimeLeft(controllers, ent) - TRICK_SPARE);
  const fit = tricks.filter((name) => name !== ent.bigTrick && TRICKS[name].time * (TRICKS[name].least || TRICK_HURRY) <= time);
  if (!fit.length) return false;
  ent.bigTrick = fit[Math.floor(Math.random() * fit.length)];
  startTrick(ent, ent.bigTrick, webSide(ent), Math.min(time, TRICKS[ent.bigTrick].time));
  return true;
}

// The trick that goes with a take-off, if there's the time for it
function startTwist(controllers, ent) {
  const time = Math.min(TRICKS.twist.time, airTimeLeft(controllers, ent) - TRICK_SPARE);
  if (time < TRICKS.twist.time * TRICK_HURRY) return false;
  startTrick(ent, 'twist', webSide(ent), time);
  return true;
}

// In the air, his hands free: carries on with the trick he's in, or waits for the next web and, if it doesn't come,
// goes for one he can start in mid-flight
function airTricks(controllers, ent, held, dt) {
  const { zip, web } = ent;
  if (ent.flip < 1) {
    const before = ent.flip, at = TRICKS[ent.trick].zip;
    ent.flip = Math.min(1, ent.flip + dt / ent.trickTime);
    // (head down on his back: a web ahead pulls him round, the right way up again. It doesn't count as one of the
    // three he can zip in a row)
    if (at && before < at && ent.flip >= at && ent.state === 'air' && web.phase === 'none' && !ent.gliding && !ent.diving && webZip(controllers, ent)) zip.chain--;
  }
  if (ent.state === 'air' && ent.flown >= 0) ent.flown += dt;
  const free = ent.state === 'air' && web.phase === 'none' && !held && !ent.gliding && !ent.diving && zip.pull <= 0 && zip.anim < 0;
  if (ent.state !== 'air' || web.phase !== 'none') ent.tookOff = false;
  ent.freeTime = free ? ent.freeTime + dt : Math.min(0, ent.freeTime);
  if (!free) { if (ent.flip >= 1) ent.freeTime = 0; return; }
  // Run off a roof, or jumped off it: with the way down to do it in, the trick that goes with a take-off
  if (ent.tookOff && ent.flip >= 1 && ent.freeTime >= 0.06) {
    ent.tookOff = ent.showy = false;
    if (airTimeLeft(controllers, ent) > TRICK_HIGH && feelsShowy(ent) && Math.hypot(ent.velocity.x, ent.velocity.z) > TRICK_RUN) startTwist(controllers, ent);
  }
  if (ent.showy && ent.flip >= 1 && ent.freeTime >= TRICK_WAIT) {
    ent.freeTime = TRICK_WAIT - 0.1; // (no time for one: he looks again in a tenth of a second)
    startBigTrick(controllers, ent, FLOAT_TRICKS);
  }
}

const SURGE_FLUNG = 9;           // m/s: the most a yank he lets go in the middle of leaves him with
function releaseWeb(controllers, ent, boost) {
  const web = ent.web;
  if (web.phase === 'attached' && boost) {
    const dir = travelDirection(ent);
    const v = ent.velocity;
    const p = ent.position;
    // (in the middle of a yank he's going up the web as fast as it's coming in, and goes on doing so)
    if (web.surge >= 0 && web.surgeRate > 0) v.addScaledVector(_offset.subVectors(web.pivot, p).normalize(), Math.min(web.surgeRate, SURGE_FLUNG));
    // Letting go on the way up flings you on: an upward & forward kick, and a flip at speed. The kick fades out
    // high above the street so that chained swings stay among the buildings instead of climbing over them
    const height = p.y - controllers.getGroundHeight(p.x, p.z, 'person');
    const lift = Math.max(0, Math.min(1, (RELEASE_LIFT_CEILING - height) / 32));
    v.y = Math.min(Math.max(v.y, 0) * (0.55 + 0.45 * lift) + RELEASE_BOOST_UP * lift, RELEASE_UP_MAX);
    // (a double web flings harder)
    const fwd = RELEASE_BOOST_FWD * (web.double ? DOUBLE_BOOST : 1);
    v.x += dir.x * fwd;
    v.z += dir.z * fwd;
    // (what he shows off with, if he does: the spin of a swing that was turning goes on, whichever way it was; left to
    // himself between webs lately, a big one; or a quick one, or he waits and sees)
    if (feelsShowy(ent) && v.length() > TRICK_SPEED) {
      if (Math.abs(ent.swingTurn) > TRICK_TURN) startTrick(ent, 'kick', ent.swingTurn > 0 ? -1 : 1);
      else if (!(ent.coast >= TRICK_COAST && startBigTrick(controllers, ent, BIG_TRICKS, ent.coast * 1.1)) && Math.random() < 0.75) startTrick(ent, 'tuck', webSide(ent));
    }
  }
  web.phase = 'none';
  web.whip = false;
  releaseSplat(ent);
  dropSecond(ent);
  if (ent.state === 'swing' || ent.state === 'whip') ent.state = 'air';
  ent.flown = 0;
  ent.webCooldown = 0.16;
}

function clampSpeed(v) {
  const s = v.length();
  if (s > MAX_SPEED) v.multiplyScalar(MAX_SPEED / s);
}

function smoothstep01(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

// Signed shortest angle from b to a
function angleDiff(a, b) {
  let d = a - b;
  d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
  return d;
}

// Rotates the horizontal velocity (and the facing) for steering in the air
function steerVelocity(ent, turn, dt) {
  if (!turn) return;
  const a = turn * AIR_TURN_RATE * dt;
  const v = ent.velocity;
  const c = Math.cos(a), s = Math.sin(a);
  const x = v.x * c + v.z * s, z = -v.x * s + v.z * c;
  v.x = x; v.z = z;
  ent.heading += a;
}

// Hands-off assist: with no steering, momentum within ~25 degrees of an avenue or a street (the world's axes follow
// Manhattan's grid) eases onto it, so a held button runs straight down the canyon instead of drifting into a wall
function alignToGrid(ent, dt) {
  const v = ent.velocity;
  if (Math.hypot(v.x, v.z) < 4) return;
  const angle = Math.atan2(v.x, v.z);
  const nearest = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  const diff = nearest - angle;
  if (Math.abs(diff) > 0.45) return;
  steerVelocity(ent, Math.sign(diff) * Math.min(Math.abs(diff) / (AIR_TURN_RATE * dt), 0.35), dt);
}

// What's on a surface where a web struck: a small round web, joined by the strand's own fan once that's let go (see
// updateSpiderManVisuals); `held` ones stay until then, the rest fade over a few seconds
function stickSplat(ent, position, normal, held) {
  const splat = ent.webs.splats[ent.webs.next];
  ent.webs.next = (ent.webs.next + 1) % SPLATS;
  splat.held = held;
  splat.life = 1;
  splat.laid = '';
  splat.struck = false;
  splat.at.copy(position);
  splat.normal.copy(normal);
  splat.mesh.position.y = -500;
  return splat;
}

// Street lights within `r` of (x, z): the luminaire heads street-details.js placed, bucketed once into 40 m cells
function nearLamps(controllers, x, z, r) {
  const sites = controllers.lampSites;
  if (!sites || !sites.length) return [];
  const CELL = 40;
  if (!controllers._lampCells || controllers._lampCellsFor !== sites) {
    controllers._lampCells = new Map();
    controllers._lampCellsFor = sites;
    for (const s of sites) {
      const k = `${Math.floor(s.x / CELL)},${Math.floor(s.z / CELL)}`;
      if (!controllers._lampCells.has(k)) controllers._lampCells.set(k, []);
      controllers._lampCells.get(k).push(s);
    }
  }
  const out = [];
  for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) {
    for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) {
      const list = controllers._lampCells.get(`${ix},${iz}`);
      if (list) out.push(...list);
    }
  }
  return out;
}

// A tap: a web shot ahead that yanks him on, stuck to something real. A fan of rays (straight ahead first, then
// up, down and wider) looks within ~90 m for a building face, roof or ledge (no more than a few metres under his
// feet: aiming down costs more than aiming up). Buildings and rooftops win; a street light ahead is only the
// fallback when there's no building in reach. With nothing at all the tap does nothing (never sticks to thin air).
// Straight ahead reads best, at the height `want` (above level low down, to climb; level high up); below it is
// worse than above; nearer is snappier
function zipScore(lat, elev, dist, want = 0) {
  const off = elev - want;
  return -Math.abs(lat) * 20 - (off < 0 ? -off * 22 : off * 8) - dist * 0.05;
}

function findZipTarget(controllers, cx, cy, cz, fx, fz, out, feetY = cy - 1.3, ground = -Infinity) {
  const lx = fz, lz = -fx;
  // Low down a zip aims well up (still ahead), to help him gain height; high up it aims level
  const want = ZIP_AIM_LOW * (1 - Math.max(0, Math.min(1, (feetY - ground) / ZIP_AIM_HEIGHT)));
  const lowest = feetY - ZIP_BELOW;
  const candidates = controllers.nearColliders(cx + fx * 45, cz + fz * 45, 60).filter((c) => c.maxY > lowest);
  let best = null, bestScore = -Infinity;
  // Street lights: the lamp head itself, if it lies within the fan
  for (const lamp of nearLamps(controllers, cx + fx * 45, cz + fz * 45, 60)) {
    const dx = lamp.x - cx, dy = lamp.y - cy, dz = lamp.z - cz;
    const ahead = dx * fx + dz * fz;
    if (ahead < 6 || lamp.y < lowest) continue;
    const lat = (dx * lx + dz * lz) / ahead;
    const elev = dy / ahead;
    const dist = Math.hypot(dx, dy, dz);
    if (Math.abs(lat) > 0.5 || elev < -0.7 || elev > 0.9 || dist > ZIP_RANGE) continue;
    const score = zipScore(lat, elev, dist, want) - 30;
    if (score > bestScore) {
      bestScore = score;
      best = out;
      out.x = lamp.x; out.y = lamp.y; out.z = lamp.z;
      out.bnx = 0; out.bny = 1; out.bnz = 0;
      out.lamp = true;
    }
  }
  for (const elev of [-0.7, -0.45, -0.3, -0.15, -0.05, 0.08, 0.25, 0.5, 0.85]) {
    for (const lat of [0, 0.25, -0.25, 0.5, -0.5]) {
      _dir.set(fx + lx * lat, elev, fz + lz * lat).normalize();
      let t = ZIP_RANGE, found = false;
      for (const c of candidates) {
        if (rayBox(c, cx, cy, cz, _dir.x, _dir.y, _dir.z, t, _hit)) {
          t = _hit.t;
          found = true;
          out.nx = _hit.nx; out.ny = _hit.ny; out.nz = _hit.nz;
        }
      }
      if (!found || t < 6 || cy + _dir.y * t < lowest) continue;
      // A roof top is the best perch to pull towards
      const score = zipScore(lat, elev, t, want) + (out.ny > 0.5 ? 3 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = out;
        out.x = cx + _dir.x * t; out.y = cy + _dir.y * t; out.z = cz + _dir.z * t;
        out.bnx = out.nx; out.bny = out.ny; out.bnz = out.nz;
        out.lamp = false;
      }
    }
  }
  if (best) { best.nx = best.bnx; best.ny = best.bny; best.nz = best.bnz; }
  return best;
}

const _zipOut = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, bnx: 0, bny: 0, bnz: 0, lamp: false };

// `aimYaw`: a heading to zip towards instead of straight on (the stick pushed off his line of travel): the web goes
// that way and the yank turns his flight towards it, by up to ZIP_TURN, at a little of his speed
function webZip(controllers, ent, aimYaw = null) {
  const p = ent.position;
  const v = ent.velocity;
  const zip = ent.zip;
  const dir = aimYaw === null ? travelDirection(ent) : { x: Math.sin(aimYaw), z: Math.cos(aimYaw) };
  const cy = p.y + 1.3;
  const ground = controllers.getGroundHeight(p.x, p.z, 'person');
  const target = findZipTarget(controllers, p.x, cy, p.z, dir.x, dir.z, _zipOut, p.y, ground);
  if (!target) return false;
  ent.gliding = false;
  if (aimYaw !== null) {
    const now = Math.atan2(v.x, v.z);
    const diff = angleDiff(aimYaw, now);
    const yaw = now + Math.sign(diff) * Math.min(Math.abs(diff), ZIP_TURN);
    const hs = Math.hypot(v.x, v.z) * ZIP_TURN_COST;
    v.x = Math.sin(yaw) * hs;
    v.z = Math.cos(yaw) * hs;
  }
  zip.anchor.set(target.x, target.y, target.z);
  if (target.lamp) zip.normal.set(0, 0, 0);
  else zip.normal.set(target.nx, target.ny, target.nz);
  // A splat on a wall or roof (a street light just takes the strand round its head)
  if (ent.webs && !target.lamp) stickSplat(ent, zip.anchor, _seg.set(target.nx, target.ny, target.nz), false);
  zip.time = 0;
  // His hands take turns: a zip is never from the hand the zip before it was from, whichever button was tapped and
  // whatever webs were thrown in between (the pose is one-sided, and the same one twice running reads as a stutter).
  // The first is from the hand tapped, or the one whose turn it is
  zip.side = zip.last ? -zip.last : ent.nextSide;
  zip.last = zip.side;
  ent.nextSide = -zip.side;
  zip.cooldown = 0.28;
  zip.chain++;
  // The yank never changes his direction (not quite physics, but it keeps the flight readable): over the next
  // quarter second it builds his speed along the way he's already going and lifts against gravity (see the air
  // update), never cutting speed or stopping a fall dead
  const hs = Math.hypot(v.x, v.z);
  // (the push fades as he gets faster: from a standstill a few zips get him going, but real speed takes swings)
  const start = Math.max(hs, 6);
  zip.targetSpeed = Math.max(hs, Math.min(ZIP_MAX_SPEED, start + ZIP_PUSH * Math.max(0.15, 1 - start / ZIP_SOFT_CAP)));
  // ...and a web aimed up lifts him higher
  const up = (target.y - cy) / Math.max(1, Math.hypot(target.x - p.x, target.z - p.z));
  zip.rise = ZIP_RISE + ZIP_RISE_UP * Math.max(0, Math.min(1, up));
  zip.pull = ZIP_PULL_TIME;
  if (hs < 3) {
    // From a near standstill there's no line yet: start one along his facing
    v.x = dir.x * 3;
    v.z = dir.z * 3;
  }
  ent.state = 'air';
  // (how it looks: two poses and a tip of the whole figure, over the zip's own time. See HERO_MOVES.zip)
  zip.anim = 0;
  ent.flip = 1;
  if (typeof ent.onWebShot === 'function') ent.onWebShot(Math.hypot(target.x - p.x, target.z - p.z));
  return true;
}

// What a wall costs him. Hitting it, he keeps the speed he had along it, less what it rubs off: the harder he's
// thrown against it, the more (`hitLoss` of the speed he met it with, as friction takes a share of how hard two
// things are pressed together). So a glancing touch costs little and a hit at a slant a lot
function wallHitSpeed(along, into) {
  return Math.max(0, along - HERO_MOVES.wallRun.hitLoss * Math.max(0, into));
}
// Then, running on it: faster than he can run (`keep`), the wall drags the extra off him (`shed` of it a second); and
// below that, only the little a run loses anyway (`drag`: more, the stick let go of or pulled back). Up the wall
// gravity is against him and down it, with him. A run straight up it is left the speed it was thrown up there with:
// that's what carries him up a building, and gravity takes it soon enough
function wallRunSpeedAfter(speed, dy, drag, dt) {
  const W = HERO_MOVES.wallRun;
  const rub = W.shed * Math.max(0, speed - W.keep) * (1 - Math.max(0, dy));
  return Math.min(Math.max(speed, WALL_RUN_MAX), speed - (drag + rub + GRAVITY * 0.5 * dy) * dt);
}

// Starts running along (or up) a wall at `speed`, in direction (dx, dy, dz) within its plane
function startWallRun(ent, dx, dy, dz, speed) {
  const r = ent.wallRun;
  const len = Math.hypot(dx, dy, dz) || 1;
  r.dx = dx / len; r.dy = dy / len; r.dz = dz / len;
  r.speed = speed;
  ent.state = 'wallrun';
  ent.velocity.set(r.dx * speed, r.dy * speed, r.dz * speed);
}

// Clings to the wall, ready to crawl, head up (or `angle` round from up towards the figure's left). What speed he still
// has along it (`vs` towards his left, `vu` up) isn't gone at once: his hands and feet take it off him as he slides
function startCrawl(ent, angle = 0, vs = 0, vu = 0) {
  const w = ent.wall;
  ent.state = 'wall';
  w.angle = angle;
  w.dash = 0;
  w.used = false;
  w.perched = false;
  w.perchTurn = 0;
  w.round.on = false;
  w.lag = w.lagSpeed = w.cornering = 0;
  const pace = Math.hypot(vs, vu), keep = pace > CLING_SPEED ? CLING_SPEED / pace : 1;
  w.vs = vs * keep;
  w.vu = vu * keep;
  w.slide = 1;
  w.move = Math.hypot(w.vs, w.vu);
  ent.velocity.set(-w.nz * w.vs, w.vu, w.nx * w.vs);
}

// Which way he faces on the wall (a heading): into it, but for what he has yet to turn
function wallYaw(w) {
  return Math.atan2(-w.nx, -w.nz) + w.lag;
}

// How far off the wall he's crawling on ends, the way (tx, tz) he's crawling along it: Infinity if it doesn't within
// CORNER_SEE, or if the building doesn't carry on round the corner with room for him on its next face
function wallEdge(controllers, ent, tx, tz) {
  const p = ent.position, w = ent.wall, y = p.y + 0.5;
  const solid = (along, deep) => solidAt(controllers, p.x + tx * along - w.nx * deep, y, p.z + tz * along - w.nz * deep);
  if (y >= w.top || solid(CORNER_SEE, 0.8) || !solid(0, 0.8)) return Infinity;
  let near = 0, far = CORNER_SEE;
  for (let i = 0; i < 8; i++) {
    const middle = (near + far) / 2;
    if (solid(middle, 0.8)) near = middle; else far = middle;
  }
  const past = far + CORNER_GAP + 0.15;
  return solid(far - 0.3, CORNER_GAP + CORNER_ON + 0.5) && !solid(past, 0) && !solid(past, CORNER_GAP + CORNER_ON) ? far : Infinity;
}

// Crawling sideways (`way` 1 to his left), the camera follows him close along the wall: how much of the way back to where it
// goes is clear (1: all of it; less where another building juts out behind him)
function roomBehind(controllers, ent, way) {
  const p = ent.position, w = ent.wall, bx = w.nz * way, bz = -w.nx * way;
  for (let back = 2; back <= ROOM_BACK; back += 1.5) {
    if (solidAt(controllers, p.x + bx * back + w.nx * (0.4 + back * 0.22), p.y + 2, p.z + bz * back + w.nz * (0.4 + back * 0.22))) return Math.max(0, (back - 2) / ROOM_BACK);
  }
  return 1;
}

// Crawling round an outside corner of a building, at `speed` the way he set off round it: along the last of this face,
// round the edge at arm's length and on along the next, turning with it all the way, so that neither he nor the camera
// ever jumps. Crawling back the other way takes him back round it
function crawlRound(ent, speed, dt) {
  const w = ent.wall, R = w.round, p = ent.position;
  R.s += speed * dt;
  const back = R.s <= 0, over = R.s >= R.length;
  const s = R.s;
  // (along the old face, out from it and in behind it)
  const bend = Math.max(0, Math.min(Math.PI / 2, (s - R.edge) / R.gap));
  const along = Math.min(s, R.edge) + Math.sin(bend) * R.gap;
  const deep = (1 - Math.cos(bend)) * R.gap + Math.max(0, s - R.edge - R.gap * Math.PI / 2);
  p.x = R.x + R.tx * along - R.nx * deep;
  p.z = R.z + R.tz * along - R.nz * deep;
  const turned = smoothstep01(s / R.length) * Math.PI / 2, c = Math.cos(turned), sn = Math.sin(turned);
  w.nx = w.faceX = R.nx * c + R.tx * sn;
  w.nz = w.faceZ = R.nz * c + R.tz * sn;
  if (back || over) R.on = false;
  return turned;
}

// Kicks off the wall the way he was travelling along it (or straight out after a head-on hit), with `carry` m/s
// of momentum along the wall on top
function kickOffWall(ent, carry) {
  const w = ent.wall;
  const along = w.tx * -w.nz + w.tz * w.nx;
  const tx = Math.abs(along) > 0.25 ? -w.nz * Math.sign(along) : 0;
  const tz = Math.abs(along) > 0.25 ? w.nx * Math.sign(along) : 0;
  const v = ent.velocity;
  v.set(w.nx * 7 + tx * Math.max(14, carry), 9, w.nz * 7 + tz * Math.max(14, carry));
  ent.heading = Math.atan2(v.x, v.z);
  ent.state = 'air';
  ent.webCooldown = 0.12;
}

// Crawling, a web shot along the wall the way he's crawling (`s` towards the figure's left, `u` up, a unit
// direction in the wall's plane): it sticks a little way ahead and pulls him along it, faster than he can crawl
function wallZip(ent, s, u, ground) {
  const w = ent.wall;
  const p = ent.position;
  const zip = ent.zip;
  const lx = -w.nz, lz = w.nx;
  w.dash = HERO_MOVES.wallZip.speed;
  w.perched = false;
  w.dashS = s;
  w.dashV = u;
  w.used = true;
  const reach = 9;
  zip.anchor.set(p.x + lx * s * reach - w.nx * 0.4, Math.max(ground + 0.3, Math.min(w.top, p.y + 1.2 + u * reach)), p.z + lz * s * reach - w.nz * 0.4);
  zip.normal.set(w.nx, 0, w.nz);
  if (ent.webs) stickSplat(ent, zip.anchor, _seg.set(w.nx, 0, w.nz), false);
  zip.time = 0;
  zip.side = s > 0.3 ? 1 : s < -0.3 ? -1 : ent.nextSide;
  ent.nextSide = -zip.side;
  zip.cooldown = 0.25;
  if (typeof ent.onWebShot === 'function') ent.onWebShot(reach);
}

// Pushes off the wall and out into the street, away from the building (the stick's sideways part carries over)
function jumpOffWall(ent, s) {
  const w = ent.wall;
  const lx = -w.nz, lz = w.nx;
  ent.velocity.set(w.nx * WALL_JUMP_OUT + lx * s * 5, WALL_JUMP_UP, w.nz * WALL_JUMP_OUT + lz * s * 5);
  ent.heading = Math.atan2(ent.velocity.x, ent.velocity.z);
  ent.state = 'air';
  pushOff(ent, 0);
  if (feelsShowy(ent)) startTrick(ent);
  ent.webCooldown = 0.12;
}

// (how it looks: see pushing)
function pushOff(ent, dip) {
  ent.pushed = 0;
  ent.pushFrom = ent.position.y;
  ent.pushDip = dip;
  ent.pushLag = 0;
}

// A press from the ground: jump (fast enough to run on), and the held button fires a web on the way up
function groundJump(ent) {
  const v = ent.velocity;
  v.y = GROUND_JUMP;
  const dir = { x: Math.sin(ent.heading), z: Math.cos(ent.heading) };
  const hs = Math.hypot(v.x, v.z);
  v.x = dir.x * Math.max(hs, 6);
  v.z = dir.z * Math.max(hs, 6);
  ent.state = 'air';
  ent.webCooldown = 0.12;
  ent.sling.wait = 0;
  ent.tookOff = true;
  // (running, he goes up off the foot that's down, the other knee driven up ahead of him; standing, off both)
  const H = ent.hop;
  H.on = true; H.ran = hs > WALK_SPEED;
  H.lead = H.ran ? (strideAt(ent.runPhase, 0) < 0.5 ? -1 : 1) : -H.lead;
  pushOff(ent, H.ran ? 0.6 : 1);
}

// The slingshot's web from one hand (s: 1 his left, -1 his right): a fan of rays ahead and out to that side, aimed
// well up, for a point high on a building within reach (about SLING_RISE above him wins, so the launch carries him up
// among the buildings; a lower wall will do). With nothing standing up ahead (on a flat roof, in a park) it sticks to
// the floor a few metres ahead on that side instead
function findSlingAnchor(controllers, x, feet, z, fx, fz, s, anchor, normal) {
  const lx = fz, lz = -fx;
  const cy = feet + 1.1;
  const candidates = controllers.nearColliders(x + fx * 20, z + fz * 20, SLING_REACH).filter((c) => c.maxY > feet + 1.5);
  let bestScore = -Infinity;
  for (const lat of [0.25, 0.5, 0.8, 1.2]) {
    for (const elev of [0.15, 0.35, 0.6, 0.9, 1.3, 1.8]) {
      _dir.set(fx + lx * lat * s, elev, fz + lz * lat * s).normalize();
      let t = SLING_REACH, found = false, nx = 0, ny = 0, nz = 0;
      for (const c of candidates) {
        if (rayBox(c, x, cy, z, _dir.x, _dir.y, _dir.z, t, _hit)) {
          t = _hit.t; nx = _hit.nx; ny = _hit.ny; nz = _hit.nz; found = true;
        }
      }
      if (!found || t < 3) continue;
      const rise = _dir.y * t;
      const score = -Math.abs(rise - SLING_RISE) * 0.25 - t * 0.05 - Math.abs(lat - 0.5) * 3 - (ny > 0.5 ? 2 : 0);
      if (score > bestScore) {
        bestScore = score;
        anchor.set(x + _dir.x * t, cy + _dir.y * t, z + _dir.z * t);
        normal.set(nx, ny, nz);
      }
    }
  }
  if (bestScore > -Infinity) return;
  // (on the floor: as far ahead as it stays level with his feet, so it never ends up over a roof's edge)
  for (const d of [6, 4, 2.5]) {
    const ax = x + (fx + lx * s * 0.45) * d, az = z + (fz + lz * s * 0.45) * d;
    const g = groundAt(controllers, ax, az, feet);
    if (Math.abs(g - feet) < 1 || d === 2.5) {
      anchor.set(ax, Math.abs(g - feet) < 1 ? g : feet, az);
      normal.set(0, 1, 0);
      return;
    }
  }
}

// Which way a slingshot points (a heading): where the camera looks, with the turn he's still to give it (cameraTurn).
// In a view that isn't turned round him by itself (controllers.aimYaw null: the low one, the scenic ones) only that turn
function slingAim(controllers, ent) {
  if (Number.isFinite(controllers.aimYaw)) return controllers.aimYaw + ent.cameraTurn;
  const yaw = ent.sling.yaw + ent.cameraTurn;
  ent.cameraTurn = 0;
  return yaw;
}

// Throws one hand's web (0 his left, 1 his right) at something ahead on that side, letting go of the one it had
function throwSlingWeb(controllers, ent, i) {
  const sling = ent.sling, p = ent.position;
  if (sling.splats[i]) sling.splats[i].held = false;
  sling.splats[i] = null;
  findSlingAnchor(controllers, p.x, p.y, p.z, Math.sin(sling.yaw), Math.cos(sling.yaw), i === 0 ? 1 : -1, sling.anchors[i], sling.normals[i]);
  sling.distance[i] = sling.anchors[i].distanceTo(_center.set(p.x, p.y + 1.1, p.z));
  sling.travelled[i] = -SLING_POINT * WEB.speed;
  sling.flying[i] = true;
  sling.thrown[i] = sling.yaw;
}

// Both web buttons from the ground: a web from each hand to something ahead, one either side, to pull back on
function startSling(controllers, ent) {
  const p = ent.position;
  const sling = ent.sling;
  sling.yaw = ent.heading;
  ent.cameraTurn = 0;
  sling.yaw = slingAim(controllers, ent);
  for (let i = 0; i < 2; i++) throwSlingWeb(controllers, ent, i);
  sling.phase = 'shooting';
  sling.draw = 0;
  sling.backSpeed = sling.sideSpeed = 0;
  sling.wait = 0;
  sling.again = sling.turnRate = 0;
  sling.x = p.x; sling.z = p.z;
  ent.feet.stepping = true;
  ent.state = 'sling';
  ent.velocity.set(0, 0, 0);
  ent.webSpent = true; // (the press's web: no swing web from it after the launch)
  if (typeof ent.onWebShot === 'function') ent.onWebShot(Math.max(sling.distance[0], sling.distance[1]));
}

// Letting go of a drawn slingshot: the stretched webs fling him along his aim, harder the further he pulled them
// back, and up most of the way to the angle of the webs (a skim off a low anchor, up among the buildings towards
// high ones)
function launchSling(controllers, ent) {
  const sling = ent.sling;
  const p = ent.position;
  const [a, b] = sling.anchors;
  const pull = Math.min(1, sling.draw / SLING_DRAW);
  const speed = SLING_LAUNCH_MIN + (SLING_LAUNCH_MAX - SLING_LAUNCH_MIN) * pull;
  const fx = Math.sin(sling.yaw), fz = Math.cos(sling.yaw);
  const ahead = Math.max(1, ((a.x + b.x) * 0.5 - p.x) * fx + ((a.z + b.z) * 0.5 - p.z) * fz);
  const pitch = Math.max(0.3, Math.min(0.95, Math.atan2((a.y + b.y) * 0.5 - p.y - 1.1, ahead) * 0.8 + 0.15));
  ent.velocity.set(fx * Math.cos(pitch) * speed, Math.sin(pitch) * speed, fz * Math.cos(pitch) * speed);
  ent.state = 'air';
  pushOff(ent, 0);
  if (pull <= 0.5 || !feelsShowy(ent)) ent.flip = 1;
  else if (!startTwist(controllers, ent)) startTrick(ent);
  ent.webCooldown = 0.25;
  dropSling(ent);
}

// How far he went (`went`) beyond anywhere his speed `v` could have had him by now
const JOLT = 0.12;               // m: less than this in a frame doesn't show
function joltFrom(out, went, v, dt) {
  const reach = v.lengthSq() * dt * dt;
  const along = reach > 1e-9 ? Math.max(0, Math.min(1, went.dot(v) * dt / reach)) : 0;
  return out.copy(went).addScaledVector(v, -along * dt);
}

// The follow camera's framing on a wall, sprung rather than eased: it gathers way and settles, instead of setting off at its
// fastest whenever he changes direction
function easeView(ent, key, want, dt, rate = VIEW_EASE) {
  const V = ent.viewSpeed;
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    V[key] = (V[key] + (want - ent[key]) * rate * rate * h) / (1 + 2 * rate * h);
    ent[key] += V[key] * h;
  }
}

// Falling free, how long he has till he comes down, and till he meets a wall: he gets ready for either (see meetWhatsComing)
const LOOK_AHEAD = 0.5;          // s
function lookAhead(controllers, ent) {
  ent.landIn = ent.wallIn = Infinity;
  if (ent.state !== 'air' || ent.gliding) return;
  const p = ent.position, v = ent.velocity, t = LOOK_AHEAD * 0.5;
  // (the floor about where he'll be, not just where he is: coming in over the edge of a roof)
  if (v.y < GRAVITY * LOOK_AHEAD) {
    const ground = Math.max(groundAt(controllers, p.x, p.z, p.y), groundAt(controllers, p.x + v.x * t, p.z + v.z * t, p.y));
    const drop = Math.max(0, p.y - ground), time = (v.y + Math.sqrt(v.y * v.y + 2 * GRAVITY * drop)) / GRAVITY;
    if (time < LOOK_AHEAD) ent.landIn = time;
  }
  const pace = Math.hypot(v.x, v.z);
  if (pace < 5) return;
  const dx = v.x / pace, dz = v.z / pace;
  let reach = pace * LOOK_AHEAD;
  for (const c of controllers.nearColliders(p.x + dx * reach * 0.5, p.z + dz * reach * 0.5, reach * 0.5 + 1)) {
    if (c.maxY < p.y + 1.5 || !rayBox(c, p.x, p.y + 1, p.z, dx, 0, dz, reach, _hit) || _hit.t >= reach) continue;
    reach = _hit.t;
    ent.wallOn = Math.max(0, -(dx * _hit.nx + dz * _hit.nz));
    ent.wallIn = Math.max(0, reach - WALL_GAP) / pace;
  }
}

// The stick on foot, against a camera that comes round behind him as he turns. Held still it's read against the camera as it was
// when it was pushed (`stickRef`), or he'd run in circles. But he can't go by that for good: once the camera's round, straight up
// has to mean straight on again. Taking the camera's new direction all at once, at some point in the thumb's travel, throws him round
// by all it has turned meanwhile. So it's handed over bit by bit, with the thumb's own moves, never on its own:
// - leaning it further over turns him by just that much more;
// - easing it back up hands him over to the camera as it comes, so he straightens up and runs on the way he's going;
// - a flick to somewhere else means that way on the screen, now
function steerOnFoot(controllers, ent, angle, mag, dt) {
  const camera = Number.isFinite(controllers.cameraYaw) ? controllers.cameraYaw : ent.heading;
  if (ent.stickRef === null) { ent.stickRef = camera; ent.stickAngle = angle; ent.stickSpeed = 0; return; }
  const still = STICK_STILL[0] + STICK_STILL[1] * (1 - mag) * (1 - mag), off = angleDiff(angle, ent.stickAngle);
  const move = Math.sign(off) * Math.max(0, Math.abs(off) - still), by = Math.abs(move);
  // (a key, or a stick let snap over, does it all in one frame)
  ent.stickSpeed = by > 0.5 ? STICK_FLICK[1] : ent.stickSpeed + (by / dt - ent.stickSpeed) * (1 - Math.exp(-dt / 0.05));
  if (!by) return;
  const flick = smoothstep01((ent.stickSpeed - STICK_FLICK[0]) / (STICK_FLICK[1] - STICK_FLICK[0]));
  const was = angleDiff(ent.stickAngle, 0);
  ent.stickAngle = by > 0.5 ? angle : was + move;
  const back = Math.abs(angleDiff(ent.stickAngle, 0)) < Math.abs(was);
  const over = back || flick > 0 ? 1 - Math.exp(-by / mix(STICK_BACK, 0.1, flick)) : 0;
  ent.stickRef += angleDiff(camera, ent.stickRef) * over * (back ? 1 : flick);
}

function updateSpiderMan(controllers, ent, dt) {
  if (dt <= 0) return;
  const keys = controllers.keys;
  const p = ent.position;
  const v = ent.velocity;
  const web = ent.web;
  const zip = ent.zip;
  const fwdIn = +keys.forward || 0;
  const backIn = +keys.backward || 0;
  const turn = (+keys.left || 0) - (+keys.right || 0);
  // The stick, relative to the camera (on the ground and in the air): up moves him away from the camera, whichever
  // way he faces. wantYaw is the heading it asks for (null with the stick centred). Walls use the stick as it is.
  // It's read against the camera as it was when the stick was pushed that way, not as it is now: the camera follows
  // him round as he turns (closely, on foot), and against the camera's latest direction a stick held to the side
  // would ask for ever more turn, running him round in circles. Moving the stick on (or letting go) reads it afresh
  const stickMag = Math.min(1, Math.hypot(turn, fwdIn - backIn));
  let wantYaw = null;
  if (stickMag > 0.12) {
    let stickAngle = Math.atan2(-turn, fwdIn - backIn);
    if (ent.state === 'ground') { steerOnFoot(controllers, ent, stickAngle, stickMag, dt); stickAngle = ent.stickAngle; }
    else if (ent.stickRef === null || Math.abs(angleDiff(stickAngle, ent.stickAngle)) > 0.35) {
      ent.stickRef = Number.isFinite(controllers.cameraYaw) ? controllers.cameraYaw : ent.heading;
      ent.stickAngle = stickAngle;
    }
    const camYaw = ent.stickRef;
    const c = Math.cos(camYaw), sn = Math.sin(camYaw);
    const onFoot = ent.state === 'ground';
    const sx = onFoot ? Math.sin(stickAngle) : -turn, sy = onFoot ? Math.cos(stickAngle) : fwdIn - backIn; // stick right, stick up
    wantYaw = Math.atan2(sn * sy - c * sx, c * sy + sn * sx);
  } else {
    ent.stickRef = null;
  }
  ent.stickYaw = stickMag > 0.3 ? wantYaw : null;
  {
    const hs = Math.hypot(v.x, v.z);
    if (hs > 3) {
      const k = 1 - Math.exp(-dt * COURSE_RATE);
      ent.courseX += (v.x / hs - ent.courseX) * k;
      ent.courseZ += (v.z / hs - ent.courseZ) * k;
      const n = Math.hypot(ent.courseX, ent.courseZ) || 1;
      ent.courseX /= n;
      ent.courseZ /= n;
    }
  }
  // The web buttons: L and R (that hand), both (a double web), or the automatic one (keyboard and gamepad)
  const btnL = Boolean(keys.webLeft), btnR = Boolean(keys.webRight);
  const held = btnL || btnR || Boolean(keys.up);
  const pressed = held && !ent.webHeld;
  const released = !held && ent.webHeld;
  const tap = released && ent.pressTime < TAP_TIME;
  if (pressed) {
    ent.pressTime = 0; ent.webSpent = false; ent.wantL = ent.wantR = false;
    // (from the ground a press always jumps first: a tap there is just a jump, and only a tap begun in the air zips)
    ent.pressAir = ent.state === 'air' || ent.state === 'swing' || ent.state === 'whip';
  }
  else if (held) ent.pressTime += dt;
  // (the hands pressed in the moment before the web flies count: the second of a double needn't be exact)
  if (held && !ent.webSpent) { ent.wantL ||= btnL; ent.wantR ||= btnR; }
  // A turn into the next street: he keeps to the one he's on until it comes, whatever the stick is doing to ask for it
  {
    const T = ent.turn, now = (btnL ? 1 : 0) | (btnR ? 2 : 0) | (keys.up ? 4 : 0);
    T.since = now & ~T.had ? 0 : T.since + dt;
    tapSecond(controllers, ent, now, T.had, held, ent.stickYaw, dt);
    T.had = now;
    const on = planTurn(controllers, ent, wantYaw, stickMag, held, btnL && btnR && ent.state === 'air', dt);
    if (on !== null) wantYaw = ent.stickYaw = on;
  }
  const request = ent.wantL && ent.wantR ? 2 : ent.wantL ? 1 : ent.wantR ? -1 : 0;
  ent.webHeld = held;
  ent.webCooldown = Math.max(0, ent.webCooldown - dt);
  ent.webRetry = Math.max(0, ent.webRetry - dt);
  zip.cooldown = Math.max(0, zip.cooldown - dt);
  if (zip.time >= 0) zip.time = zip.time + dt > 0.35 ? -1 : zip.time + dt;
  // (the zip as he's seen doing it goes on for as long as the moves give it, unless he lands, sticks to a wall or
  // throws a web first)
  if (zip.anim >= 0) zip.anim = ent.state !== 'air' || (zip.time < 0 && web.phase !== 'none') || zip.anim + dt > HERO_MOVES.zip.time ? -1 : zip.anim + dt;
  ent.crouch = Math.max(0, ent.crouch - dt * 3);
  airTricks(controllers, ent, held, dt);

  // --- Web lifecycle -----------------------------------------------------------------------------------------
  if (web.phase !== 'none') {
    // (how long since he fired, for the look of it: he's seen to point first, and the strand to leave his wrist a
    // beat later, see webShown; the swing itself keeps its own timing. The sound goes with the strand)
    const aim = web.aimTime;
    const before = web.shotTime;
    web.shotTime += dt;
    if (before <= aim && web.shotTime > aim && typeof ent.onWebShot === 'function') ent.onWebShot(web.distance);
  }
  if (web.phase === 'shooting') {
    // (how long he was left between webs, for airTricks)
    if (ent.flown >= 0) { ent.coast += (Math.min(ent.flown, 1.6) - ent.coast) * 0.6; ent.flown = -1; }
    // (it holds nobody before it's thrown: in the move off a roof that's a good while after the press)
    if (!dashing(ent) || web.shotTime > web.aimTime) web.travelled += WEB.speed * dt;
    if (!held) web.phase = 'none';
    else if (web.travelled >= (web.double ? Math.max(web.distance, web.distance2) : web.distance)) {
      if (web.whip) attachWhip(ent);
      else { const foot = edging(ent); attachWeb(controllers, ent); if (foot) ent.state = 'ground'; } // (on his feet yet, at a roof's edge)
    }
  }
  // (let go of part way round on a second web, he still sees the turn out before he goes)
  if (web.phase === 'attached' && !held && edging(ent)) { web.phase = 'none'; releaseSplat(ent); }
  if (web.phase === 'attached' && !held && !ent.second.turning) {
    releaseWeb(controllers, ent, (web.whip || (v.y > -2 && v.x * web.dirX + v.z * web.dirZ > 0)) && !tap);
  }

  // Clicking the stick (L3, a tap on the touch stick, X) starts or ends a dive in the air
  const diveClicks = controllers.diveRequests || 0;
  const perch = ent.perch;
  perch.click = Math.max(0, perch.click - dt);
  if (diveClicks !== ent.diveClicks) {
    const clicks = diveClicks - ent.diveClicks;
    ent.diveClicks = diveClicks;
    // (not on the wings: a tap on the stick to steer the glide shouldn't fold them into a dive)
    if (ent.state === 'air' && zip.pull <= 0 && !ent.gliding) ent.diving = !ent.diving;
    // (a dive folds the wings)
    if (ent.diving) ent.gliding = false;
    // On a wall, a double click turns him round to perch on it, his back to it, looking out over the street (and
    // another turns him back to it)
    if (ent.state === 'wall') {
      if (perch.click > 0 || clicks > 1) {
        perch.click = 0;
        const w = ent.wall;
        w.perched = !w.perched;
        // (the hand that stays on the wall: the one he was crawling towards, sideways; or his left)
        if (w.perched && w.perchTurn <= 0) w.perchSide = Math.sin(w.angle) < -0.3 ? -1 : 1;
      } else {
        perch.click = PERCH_DOUBLE;
      }
    }
    // On his feet, a double click near a roof's edge perches him on it (and another stands him up again)
    if (ent.state === 'ground' && ent.brake.time < 0) {
      if (perch.click > 0 || clicks > 1) {
        perch.click = 0;
        if (perch.on || perch.going) perch.on = perch.going = false;
        else startPerch(controllers, ent);
      } else {
        perch.click = PERCH_DOUBLE;
      }
    }
  }
  // A web (or a zip) ends a dive
  if (held || tap) ent.diving = false;
  // The glide button spreads the web wings under his arms (in the air; on a web he lets go first, flung on as usual)
  // and folds them again. A web or a zip that flies also folds them (see shootWeb and webZip): pressing one over
  // open ground, with nothing to stick to, keeps him gliding
  const glideBtn = Boolean(keys.glide);
  // (counted too: a quick tap can be over between one frame and the next)
  const presses = controllers.glidePresses || 0, tapped = presses !== ent.glidePresses && !glideBtn;
  ent.glidePresses = presses;
  if ((glideBtn && !ent.glideHeld) || tapped) {
    if (ent.gliding) {
      ent.gliding = false;
    } else if (ent.state === 'air' || ent.state === 'swing' || ent.state === 'whip') {
      if (ent.state !== 'air') releaseWeb(controllers, ent, web.whip || (v.y > -2 && v.x * web.dirX + v.z * web.dirZ > 0));
      web.phase = 'none';
      ent.gliding = true;
      ent.glidePath = null;
      ent.diving = false;
    } else if (ent.state === 'ground') {
      // On his feet it's the run button: one press and he runs until he stops, or it's pressed again
      ent.running = !ent.running;
      ent.ranIn = false;
      ent.runFor = RUN_READY;
    }
  }
  ent.glideHeld = glideBtn;
  if (stickMag > (ent.ranIn ? RUN_ON[1] : 0.12)) ent.runFor = RUN_KEEP;
  else if ((ent.runFor -= dt) <= 0) ent.running = ent.ranIn = false;

  // A tap in the air zips forward instead (up to three in a row before landing, swinging or touching a wall)
  // (with the stick pushed well off his line of travel, the zip goes that way and turns him; with nothing that way
  // to stick to, it goes straight on as usual)
  if (tap && ent.pressAir && (ent.state === 'air' || ent.state === 'swing') && zip.cooldown <= 0 && zip.chain < ZIP_CHAIN) {
    web.phase = 'none';
    if (request === 1 || request === -1) ent.nextSide = request; // from the hand tapped
    const travel = travelDirection(ent);
    const turnTo = wantYaw !== null && stickMag > 0.5
      && Math.abs(angleDiff(wantYaw, Math.atan2(travel.x, travel.z))) > ZIP_TURN_MIN ? wantYaw : null;
    if (!webZip(controllers, ent, turnTo) && turnTo !== null) webZip(controllers, ent);
  }

  if (edging(ent)) {
    ent.groundTime += dt;
  } else if (ent.state === 'ground') {
    ent.groundTime += dt;
    // A press jumps (and, held, fires a web on the way up). Both web buttons together set up a slingshot instead, so
    // a press of just one waits a moment for the other (the second of a pair is never pressed in quite the same
    // frame); the automatic web (Space, A) jumps at once
    const sling = ent.sling;
    if (pressed && btnL && btnR) startSling(controllers, ent);
    else if (pressed && (btnL || btnR)) sling.wait = SLING_PAIR;
    else if (pressed) groundJump(ent);
    else if (sling.wait > 0) {
      if (btnL && btnR) startSling(controllers, ent);
      else if (!held || (sling.wait -= dt) <= 0) { if (!held || !startEdge(controllers, ent, request)) groundJump(ent); }
    }
  } else {
    ent.groundTime = 0;
    ent.sling.wait = 0;
  }
  // (asked for a turn, the web for it, once the street is near enough: straight off the one he's swinging on)
  const turning = ent.turn, turnIn = turning.on ? turning.ahead / Math.max(8, Math.hypot(v.x, v.z)) : Infinity;
  // (from far enough off: with a second web, while the one he's on still holds him)
  const tapping = ent.second.pressed > 0;
  if (turning.on && turning.far && !web.whip) {
    const room = redirectRoom(ent), pace = Math.hypot(v.x, v.z);
    if (tapping && turning.line > room - 0.06 * pace) turning.far = true; // (he sees whether it's only a tap)
    else if (ent.state !== 'swing') turning.far = turning.line > room + (web.phase === 'shooting' ? 0 : 0.3 * pace);
    else if (web.double || pace < REDIRECT_SPEED || turning.line < room - 0.12 * pace) turning.far = false;
    else if (turning.line <= room || (web.arc > 0.3 && v.y > 0 && turning.line < room + REDIRECT_EARLY * pace)) turning.far = !shootSecond(controllers, ent) && turning.line > room - 0.08 * pace;
  }
  stepSecond(controllers, ent, dt);
  if (turning.on && !turning.far && !web.whip && (web.phase !== 'shooting') && turnIn < TURN_AHEAD && !(tapping && ent.second.pressTime < TUG_TAP) && ent.pressTime >= 0.08) {
    if (!shootTurn(controllers, ent)) turning.on = false;
  } else if (turning.on && ent.state === 'swing' && web.arc > 0.6 && v.y > 0 && !ent.second.live && !tapping) {
    // (or, swung as far as this web takes him and not there yet, on to another)
    releaseWeb(controllers, ent, true);
    ent.webSpent = false;
    ent.flip = 1;
  }
  // In the air a held button fires the swing web (after a moment, so that a tap stays a zip): one per press
  if (ent.state === 'air' && held && !ent.webSpent && ent.pressTime >= 0.08 && web.phase === 'none' && (!turning.on || turnIn > TURN_SWING)
    && ent.webCooldown <= 0 && ent.webRetry <= 0) {
    // The stick pulled right back: a web to the corner of the block, to whip round it and go back the way he came
    // (into a side street: see planTurn). With no corner in reach, an ordinary swing web
    const travel = travelDirection(ent);
    const off = wantYaw === null ? 0 : angleDiff(wantYaw, Math.atan2(travel.x, travel.z));
    const whip = !turning.on && stickMag > 0.5 && Math.abs(off) > WHIP_ANGLE && Math.hypot(v.x, v.z) > 8;
    // (the stick pulled right back, for a U-turn: round a corner on either side)
    if (!whip || !(shootWhip(controllers, ent, Math.sign(off), wantYaw)
      || (Math.abs(off) > 2.6 && shootWhip(controllers, ent, -Math.sign(off), wantYaw)))) shootWeb(controllers, ent, turning.on || turning.after > 0 ? 0 : request, turning.on && turning.far ? -turning.side : 0);
  }

  // --- Movement per state ------------------------------------------------------------------------------------
  _before.copy(p);
  _paceBefore.copy(v);
  const feltX = v.x, feltY = v.y, feltZ = v.z;
  const headedBefore = ent.heading;
  const swungBefore = ent.state === 'swing' || ent.state === 'whip';
  if (ent.state !== 'ground' || ent.brake.time >= 0 || perch.going || perch.on) ent.push = 0;
  stepEdge(controllers, ent, held, dt);
  if (edging(ent)) {
    // (he moves only as the move has him)
  } else if (ent.state === 'ground') {
    // Turn to face where the stick points (a full about-face takes about half a second), easing off the pace while turning round
    const brake = ent.brake;
    const braking = brake.time >= 0;
    let target = 0, turned = false, away = 0; // (away: how much he has to turn round first)
    if (perch.going) {
      // Over to the roof's edge he's about to perch on (the stick waits), then round to face out from it
      const tx = perch.x - p.x, tz = perch.z - p.z;
      const left = Math.hypot(tx, tz);
      if (left > 0.05) ent.heading = Math.atan2(tx, tz);
      const pace = Math.min(PERCH_SPEED, left / dt);
      v.set(Math.sin(ent.heading) * pace, 0, Math.cos(ent.heading) * pace);
      if (left <= PERCH_SPEED * dt) { perch.going = false; perch.on = true; }
      // (something in the way: he gives up on it)
      else if ((perch.time += dt) > 1.5) perch.going = false;
    } else if (perch.on) {
      // Crouched on the edge, until the stick is pushed (or he jumps, or throws his webs)
      v.set(0, 0, 0);
      const diff = angleDiff(perch.heading, ent.heading);
      ent.heading += Math.sign(diff) * Math.min(Math.abs(diff), GROUND_TURN_RATE * dt);
      if (stickMag > 0.5) perch.on = false;
    }
    if (perch.going || perch.on) {
      // (he moves only as set above)
    } else if (wantYaw !== null) {
      const diff = angleDiff(wantYaw, ent.heading);
      // (held by his webs he slides on the way he landed; running on out of a skid he already turns to where he's going)
      if (!braking) {
        // (into the turn and out of it smoothly: a small change of course is a small push, not a snap)
        const most = mix(GROUND_TURN_RATE, RUN_TURN_RATE, Math.min(1, Math.hypot(v.x, v.z) / RUN_SPEED));
        const ask = Math.max(-most, Math.min(most, diff * mix(GROUND_TURN_EASE[0], GROUND_TURN_EASE[1], stickMag)));
        ent.turnRate += (ask - ent.turnRate) * (1 - Math.exp(-dt * GROUND_TURN_START));
        ent.heading += ent.turnRate * dt;
        turned = true;
      } else if (brake.hand) ent.heading += Math.sign(diff) * Math.min(Math.abs(diff), GROUND_TURN_RATE * 0.3 * dt);
      // (easing off the pace while he's turned well away from it; standing, he turns on the spot first)
      const slowest = 0.3 * Math.min(1, Math.hypot(v.x, v.z) / JOG_SPEED);
      away = smoothstep01((Math.abs(diff) - 1.2) / 0.9);
      target = paceOf(stickMag, Math.hypot(v.x, v.z) > WALK_SPEED, ent.running) * mix(1, slowest, away);
    }
    if (!turned) ent.turnRate = 0;
    const fx = Math.sin(ent.heading), fz = Math.cos(ent.heading);
    let along = brake.hand && braking ? Math.hypot(v.x, v.z) : v.x * fx + v.z * fz;
    if (perch.going || perch.on) {
      // (as set above)
    } else if (braking && brake.hand) {
      // Skidding: he loses only what he has over a run, most of it at first, and never drops below one. Then the web
      // goes, and the leg that trailed swings through into his first stride. (Let go of the stick, he stops after all)
      brake.time += dt;
      if (runsOn(wantYaw, stickMag, v)) {
        along = Math.max(Math.min(along, RUN_SPEED), RUN_SPEED + (along - RUN_SPEED) * Math.exp(-SKID_RATE * dt));
        ent.runPhase = -brake.hand * Math.PI / 2;
        if (brake.time >= SKID_TIME) dropBrake(ent);
      } else {
        dropBrake(ent);
        if (along > WALK_SPEED) startBrake(ent, along);
      }
    } else if (braking) {
      // The webs to the floor behind him take his speed off in a fraction of a second, to a standstill; he holds them a
      // moment and lets go. (Pushing the stick on before then, he lets go at once and runs)
      brake.time += dt;
      along = Math.max(0, along - (BRAKE_RATE * along + BRAKE_DECEL) * dt);
      if ((along <= 0.01 && brake.time >= BRAKE_HOLD) || (brake.time > 0.15 && runsOn(wantYaw, stickMag, v))) dropBrake(ent);
    } else {
      // He pushes off, and picks up pace as he gets into his run; and a run's slowed to a walk as gently, but let go of the
      // stick and he stops. A landing that needs no webs keeps its momentum for a moment, then settles into a run
      const slow = target > along ? mix(SET_OFF, PICK_UP, smoothstep01((along - 3) / 4)) : target > 0.1 ? mix(EASE_DOWN, PULL_UP, away) : PULL_UP;
      if (ent.settle.time >= 0 && target < along) {
        along = Math.max(target, along - ent.settle.brake * dt);
        ent.push = along > target ? -ent.settle.brake : 0;
      } else {
        // (every push builds up and eases off again: he's a weight to get going and to stop, not a switch)
        const rate = Math.abs(along) > RUN_SPEED ? 16 : slow, ease = PACE_EASE[target > 0.1 ? 0 : 1];
        const ask = Math.max(-rate, Math.min(rate, (target - along) * ease));
        ent.push += (ask - ent.push) * (1 - Math.exp(-dt * ease * 4));
        along += ent.push * dt;
        if (Math.abs(target - along) < 0.02 && Math.abs(ent.push) < 0.3) { along = target; ent.push = 0; }
      }
    }
    v.set(fx * along, 0, fz * along);
    ent.stride.asked = target;
    // (setting off, he stands on one leg, and the other, the one that's further back, is already on its way)
    if (target > 0.1 && Math.hypot(_paceBefore.x, _paceBefore.z) < 0.2) {
      const back = (f) => (f.at.x - p.x) * fx + (f.at.z - p.z) * fz, [l, r] = ent.stride.feet;
      ent.stride.foot = l.set && r.set && Math.abs(back(l) - back(r)) > 0.03 ? (back(l) > back(r) ? 0 : 1) : 1 - ent.stride.foot;
      // (and one well out ahead of him has more of its step to go)
      const f = ent.stride.feet[ent.stride.foot];
      ent.runPhase = phaseAt(f.set ? mix(0.25, 0.04, smoothstep01((back(f) - 0.08) / 0.16)) : 0.25, ent.stride.foot);
    }
    if (target > 0.1 || Math.abs(along) > 0.5) ent.runPhase += dt * cadence(Math.abs(along)) * ent.stride.quick;
    p.x += v.x * dt;
    p.z += v.z * dt;
    const ground = groundAt(controllers, p.x, p.z, p.y);
    if (ground < p.y - 0.4 && braking && !brake.hand) {
      // (the webs hold him at the edge of a roof, rather than letting him slide off it)
      p.x -= v.x * dt;
      p.z -= v.z * dt;
      v.set(0, 0, 0);
    } else if (ground < p.y - 0.4) {
      ent.state = 'air'; // ran off a roof or a ledge
      ent.tookOff = true;
    } else {
      p.y = ground;
    }
  } else if (ent.state === 'air' || ent.state === 'swing') {
    const fallBefore = v.y;
    v.y -= GRAVITY * dt;

    // Steer the momentum towards where the stick points; ahead it pumps, against it brakes
    let pump = 0, brake = 0;
    // Diving (clicked on with the stick): head first, falling fast, still steering a little with the sides. A web
    // fired out of a dive turns all that speed into a huge swing
    if (ent.state !== 'air') ent.diving = ent.gliding = false;
    let steer = 0;
    if (ent.diving) {
      v.y -= GRAVITY * (DIVE_GRAVITY - 1) * dt;
      steerVelocity(ent, turn * 0.6, dt);
    } else if (ent.gliding && stickMag > 0.12) {
      // On the wings the stick flies him like a plane, not towards a point: sideways banks him round, pushed on
      // dips the nose (a dive) and pulled back raises it (a climb). (Camera-relative, pulled back would mean
      // turn round)
      const vert = fwdIn - backIn;
      steer = Math.max(-1, Math.min(1, turn));
      steerVelocity(ent, steer * GLIDE_TURN / AIR_TURN_RATE, dt);
      pump = Math.max(0, vert);
      brake = Math.max(0, -vert) * 0.5;
    } else if (wantYaw !== null) {
      const travel = travelDirection(ent);
      const diff = angleDiff(wantYaw, Math.atan2(travel.x, travel.z));
      steer = Math.max(-1, Math.min(1, diff * 1.5)) * stickMag;
      if (ent.state === 'swing' && web.phase === 'attached') {
        // On the web, steering swings him round along the arc without losing any speed: turned as in the air, the
        // velocity swung out off the arc and the web took that part away
        const speed = v.length();
        steerVelocity(ent, steer, dt);
        _offset.set(p.x - web.pivot.x, p.y + 1.0 - web.pivot.y, p.z - web.pivot.z);
        const l = _offset.length();
        if (l > 1e-4) {
          _offset.multiplyScalar(1 / l);
          const radial = v.dot(_offset);
          if (radial > 0) v.addScaledVector(_offset, -radial);
          const now = v.length();
          if (now > 1e-4) v.multiplyScalar(speed / now);
        }
        // (and any stick roughly ahead pumps the swing fully, so steering doesn't cost the push down the arc)
        pump = stickMag * smoothstep01((Math.cos(diff) + 0.2) / 0.7);
      } else {
        steerVelocity(ent, steer, dt);
        pump = stickMag * Math.max(0, Math.cos(diff));
      }
      brake = stickMag * Math.max(0, -Math.cos(diff)) * 0.5;
    } else if (!web.chosen) {
      // (not after a web from a chosen hand: then the line he takes is the player's, zigzag and all)
      alignToGrid(ent, dt);
    }
    const dir = travelDirection(ent);
    const hs = Math.hypot(v.x, v.z);
    if (ent.state === 'air' && zip.pull > 0) {
      // A zip's pull: speed builds along the current line of travel only, with lift against gravity
      const step = Math.min(dt, zip.pull);
      zip.pull -= step;
      const accel = ZIP_PUSH / ZIP_PULL_TIME;
      const gain = Math.min(accel * step, Math.max(0, zip.targetSpeed - hs));
      v.x += dir.x * gain;
      v.z += dir.z * gain;
      if (v.y < zip.rise) v.y = Math.min(zip.rise, v.y + ZIP_LIFT * step);
    }
    const bankK = 1 - Math.exp(-dt * 4);
    ent.glideBank += ((ent.gliding ? steer : 0) - ent.glideBank) * bankK;
    if (ent.gliding) {
      // Gliding: he flies along a path angle that follows the nose, and speed and height trade like a real glider's.
      // Hands off, the path is a shallow slope down and the speed settles at GLIDE_SPEED. The stick pushed on dips
      // the nose: diving, gravity speeds him up. Pulled back, the nose comes up: climbing, gravity slows him down,
      // until near a stall the nose drops again by itself. Opening the wings out of a fall (or a dive) keeps the
      // speed while the path is pulled out level, so a dive into a glide is the fastest way across open ground
      // (gravity is taken along the path below, so not straight down as well)
      v.y += GRAVITY * dt;
      let speed = v.length();
      if (ent.glidePath === null) ent.glidePath = speed > 1 ? Math.atan2(v.y, hs) : -1.2;
      const flare = brake * 2;
      let target = -GLIDE_ANGLE - GLIDE_DIVE * pump + GLIDE_CLIMB * flare;
      const mush = GLIDE_STALL * 1.25;
      if (speed < mush) target = Math.min(target, -GLIDE_ANGLE - 0.9 * (1 - speed / mush));
      const lift = Math.min(1, (speed / GLIDE_STALL) ** 2);
      const turnBy = target - ent.glidePath;
      ent.glidePath += Math.sign(turnBy) * Math.min(Math.abs(turnBy), GLIDE_PITCH_RATE * lift * dt);
      // (gravity along the path, measured from the hands-off slope; the wings' drag settles the rest)
      speed -= GRAVITY * (Math.sin(ent.glidePath) + Math.sin(GLIDE_ANGLE)) * dt;
      if (speed < GLIDE_SPEED) speed += Math.min(GLIDE_SPEED - speed, 2 * dt);
      else speed -= (speed - GLIDE_SPEED) * Math.min(1, 0.25 * dt);
      speed = Math.max(0, speed);
      const level = Math.cos(ent.glidePath) * speed;
      v.set(dir.x * level, Math.sin(ent.glidePath) * speed, dir.z * level);
    } else {
      ent.glidePath = null;
    }
    // (the nose follows the path on the wings: up when climbing, down in a dive)
    const pitch = ent.gliding ? Math.max(-1.2, Math.min(2, (-GLIDE_ANGLE - ent.glidePath) / GLIDE_DIVE)) : 0;
    ent.glidePitch += (pitch - ent.glidePitch) * bankK;
    if (ent.state === 'air' && !ent.gliding) {
      // Light air control and drag; terminal velocity keeps long falls readable
      if (pump && hs < 16) { v.x += dir.x * 7 * pump * dt; v.z += dir.z * 7 * pump * dt; }
      if (brake) { v.x *= 1 - Math.min(1, 1.5 * brake * dt); v.z *= 1 - Math.min(1, 1.5 * brake * dt); }
      // (falling faster than that, out of a dive, eases back to it rather than losing the speed in one frame)
      const terminal = ent.diving ? -DIVE_MAX_FALL : -42;
      if (v.y < terminal) {
        v.y = fallBefore >= terminal ? terminal : fallBefore + (terminal - fallBefore) * (1 - Math.exp(-dt * 1.2));
      }
    } else if (ent.state === 'swing') {
      // A gentle push on the down stroke (more with the stick held forward) keeps chained swings flowing; once
      // he's hung on into a swing back he only coasts, with a little drag, so it settles into a dangle
      if (!web.turned && v.x * web.dirX + v.z * web.dirZ > 0) {
        if (v.y <= 0) {
          // (arcade: harder on a long web, which as a plain pendulum took ~4 s over half a 45 m arc and felt floaty;
          // short ones are left as they were)
          const long = Math.max(0, Math.min(1, (web.length - 15) / 30));
          const push = (4.5 + 6 * pump) * HEAVY;
          v.x += dir.x * push * dt;
          v.z += dir.z * push * dt;
          // (the extra only along the avenue or street he's swinging down, never across it: a zigzag stays as wide
          // as it was)
          const extra = push * SWING_LONG_PUSH * long;
          if (Math.abs(dir.x) > Math.abs(dir.z)) v.x += Math.sign(dir.x) * extra * dt;
          else v.z += Math.sign(dir.z) * extra * dt;
        }
      } else {
        v.multiplyScalar(1 - Math.min(1, 0.35 * dt));
      }
    }
    clampSpeed(v);
    p.addScaledVector(v, dt);
    // (tugged aside, or up, on a second web: and what he swings about with him, see stepTug)
    if (ent.state === 'swing' && ent.second.move !== 'turn') { p.addScaledVector(ent.second.rate, dt); web.pivot.addScaledVector(ent.second.rate, dt); }

    // Rope: an inextensible distance constraint about the pivot, measured from the hips. Except as the web catches:
    // a rigid rope would turn his fall into the arc in a single frame (the hard kink from falling to swinging), so
    // for the first moments it's a critically damped spring that firms up fast, stretching a little and easing
    // him onto the arc. Then the rope locks at whatever length it has stretched to, and reels back in from there.
    if (ent.state === 'swing') {
      web.swingTime += dt;
      // Roofs and ledges coming up under the arc: shorten the web in good time so the swing passes over them,
      // instead of scraping them (which stopped the dive dead and threw him upwards)
      if (v.x * web.dirX + v.z * web.dirZ > 0) {
        const clear = clearRopeLength(controllers, web, p, web.dirX, web.dirZ);
        if (clear < web.targetLength) web.targetLength = Math.max(6, clear);
      }
      // Taken in over the down-swing, paced to finish as he reaches the bottom of the arc: hauled in all at once, as
      // the web caught, it lifted him bodily before the swing had even begun
      let reel = 0;
      const toBottom = (web.pivot.x - p.x) * web.dirX + (web.pivot.z - p.z) * web.dirZ;
      const time = Math.max(0.35, Math.min(REEL_TIME, Math.max(0, toBottom) / Math.max(4, hs)));
      const room = (p.y - groundAt(controllers, p.x + v.x * SCRAPE_AHEAD, p.z + v.z * SCRAPE_AHEAD, p.y)) / Math.max(-v.y, 1.5);
      // (just off a roof's edge he lets his weight take him first, and only then pulls himself up it: unless there's no time for that)
      const need = ent.edge.time >= 0 && ent.edge.time < EDGE.off + EDGE.goes && room > 0.6 ? 0 : Math.max(0, web.length - web.targetLength);
      const yanked = surgeUp(ent, need, room, dt);
      // (what isn't zipped up comes in evenly; and so does what is, on top of the yanks, once he's about to scrape along what's
      // under him: however strong he is, the next one would be too late)
const evenly = REEL_HASTE * smoothstep01(web.swingTime / REEL_START) * dt / time;
      let even = need * evenly, more = 0;
      if (web.surge >= 0 && need > 0) {
        even *= 1 - smoothstep01((room - 0.4) / 0.5);
        // (more than one pull's worth: the rest comes in evenly all the while, or he'd be on the street before the next)
        more = Math.max(0, need + yanked - web.surgeTake * (1 - surgeIn(web.surge))) * evenly;
      }
      reel = -Math.min(Math.max(yanked + more, Math.min(need, even)), Math.max(0, web.length - 6));
      // (a web hauled in while he's swinging on it swings him faster, as a skater drawing their arms in turns faster)
      if (yanked > 0) v.multiplyScalar(1 + yanked / web.length * HERO_MOVES.surge.gain);
      _center.set(p.x, p.y + 1.0, p.z);
      _offset.subVectors(_center, web.pivot);
      let d = _offset.length();
      if (d > 1e-4) _offset.multiplyScalar(1 / d);
      // The web never hangs slack. A slack web lets him fall free until it snaps tight again somewhere down the
      // arc, turning a dive into a climb in an instant (the swing looks cut). As it catches, moving in towards the
      // anchor turns into swinging along the arc instead (keeping his speed: arcade, but it's what makes a web
      // shot far ahead a long swooping arc, rather than one he drifts in under); any slack left is taken in
      // A chosen hand's swing, as it catches: drifting across the street away from that side (left over from the
      // last swing) turns into speed along the street, as moving in does above, so the swing goes where he chose
      // instead of first carrying him on into the wall behind
      if (web.chosen && !web.double && !web.caught) {
        const away = -(v.x * web.towardX + v.z * web.towardZ);
        if (away > 0) {
          const speed = v.length();
          const k = away * Math.min(1, dt * ROD_RATE);
          v.x += web.towardX * k;
          v.z += web.towardZ * k;
          const now = v.length();
          if (now > 1e-4) v.multiplyScalar(speed / now);
        }
      }
      if (d < web.length) {
        const radial = v.dot(_offset);
        if (!web.caught && radial < 0) {
          const speed = v.length();
          v.addScaledVector(_offset, -radial * Math.min(1, dt * ROD_RATE));
          const now = v.length();
          if (now > 1e-4) v.multiplyScalar(speed / now);
        }
        web.length = Math.max(6, d);
        web.targetLength = Math.min(web.targetLength, web.length);
      }
      // (it locks only while taut and no longer stretching, so it never snaps tight)
      if (!web.caught && web.swingTime >= ROPE_CATCH && d >= web.length && v.dot(_offset) < 0.5) {
        web.caught = true;
        web.length = d;
      }
      const catching = !web.caught;
      if (catching) {
        // Reeling in moves him with the rope, rather than winding up the spring (which would add energy)
        if (d >= web.length && d > 1e-4) {
          p.addScaledVector(_offset, reel);
          d += reel;
        }
      }
      web.length += reel;
      if (d > web.length && d > 1e-4) {
        const stretch = d - web.length;
        const radial = v.dot(_offset);
        // (arcade: as the web catches, the speed he fell at goes on into the swing, turned along the arc, instead of
        // being soaked up by the web)
        const caughtAt = catching ? v.length() : 0;
        if (catching) {
          const firm = Math.min(1, web.swingTime / ROPE_CATCH);
          const k = ROPE_SOFT + (ROPE_STIFF - ROPE_SOFT) * firm * firm;
          // (implicit in the damping, so it stays stable at any frame rate; a rope only resists being stretched, so
          // it damps outward motion only)
          const pulled = radial - k * stretch * dt;
          const radialNew = pulled > 0 ? pulled / (1 + 2 * Math.sqrt(k) * dt) : pulled;
          v.addScaledVector(_offset, radialNew - radial);
        }
        if (!catching || stretch > ROPE_MAX_STRETCH) {
          _center.copy(web.pivot).addScaledVector(_offset, web.length + (catching ? ROPE_MAX_STRETCH : 0));
          p.set(_center.x, _center.y - 1.0, _center.z);
          const out = v.dot(_offset);
          if (out > 0) v.addScaledVector(_offset, -out);
        }
        if (catching) {
          const now = v.length();
          if (now > 1e-4 && now < caughtAt) v.multiplyScalar(caughtAt / now);
        }
      }
      // He hangs on for as long as the button is held (it's the release that flings him on); passing the bottom
      // is still noted for the swing pose
      const aheadOfPivot = (p.x - web.pivot.x) * dir.x + (p.z - web.pivot.z) * dir.z;
      web.arc = Math.max(-1, Math.min(1, aheadOfPivot / Math.max(4, web.length * 0.5)));
      if (aheadOfPivot > 0) web.passedBottom = true;
      if (web.passedBottom && v.y > 3) web.rising = true;
      // Hanging on past the top of the arc: once he's really moving back, that's his new way forward, and he
      // turns round to face it (not before: slowing to a stop at the top doesn't spin him)
      if (v.x * web.dirX + v.z * web.dirZ < -SWING_TURN_SPEED) {
        web.dirX = -web.dirX;
        web.dirZ = -web.dirZ;
        web.passedBottom = web.rising = false;
        web.turned = true;
      }
    }

    // Facing follows the momentum. On a web, only while he's clearly moving along the swing: near the top of an arc
    // the sideways drift would otherwise swing him about
    const along = ent.state === 'swing' ? v.x * web.dirX + v.z * web.dirZ : hs;
    if (hs > 2 && along > SWING_TURN_SPEED) {
      // (half round to where a tug's taking him, too)
      const tug = ent.state === 'swing' ? 0.5 : 0, want = Math.atan2(v.x + ent.second.rate.x * tug, v.z + ent.second.rate.z * tug);
      let diff = want - ent.heading;
      diff -= Math.round(diff / (Math.PI * 2)) * Math.PI * 2;
      ent.heading += diff * (1 - Math.exp(-dt * (ent.state === 'swing' ? 5 : 8)));
    }

    // Landing (street, sidewalk or rooftop)
    const ground = groundAt(controllers, p.x, p.z, _before.y);
    if (p.y <= ground) {
      p.y = ground;
      if (ent.state === 'swing') {
        // Scraping the ground or a roof anyway: slide over it, and take the web in a little to lift off again
        web.targetLength = Math.max(6, web.targetLength - 1);
        v.y = Math.max(0, v.y);
      } else {
        ent.crouch = Math.min(1, -v.y / 22);
        ent.impact = Math.max(ent.impact, Math.min(1, -v.y / 40));
        ent.state = 'ground';
        v.y = 0;
        ent.flip = 1;
        const landed = Math.hypot(v.x, v.z);
        // (he comes down on the foot that's further ahead, and his stride goes on from there)
        const [l, r] = ent.stride.feet, front = Math.sin(ent.heading) * (l.at.x - r.at.x) + Math.cos(ent.heading) * (l.at.z - r.at.z);
        ent.stride.foot = Math.abs(front) > 0.02 ? (front > 0 ? 0 : 1) : 1 - ent.stride.foot;
        // (running on out of a fall, he takes it in a few quick, low steps: at that pace a foot's down for no time at all,
        // and one step would have him sinking in mid-air. The first comes down as he does, from where he had it)
        ent.stride.quick = 1 + LANDING_STEPS * ent.crouch * smoothstep01((landed - WALK_SPEED) / 6);
        ent.runPhase = phaseAt(mix(0.01, -0.09, smoothstep01((ent.stride.quick - 1) / 0.3)), ent.stride.foot);
        runIn(ent, landed, wantYaw, stickMag);
        if (landed > BRAKE_MIN_SPEED) startBrake(ent, landed, runsOn(wantYaw, stickMag, v));
        // (a long drop without that much pace: down on a knee and a fist)
        else if (fallBefore < -HERO_LANDING_FALL) ent.landing = 0;
        // (coming down to stop: onto both feet, held where they land, and he sinks over them: see settlePose)
        else if (landed < SETTLE_SPEED && stickMag < 0.3 && fallBefore < -SETTLE_FALL) startSettle(ent, landed, -fallBefore, (l.at.x + r.at.x) * 0.5 - p.x, (l.at.z + r.at.z) * 0.5 - p.z);
      }
    }
  } else if (ent.state === 'whip') {
    // Whipping round a corner: a level swing round the web (a tetherball round a pole). The web only ever pulls in
    // towards the corner, square to his motion, so it turns him without slowing him: as he comes up to the corner
    // it's taken in (down to how far across from it he was), and once he's past it, it holds him at that radius and
    // his line of travel swings round. He lets go once he's heading where the stick pointed as he threw the web
    // (fixed then: the camera turns round with him, so the stick's direction turns too), flung on into the new street
    web.swingTime += dt;
    const speed = Math.max(Math.hypot(v.x, v.z), WHIP_MIN_SPEED);
    const before = Math.atan2(v.x, v.z);
    v.y -= GRAVITY * WHIP_GRAVITY * dt;
    // (fallen onto it, or swung up onto it, he evens out)
    const least = p.y - controllers.getGroundHeight(p.x, p.z, 'person') < TURN_LOW ? 3 : -6;
    if (v.y < least) v.y += (least - v.y) * (1 - Math.exp(-dt * WHIP_LEVEL));
    else if (v.y > 4) v.y += (4 - v.y) * (1 - Math.exp(-dt * WHIP_LEVEL));
    p.addScaledVector(v, dt);
    const dx = p.x - web.pivot.x, dz = p.z - web.pivot.z;
    const d = Math.hypot(dx, dz);
    if (d < web.length) web.length = Math.max(web.whipRadius, d);
    if (d < web.whipRadius && d > 1e-4) {
      // (arcade: never closer than that, as if the web were a rod, so he can't cut the corner into the wall)
      const ux = dx / d, uz = dz / d;
      p.x = web.pivot.x + ux * web.whipRadius;
      p.z = web.pivot.z + uz * web.whipRadius;
      const inward = v.x * ux + v.z * uz;
      if (inward < 0) { v.x -= ux * inward; v.z -= uz * inward; }
    } else if (d > web.length && d > 1e-4) {
      const ux = dx / d, uz = dz / d;
      p.x = web.pivot.x + ux * web.length;
      p.z = web.pivot.z + uz * web.length;
      const out = v.x * ux + v.z * uz;
      if (out > 0) { v.x -= ux * out; v.z -= uz * out; }
    }
    // (arcade: the speed he came in with, all of it, goes round the corner)
    const hs = Math.hypot(v.x, v.z);
    if (hs > 1e-3) { v.x *= speed / hs; v.z *= speed / hs; }
    const yaw = Math.atan2(v.x, v.z);
    web.whipTurned += Math.abs(angleDiff(yaw, before));
    ent.heading += angleDiff(yaw, ent.heading) * (1 - Math.exp(-dt * 10));
    const ground = groundAt(controllers, p.x, p.z, _before.y);
    if (p.y <= ground) {
      p.y = ground;
      v.y = Math.max(0, v.y);
    }
    if (Math.abs(angleDiff(yaw, web.whipYaw)) < WHIP_DONE || web.whipTurned > 3.5 || web.swingTime > 3) {
      const asked = ent.turn.on;
      ent.turn.on = false;
      releaseWeb(controllers, ent, true);
      // (still held, the button swings him on down the new street)
      if (asked) { ent.turn.after = TURN_AFTER; ent.webSpent = false; ent.webCooldown = TURN_ON; ent.flip = 1; }
    }
  } else if (ent.state === 'wall') {
    // Crawling: only while the stick is held (up climbs head first, down goes down head first, the sides go
    // sideways); let go of the stick and he holds still
    const w = ent.wall;
    w.time += dt;
    const vert = fwdIn - backIn;
    // The web buttons on a wall: with the stick the way he's crawling (or facing, holding still), a web along the
    // wall that pulls him on faster; with it the other way, he jumps off the building; with it centred he kicks
    // off and carries on (holding the button as he lands on the wall does the same, flowing on into a swing)
    if (pressed && Math.hypot(vert, turn) > 0.3 && zip.cooldown <= 0) {
      const aim = Math.atan2(turn, vert);
      const n = Math.hypot(vert, turn);
      if (Math.abs(angleDiff(aim, w.angle)) < WALL_ZIP_CONE) wallZip(ent, turn / n, vert / n, groundAt(controllers, p.x, p.z, p.y));
      else jumpOffWall(ent, turn / n);
    } else if (pressed || (held && !w.used && w.time > 0.35)) {
      kickOffWall(ent, 0);
    }
  }
  if (ent.state === 'wall') {
    const w = ent.wall;
    const lx = -w.nz, lz = w.nx;
    const vert = fwdIn - backIn;
    // Perched (see the double click, above): he stays put, head up, until the stick is pushed over, which turns him
    // back to the wall to crawl on
    if (w.perched && Math.hypot(vert, turn) > 0.5) w.perched = false;
    w.perchTurn = Math.max(0, Math.min(1, w.perchTurn + (w.perched ? dt : -dt) / Math.max(0.05, HERO_MOVES.wallPerch.time)));
    // The stick sets the pace he's making for; he gets into it, and out of it, in a tenth of a second or two, and longer
    // coming off a run or a jump onto the wall, sliding to a hold on it
    const C = HERO_MOVES.crawl;
    let wantS = 0, wantU = 0;
    if (w.perched) {
      w.angle += angleDiff(0, w.angle) * (1 - Math.exp(-dt * C.turn));
    } else if (Math.hypot(vert, turn) > 0.12) {
      wantU = vert * (vert > 0 ? C.upSpeed : C.downSpeed);
      wantS = turn * C.sideSpeed;
      // The body turns head first towards where he crawls (round through the side, never flipping over)
      let diff = Math.atan2(wantS, wantU) - w.angle;
      diff -= Math.round(diff / (Math.PI * 2)) * Math.PI * 2;
      w.angle += diff * (1 - Math.exp(-dt * C.turn));
    }
    w.slide = Math.max(0, w.slide - dt / CLING_TIME);
    const grip = 1 - Math.exp(-dt * mix(CRAWL_GRIP, CLING_GRIP, w.slide));
    w.vs += (wantS - w.vs) * grip;
    w.vu += (wantU - w.vu) * grip;
    w.move = Math.hypot(w.vs, w.vu);
    if (w.move < 0.05 && !wantS && !wantU) w.vs = w.vu = w.move = 0;
    ent.climbPhase += dt * w.move * C.stride;
    let side = w.vs, up = w.vu;
    if (w.dash > 0) {
      // Pulled along his web, head first the way it goes
      side += w.dashS * w.dash;
      up += w.dashV * w.dash;
      w.dash = Math.max(0, w.dash - HERO_MOVES.wallZip.fade * dt);
      w.angle += angleDiff(Math.atan2(w.dashS, w.dashV), w.angle) * (1 - Math.exp(-dt * 10));
      w.move = Math.max(w.move, HERO_MOVES.crawl.upSpeed);
    }
    // Coming to a corner of the building the camera starts round to its next face ahead of him, and he goes round it
    const R = w.round;
    if (!R.on && Math.hypot(side, up) > 0.5) {
      ent.cameraLead = w.cornering = 0;
      if (Math.abs(side) > 0.3) {
        const dir = Math.sign(side), tx = lx * dir, tz = lz * dir;
        const edge = wallEdge(controllers, ent, tx, tz);
        if (edge < CORNER_SEE) {
          w.cornering = smoothstep01((CORNER_SEE - edge) / (CORNER_SEE - CORNER_ON));
          ent.cameraLead = -dir * Math.PI / 2 * w.cornering;
        }
        if (edge <= CORNER_ON) {
          R.on = true;
          R.s = 0; R.dir = dir;
          R.edge = edge; R.gap = CORNER_GAP;
          R.length = edge + R.gap * Math.PI / 2 + CORNER_ON;
          R.x = p.x; R.z = p.z; R.nx = w.nx; R.nz = w.nz; R.tx = tx; R.tz = tz;
        }
      }
    }
    if (R.on) {
      const px = p.x, pz = p.z;
      const turned = crawlRound(ent, side * R.dir, dt);
      ent.cameraLead = R.on ? -R.dir * (Math.PI / 2 - turned) : 0;
      p.y += up * dt;
      v.set((p.x - px) / Math.max(dt, 1e-4), up, (p.z - pz) / Math.max(dt, 1e-4));
    } else {
      v.set(lx * side, up, lz * side);
      p.addScaledVector(v, dt);
    }
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      w.lagSpeed = (w.lagSpeed - w.lag * CORNER_TURN * CORNER_TURN * h) / (1 + 2 * CORNER_TURN * h);
      w.lag += w.lagSpeed * h;
    }
    ent.heading = wallYaw(w);
    const ground = groundAt(controllers, p.x, p.z, p.y);
    if (v.y < 0 && p.y <= ground + 0.02) {
      // Down at the bottom: stand up
      p.y = ground;
      ent.state = 'ground';
    } else if (p.y + 1.1 >= w.top && (wantU > 0 || v.y > 0.5)) {
      // Vault over the parapet onto the roof (higher, pulled up by a web)
      ent.cameraLock = CAMERA_LOCK;
      p.y = w.top;
      p.x -= w.nx * 0.9;
      p.z -= w.nz * 0.9;
      v.set(-w.nx * 4, 3.5 + Math.max(0, w.dash * w.dashV) * 0.4, -w.nz * 4);
      w.dash = 0;
      ent.state = 'air';
      ent.flip = 1;
    }
    if (ent.state === 'wall') {
      p.y = Math.max(p.y, ground);
      // Stay pressed to the wall (on his way round a corner, he's put where he goes: see crawlRound)
      if (!R.on) {
        p.x -= w.nx * 0.25;
        p.z -= w.nz * 0.25;
      }
    }
  } else if (ent.state === 'wallrun') {
    // Running along (or up) a facade, carrying the momentum he hit it with
    const w = ent.wall;
    const r = ent.wallRun;
    w.time += dt;
    // The stick steers the run across the wall's face, like a crawl, and keeps it going: relative to the camera
    // like everywhere else, so pushed along the wall he runs that way, into it he runs up it and away from it
    // down it. Pushed back against the run he brakes; let go of it and he slows to a stop and clings on
    const lx = -w.nz, lz = w.nx;
    let drag = WALL_RUN_BRAKE;
    if (wantYaw !== null && stickMag > 0.3) {
      const sx = Math.sin(wantYaw), sz = Math.cos(wantYaw);
      const along = sx * lx + sz * lz;
      let up = -(sx * w.nx + sz * w.nz);
      // (a stick held roughly along the wall keeps a run along it level)
      up = Math.sign(up) * Math.max(0, Math.abs(up) - 0.25) / 0.75;
      const n = Math.hypot(along, up) || 1;
      const tx = lx * along / n, ty = up / n, tz = lz * along / n;
      if (r.dx * tx + r.dy * ty + r.dz * tz < -0.3) {
        drag = WALL_RUN_BRAKE * 1.5;
      } else {
        drag = WALL_RUN_DRAG;
        const k = 1 - Math.exp(-dt * WALL_RUN_STEER);
        r.dx += (tx - r.dx) * k; r.dy += (ty - r.dy) * k; r.dz += (tz - r.dz) * k;
        const len = Math.hypot(r.dx, r.dy, r.dz) || 1;
        r.dx /= len; r.dy /= len; r.dz /= len;
      }
    } else if (r.dy <= 0.7) {
      // Level out along the wall
      r.dy *= Math.exp(-dt * 2.5);
      const h = Math.hypot(r.dx, r.dz) || 1;
      const k = Math.sqrt(Math.max(0, 1 - r.dy * r.dy)) / h;
      r.dx *= k; r.dz *= k;
    }
    // (the wall rubs off the speed he can't run at; running up costs speed too, running down gains it)
    r.speed = wallRunSpeedAfter(r.speed, r.dy, drag, dt);
    const vertical = r.dy > 0.7;
    v.set(r.dx * r.speed, r.dy * r.speed, r.dz * r.speed);
    p.addScaledVector(v, dt);
    ent.runPhase += dt * cadence(r.speed);
    ent.heading = vertical || Math.hypot(r.dx, r.dz) < 0.3 ? Math.atan2(-w.nx, -w.nz) : Math.atan2(r.dx, r.dz);
    const ground = groundAt(controllers, p.x, p.z, _before.y);
    if (pressed || (!vertical && held && w.time > 0.3)) {
      // Kick off and carry on (holding the button through a run along a wall flows straight into the next swing)
      const carry = r.speed;
      v.set(r.dx * carry + w.nx * 7, Math.max(r.dy * carry, 0) + 7, r.dz * carry + w.nz * 7);
      ent.heading = Math.atan2(v.x, v.z);
      ent.state = 'air';
      ent.webCooldown = 0.1;
      if (carry > 16 && feelsShowy(ent)) startTrick(ent);
    } else if (r.dy > 0.3 && p.y + 1.4 >= w.top) {
      // Up and over the top with the run's momentum
      ent.cameraLock = CAMERA_LOCK;
      v.set(-w.nx * 5, Math.min(r.speed, 16) * 0.7 + 4, -w.nz * 5);
      ent.state = 'air';
      if (feelsShowy(ent)) startTrick(ent);
    } else if (r.speed < WALL_RUN_STOP) {
      // Out of steam: cling on, head the way he was running
      const side = r.dx * lx + r.dz * lz;
      startCrawl(ent, Math.atan2(side, r.dy), side * r.speed, r.dy * r.speed);
      if (!vertical) {
        // (the camera's behind him looking along the wall already, just where it's wanted: it's only told so in other words,
        // from the way he faces now)
        ent.cameraTurn += angleDiff(wallYaw(w), ent.heading);
        ent.cameraSide = Math.sin(w.angle) * 0.8;
        ent.viewSpeed.cameraSide = 0;
        ent.heading = wallYaw(w);
      }
    } else if (!vertical && p.y <= ground + 0.02) {
      // Ran down onto the street or a roof: keep running
      p.y = ground;
      v.set(r.dx * r.speed, 0, r.dz * r.speed);
      ent.state = 'ground';
      runIn(ent, Math.hypot(v.x, v.z), wantYaw, stickMag);
      if (Math.hypot(v.x, v.z) > BRAKE_MIN_SPEED) startBrake(ent, Math.hypot(v.x, v.z), runsOn(wantYaw, stickMag, v));
    }
    if (ent.state === 'wallrun' || ent.state === 'wall') {
      // (out of steam too: he clings on, rather than coming away from the wall)
      p.y = Math.max(p.y, ground);
      p.x -= w.nx * 0.25;
      p.z -= w.nz * 0.25;
    }
  } else if (ent.state === 'sling') {
    // The slingshot: both buttons held, the webs fly out and stick; then he draws them. He faces, and will be flung,
    // the way the camera looks: turning the view turns him, and once it has left a web behind he throws that hand's
    // again, the new way (keeping his draw). The stick moves him, in a squat: pulled down he backs away, stretching
    // the webs (ever more slowly, the further they stretch); sideways he steps to that side, which swings him and the
    // view round the webs the other way, as pulling a slingshot's pouch does. Letting go of either button launches him
    // (or, barely drawn, drops the webs)
    const sling = ent.sling;
    v.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      if (!sling.flying[i] || (sling.travelled[i] += WEB.speed * dt) < sling.distance[i]) continue;
      sling.flying[i] = false;
      if (ent.webs) sling.splats[i] = stickSplat(ent, sling.anchors[i], sling.normals[i], true);
    }
    if (sling.phase === 'shooting' && !sling.flying[0] && !sling.flying[1]) sling.phase = 'set';
    const yawBefore = sling.yaw;
    if (!(btnL && btnR)) {
      if (sling.phase === 'set' && sling.draw >= SLING_MIN_DRAW) launchSling(controllers, ent);
      else {
        dropSling(ent);
        ent.state = 'ground';
      }
    } else if (sling.phase === 'set') {
      const [a, b] = sling.anchors;
      const fx = Math.sin(ent.heading), fz = Math.cos(ent.heading);
      // (what a wall behind him kept him from last time isn't drawn)
      sling.draw = Math.max(0, sling.draw - Math.max(0, (p.x - sling.x) * fx + (p.z - sling.z) * fz));
      const stretch = sling.draw / SLING_DRAW;
      const pull = backIn - fwdIn;
      const ease = 1 - Math.exp(-dt * SLING_EASE);
      sling.backSpeed += (pull * SLING_BACK_SPEED * (pull > 0 ? 1 - 0.75 * stretch * stretch : 1) - sling.backSpeed) * ease;
      // (settling into the end of the draw over its last few centimetres, not stopped dead by it)
      sling.backSpeed = Math.min(sling.backSpeed, 0.05 + (SLING_DRAW - sling.draw) * 6);
      sling.sideSpeed += (-turn * SLING_SIDE_SPEED - sling.sideSpeed) * ease;
      const back = sling.backSpeed, side = sling.sideSpeed; // (side: to his right)
      const nx = p.x - (fx * back + fz * side) * dt, nz = p.z + (fx * side - fz * back) * dt;
      const draw = sling.draw + back * dt;
      // (within the draw, and never off a roof's edge or up a step: he digs his heels in instead)
      const ground = groundAt(controllers, nx, nz, p.y);
      if ((back || side) && draw >= -0.01 && draw <= SLING_DRAW && Math.abs(ground - p.y) < 0.4) {
        p.set(nx, ground, nz);
        sling.draw = Math.max(0, draw);
        ent.cameraTurn += side * dt / Math.max(4, Math.hypot((a.x + b.x) * 0.5 - nx, (a.z + b.z) * 0.5 - nz));
      } else sling.backSpeed = sling.sideSpeed = 0;
    }
    if (ent.state === 'sling') {
      sling.x = p.x; sling.z = p.z;
      sling.yaw = slingAim(controllers, ent);
      const off = angleDiff(sling.yaw, ent.heading);
      ent.heading += Math.max(-SLING_TURN_MAX * dt, Math.min(SLING_TURN_MAX * dt, off * (1 - Math.exp(-dt * 14))));
      // A web the view has turned away from is thrown again: one hand at a time, the one on the side he's turning to
      // first, and not while the view is still sweeping round (unless the web's a long way off by now)
      sling.turnRate += (Math.abs(angleDiff(sling.yaw, yawBefore)) / dt - sling.turnRate) * (1 - Math.exp(-dt * 12));
      sling.again = Math.max(0, sling.again - dt);
      if (sling.phase === 'set' && sling.again <= 0) {
        const l = angleDiff(sling.yaw, sling.thrown[0]), r = angleDiff(sling.yaw, sling.thrown[1]);
        const hand = Math.abs(l) > Math.abs(r) + 1e-3 ? 0 : Math.abs(r) > Math.abs(l) + 1e-3 ? 1 : l > 0 ? 0 : 1;
        const far = Math.abs(hand === 0 ? l : r);
        if (far > SLING_RETHROW_FAR || (far > SLING_RETHROW && sling.turnRate < SLING_RETHROW_STEADY)) {
          throwSlingWeb(controllers, ent, hand);
          sling.again = SLING_RETHROW_GAP;
          if (typeof ent.onWebShot === 'function') ent.onWebShot(sling.distance[hand]);
        }
      }
    }
  }

  // --- Buildings ---------------------------------------------------------------------------------------------
  const preX = p.x, preZ = p.z;
  controllers.resolveHorizontalCollision(p, 0.42);
  const pushX = p.x - preX, pushZ = p.z - preZ;
  const push = Math.hypot(pushX, pushZ);
  const onWall = ent.state === 'wall' || ent.state === 'wallrun';
  if (push > 0.01) {
    const nx = pushX / push, nz = pushZ / push;
    const hs = Math.hypot(v.x, v.z);
    const into = v.x * nx + v.z * nz, vy = v.y;
    const tx = v.x - nx * Math.min(0, into), tz = v.z - nz * Math.min(0, into);
    if (into < 0) { v.x -= nx * into; v.z -= nz * into; }
    // (in the air or on a web, a wall he's pressed against rubs speed off him as he goes along it: see wallHitSpeed)
    if (into < 0 && (ent.state === 'air' || ent.state === 'swing')) {
      const along = Math.hypot(v.x, v.y, v.z);
      if (along > 1e-3) v.multiplyScalar(wallHitSpeed(along, -into) / along);
    }
    if (onWall) {
      // (round a corner onto the next face of the building, an inside corner or an outside one: the camera swings
      // round to it with him)
      const w = ent.wall;
      if (w.faceX * nx + w.faceZ * nz < 0.85) {
        ent.cameraLock = CAMERA_LOCK;
        w.faceX = nx; w.faceZ = nz;
      }
      if (!w.round.on) {
        // (his body, and the camera, come round to the face he's now on over a moment)
        if (ent.state === 'wall') w.lag += angleDiff(Math.atan2(-w.nx, -w.nz), Math.atan2(-nx, -nz));
        w.nx = nx; w.nz = nz;
      }
    } else {
      // What a wall does to him: fast enough, he runs along it (or up it, head on); slower, he sticks to it.
      // Brushing one mid-swing just rubs along it
      let mode = null;
      if (ent.state === 'air') mode = hs >= WALL_RUN_MIN_SPEED ? 'run' : !held || -into > 6 ? 'crawl' : null;
      else if (ent.state === 'swing' || ent.state === 'whip') mode = -into > 4 ? (hs >= WALL_RUN_MIN_SPEED ? 'run' : 'crawl') : hs < 5 ? 'crawl' : null;
      else if (ent.state === 'ground' && stickMag > 0.5 && -into > 1) mode = hs >= WALL_RUN_MIN_SPEED ? 'run' : 'crawl';
      const reaching = ent.state === 'air' || (ent.state === 'ground' && stickMag > 0.5);
      const top = mode || (reaching && -into > 0.5) ? wallTopAt(controllers, p.x - nx * 0.6, p.y + 0.5, p.z - nz * 0.6) : -Infinity;
      if (reaching && top > p.y + 0.3 && top <= p.y + 2.2) {
        // A ledge within reach (a parapet, a step in the roof): pull himself up onto it
        p.set(p.x - nx * 0.7, top, p.z - nz * 0.7);
        v.set(-nx * Math.max(4, hs * 0.5), 0, -nz * Math.max(4, hs * 0.5));
        ent.state = 'ground';
        runIn(ent, Math.hypot(v.x, v.z), wantYaw, stickMag);
        ent.crouch = 0.6;
      } else if (mode && top > p.y + 2.2) {
        if (ent.state === 'swing' || ent.state === 'whip') releaseWeb(controllers, ent, false);
        const travel = Math.hypot(tx, tz);
        const w = ent.wall;
        w.nx = w.faceX = nx; w.nz = w.faceZ = nz; w.top = top; w.time = 0;
        w.tx = travel > 1 ? tx / travel : Math.sin(ent.heading);
        w.tz = travel > 1 ? tz / travel : Math.cos(ent.heading);
        if (mode === 'run' && travel > 0.45 * hs) {
          // (along it, at the speed he had along it less what the hit rubbed off: too little left, and he clings on)
          startWallRun(ent, tx, Math.max(-0.2, Math.min(0.35, vy / Math.max(hs, 1))) * travel, tz, wallHitSpeed(travel, -into));
        } else if (mode === 'run') {
          startWallRun(ent, 0, 1, 0, hs * 0.8 + Math.max(0, vy) * 0.5);
        } else {
          startCrawl(ent, 0, tx * -nz + tz * nx, vy);
        }
        ent.heading = ent.state === 'wallrun' && ent.wallRun.dy <= 0.7 ? Math.atan2(ent.wallRun.dx, ent.wallRun.dz) : Math.atan2(-nx, -nz);
      }
    }
  } else if (onWall && !ent.wall.round.on) {
    const w = ent.wall;
    // Crawling sideways off the edge of the wall: if the building carries on round the corner (behind the wall he
    // was on, back the way he came), round it he goes, onto the next face, crawling on the same way. (Only a corner too
    // tight to see him round properly, as crawlRound does)
    const lx = -w.nz, lz = w.nx;
    const along = v.x * lx + v.z * lz;
    const tx = lx * Math.sign(along), tz = lz * Math.sign(along);
    const round = ent.state === 'wall' && Math.abs(along) > 0.5 && p.y + 0.5 < w.top
      && solidAt(controllers, p.x - w.nx * 0.8 - tx * 0.8, p.y + 0.5, p.z - w.nz * 0.8 - tz * 0.8);
    if (round) {
      p.x -= w.nx * 0.9;
      p.z -= w.nz * 0.9;
      w.nx = w.faceX = tx; w.nz = w.faceZ = tz;
      ent.heading = Math.atan2(-tx, -tz);
      ent.cameraLock = CAMERA_LOCK;
    } else if (v.y > 0.5) {
      // The wall ended above him (a ledge, a setback): up and over it onto the roof
      ent.cameraLock = CAMERA_LOCK;
      p.x -= w.nx * 0.35;
      p.z -= w.nz * 0.35;
      v.set(-w.nx * 4.5, Math.max(v.y * 0.6, 3) + 3, -w.nz * 4.5);
      if (ent.state === 'wallrun' && feelsShowy(ent)) startTrick(ent);
    } else {
      // Nothing to hold on to any more (round a corner, or the wall ended): carry on through the air
      p.x += w.nx * 0.25;
      p.z += w.nz * 0.25;
      if (ent.state === 'wallrun') v.addScaledVector(_offset.set(w.nx, 0, w.nz), 1.5);
      else v.set(w.nx * 2, 1, w.nz * 2);
    }
    if (!round) ent.state = 'air';
  }

  // How hard a web is turning him, for how he hangs out of the turn (his line of travel's turn, not his heading's)
  {
    const onWeb = (ent.state === 'swing' || ent.state === 'whip') && web.phase === 'attached', pace = Math.hypot(v.x, v.z);
    const was = Math.hypot(ent.wentX, ent.wentZ);
    const pull = onWeb && was > 6 && pace > 6 && dt > 1e-4 ? angleDiff(Math.atan2(v.x, v.z), Math.atan2(ent.wentX, ent.wentZ)) / dt * pace / 9.81 : 0;
    ent.turnPull += (Math.max(-TURN_PULL_MOST, Math.min(TURN_PULL_MOST, pull)) - ent.turnPull) * (1 - Math.exp(-dt * (pull ? 9 : 6)));
    ent.wentX = v.x; ent.wentZ = v.z;
  }
  // How fast the swing is turning him, for the trick he lets go into
  if (ent.state === 'swing' || ent.state === 'whip') ent.swingTurn += (angleDiff(ent.heading, headedBefore) / dt - ent.swingTurn) * (1 - Math.exp(-dt / 0.15));
  else if (ent.state !== 'air') ent.swingTurn = 0;
  // A zip's pull only carries him through the air: landing, a new swing or a wall ends it (and lets him zip again)
  if (ent.state !== 'air') {
    ent.diving = ent.gliding = false;
    zip.pull = 0;
    zip.chain = 0;
  }
  // (and the webs that held him back as he landed only hold on the ground)
  if (ent.state !== 'ground' && ent.brake.time >= 0) dropBrake(ent);
  if (ent.state !== 'ground') perch.going = perch.on = false;
  if (ent.settle.time >= 0) {
    ent.settle.time += dt;
    // (running on before he's up, he comes up out of it as he goes)
    if (ent.state === 'ground' && stickMag > 0.12) ent.stride.low = SETTLE_LOW * settleShare(ent);
    if (ent.state !== 'ground' || stickMag > 0.12 || ent.perch.going || ent.perch.on || ent.settle.time > SETTLE_TIME) ent.settle.time = -1;
  }
  ent.stride.quick = ent.state === 'ground' ? 1 + (ent.stride.quick - 1) * Math.exp(-dt * LANDING_STEPS_FADE) : 1;
  ent.goesOn += ((stickMag > 0.3 ? 1 : 0) - ent.goesOn) * (1 - Math.exp(-dt * 14));
  if (ent.state !== 'air' || (web.phase !== 'none' && !dashing(ent)) || ent.gliding || ent.diving || ent.flip < 1 || zip.anim >= 0 || v.y < -1.25 * GROUND_JUMP) ent.hop.on = false;
  if (ent.landing >= 0) {
    ent.landing += dt;
    if (ent.state !== 'ground' || ent.landing > HERO_LANDING_HOLD || Math.hypot(v.x, v.z) > JOG_SPEED) ent.landing = -1;
  }

  // The follow camera stays locked on close behind him (see cameras.js) except while he swings and flies between
  // swings, when it lags like a hand-held one: on foot, drawing a slingshot, whipping round a corner, on a wall, and
  // for a moment after (climbing over the top of a wall onto the roof, or round from one face of a building to the
  // next, see above, lock it on too)
  ent.cameraLock = (ent.state === 'swing' && !ent.second.turning) || ent.state === 'air' ? Math.max(0, ent.cameraLock - dt) : CAMERA_LOCK;

  // The follow camera looks up the wall as he climbs it and down it as he crawls down (and up a run up a wall)
  // ...and along it, to the side he's crawling (positive: his left)
  let pitch = 0, side = 0;
  if (ent.state === 'wall') {
    // (perched on it, down at the street he's looking out over)
    const turned = smoothstep01(ent.wall.perchTurn);
    pitch = mix(Math.cos(ent.wall.angle) * 0.8, -0.45, turned);
    side = Math.sin(ent.wall.angle) * 0.8 * (1 - turned);
    // (going round a corner it stands out from the wall, to see round it with him)
    side *= 1 - CORNER_OPEN * ent.wall.cornering;
  } else if (ent.state === 'wallrun' && Math.abs(ent.wallRun.dy) > 0.7) {
    pitch = 0.8 * Math.sign(ent.wallRun.dy);
  } else if (perch.on) {
    pitch = -0.45; // (perched on a roof's edge: down over it at the street, as he's looking)
  }
  // (nearing the top it levels out ahead of him, to be up there looking over the roof as he comes over)
  if (pitch > 0) pitch *= smoothstep01((ent.wall.top - p.y - 1.4) / (VIEW_OVER + Math.max(0, v.y) * VIEW_OVER_TIME));
  easeView(ent, 'cameraPitch', pitch, dt);
  easeView(ent, 'cameraSide', side, dt, VIEW_ROUND);
  easeView(ent, 'cameraRoom', side ? roomBehind(controllers, ent, Math.sign(side)) : 1, dt);
  // (on a wall, the camera stands further back from him: see WALL_CAM_FARTHER in cameras.js)
  easeView(ent, 'cameraFar', ent.state === 'wall' ? 1 : 0, dt);
  // (and there, and for a moment after, it takes its time coming round after him: see cameras.js)
  ent.cameraSoft = ent.state === 'wall' || ent.state === 'wallrun' ? Math.min(1, ent.cameraSoft + dt / 0.5) : Math.max(0, ent.cameraSoft - dt / CAMERA_SOFT_TIME);
  if (ent.state !== 'wall') { ent.cameraLead = 0; ent.wall.round.on = false; ent.wall.lag = ent.wall.lagSpeed = 0; }
  // For the swing cam. How high he is above the street (the camera never goes below it). On the web it stays low
  // behind him, and up the far side looks up with him towards the sky ahead (swingLookUp 0 .. 1: how far up the far
  // side he is), the way your head follows your body up at the end of a swing. Let go, it rises above him and looks
  // down, ready for the next swing (swingRise 1), and sinks back as he falls into it (0). And whether he's still on
  // his way up off the ground (zips, jumps: the camera keeps low, looking up past him at where the webs will go) or
  // has started swinging
  ent.altitude = p.y - controllers.getGroundHeight(p.x, p.z, 'person');
  if (ent.state === 'ground') ent.launching = true;
  if (ent.state === 'swing' && web.phase === 'attached') {
    ent.launching = false;
    ent.swingCam = 'swing';
    const dir = travelDirection(ent);
    // (the pivot ahead of him: on the way down; behind him: on the way up the far side)
    const ahead = (web.pivot.x - p.x) * dir.x + (web.pivot.z - p.z) * dir.z;
    ent.swingLookUp = Math.max(0, Math.min(1, -ahead / Math.max(4, web.length * 0.6)));
    ent.swingRise = 0;
    ent.swingOnWeb = true;
  } else if (ent.state === 'air' || ent.state === 'swing') {
    ent.swingOnWeb = false;
    // (a dive keeps it up high, looking down past him at where he's headed)
    ent.swingCam = ent.launching && !ent.diving ? 'launch' : 'swing';
    ent.swingRise = ent.diving ? 1 : ent.gliding ? 0.6 : Math.max(0, Math.min(1, 0.5 + v.y / 10));
    ent.swingLookUp = 0;
  } else {
    ent.swingCam = 'off';
    ent.swingOnWeb = false;
  }

  // Never below the street (tunnels, piers or a teleport onto a roof edge)
  const floor = controllers.getGroundHeight(p.x, p.z, 'person');
  if (p.y < floor) {
    p.y = floor;
    if (ent.state === 'air') { ent.state = 'ground'; v.y = 0; }
  }

  // Put somewhere else in this frame, further than his speed took him (up over a parapet, onto a ledge, round a corner of a
  // wall): how far, for the figure and the camera to follow smoothly. (A web takes him along with it: that's no jump)
  if (!swungBefore && ent.state !== 'swing' && ent.state !== 'whip') {
    _went.subVectors(p, _before);
    joltFrom(_jump, _went, _paceBefore, dt);
    joltFrom(_paceBefore, _went, v, dt);
    if (_paceBefore.lengthSq() < _jump.lengthSq()) _jump.copy(_paceBefore);
    if (_jump.lengthSq() > JOLT * JOLT) {
      ent.jolt.add(_jump);
      ent.cameraJolt.add(_jump);
    }
  }

  ent.pushed = ent.state === 'ground' || ent.state === 'wall' || ent.state === 'wallrun' ? Infinity : ent.pushed + dt;
  if (ent.pushed <= PUSH_OFF) ent.pushLag = Math.max(0, p.y - ent.pushFrom) * ent.pushDip * Math.min(1, HERO_MOVES.body.weight);
  ent.pushBelow = jumpLag(ent);
  lookAhead(controllers, ent);
  const jolt = ent.second.jolt;
  feelLoad(ent, v.x - feltX + jolt.x, v.y - feltY + jolt.y, v.z - feltZ + jolt.z, dt);
  jolt.set(0, 0, 0);
  ent.speed = ent.state === 'wallrun' ? ent.wallRun.speed
    : Math.hypot(v.x, v.z, ent.state === 'swing' || ent.state === 'whip' || ent.state === 'air' ? v.y * 0.5 : 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Animation: joint angles per state (eased), the body's orientation and pelvis placement, then the skinned body is
// posed by forward kinematics (PersonRig.poseFK). Angles are {x, y, z} Euler radians with the limbs hanging
// straight down at zero: negative x swings a limb forward, positive x bends a knee back (and negative an elbow
// forward), positive z raises the left arm sideways (negative the right).
// ---------------------------------------------------------------------------------------------------------------

function setPose(t, name, x, y, z) {
  const j = t[name];
  j.x = x; j.y = y; j.z = z;
}

// Crawling a wall, chest to it: a stride that goes from one key pose to its own mirror image and back, so diagonal
// limbs move together (the pose is the end of the stride with his left hand and right foot furthest on). Climbing,
// and going sideways, it's poses.crawlUp, the long alternating reach of a climb; head first down the wall it's
// poses.crawlDown, wary and splayed (shorter reaches, arms wide, knees out like a spider). He goes from the one to
// the other as his body turns over to head down (see crawlDownShare). Each hand comes a little off the wall as it
// travels on to its next hold
function crawlPose(t, ent) {
  const C = HERO_MOVES.crawl, P = HERO_MOVES.poses;
  const c = Math.sin(ent.climbPhase), k = Math.cos(ent.climbPhase);
  const down = crawlDownShare(ent.wall.angle), left = 0.5 + 0.5 * c;
  addPose(t, P.crawlUp, (1 - down) * left, 1);
  addPose(t, P.crawlUp, (1 - down) * (1 - left), -1);
  addPose(t, P.crawlDown, down * left, 1);
  addPose(t, P.crawlDown, down * (1 - left), -1);
  // (the hand and the foot that are travelling on, a diagonal pair, come off the wall: the arm swung back from it at
  // the shoulder, the thigh at the hip)
  const lift = mix(C.lift, C.liftDown, down);
  t.shL.x -= Math.max(0, k) * lift;
  t.shR.x -= Math.max(0, -k) * lift;
  t.hipR.x += Math.max(0, k) * C.footLift;
  t.hipL.x += Math.max(0, -k) * C.footLift;
}
// How much of the head-first-down crawl he's in (0 .. 1), by how far his body has turned from head up (`angle`,
// radians): none of it until he's past crawl.downFrom, all of it by crawl.downBy
function crawlDownShare(angle) {
  const C = HERO_MOVES.crawl;
  const turned = Math.abs(wrapAngle(angle));
  return smoothstep01((turned - C.downFrom) / Math.max(0.01, C.downBy - C.downFrom));
}

const TAU = Math.PI * 2;
function wrapAngle(a) {
  return a - Math.round(a / TAU) * TAU;
}
// A smooth bump: 1 at `x` = 0, falling to 0 at `half` either side
function bump(x, half) {
  return Math.abs(x) < half ? 0.5 + 0.5 * Math.cos(x * Math.PI / half) : 0;
}

// On foot: standing, walking (his first steps, or the stick barely pushed) and running, by his pace, `lean`ing into it.
// Where his feet go, and his hips over them, is his stride's (hero-stride.js): his legs are bent here to reach there, and
// once he's posed, each foot is put exactly where it belongs on the floor (placeStride). His arms swing against his legs:
// loosely walking; running, elbows bent square and pumping, the chest turning against the hips
const _step = {}, _leg = {}, _stepWas = {};
function gaitPose(t, ent, speed, lean, standing = true) {
  const G = HERO_MOVES.gait, S = strideOf(ent, speed), run = S.run;
  const move = Math.min(1, speed / 1.2);
  const walk = move * (1 - run);
  const stride = 0.8 + 0.2 * Math.min(1, speed / 13) + 0.12 * smoothstep01((speed - 12) / 7);
  const c = given(ent), bent = ent.body && ent.body.idle <= 0.25 ? 0 : c; // (his legs' own giving is laid on after, at once: see layForces)
  const turn = armsAt(S, ent.runPhase), s = Math.sin(turn - 0.12);
  // He leans from the ground up, as a runner does: most of the lean tips the whole figure about his hips (see
  // bodyOrientation), with the legs swung back under him by as much, and only a little of it bends his back
  const tip = lean + G.walkLean * walk + G.runLean * stride * mix(0.3, 1, S.fast) * run;
  const pitch = ent.gaitPitch = tip * 0.75;
  const hips = hipsAt(S, G, ent.runPhase);
  if (ent.stride) ent.stride.hips = hips;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 'L' : 'R';
    const sign = i === 0 ? 1 : -1;
    footAt(S, G, strideAt(ent.runPhase, i), hips, _step);
    reach(_step.z, _step.y - hips, _leg);
    setPose(t, `hip${side}`, -_leg.thigh - bent * 1.1 - pitch, 0, sign * 0.04 * (1 - move));
    setPose(t, `kn${side}`, _leg.knee + bent * 1.9, 0, 0);
    setPose(t, `ft${side}`, _step.pitch + _leg.thigh - _leg.knee, 0, 0);
    // (each arm swings against its own leg, a moment behind it: less at a stroll; and jogging it's held back by his side,
    // only driving up in front of him as he sprints)
    const sa = Math.sin(turn + i * Math.PI - 0.15);
    const arm = G.walkArms * mix(0.6, 1, smoothstep01(speed / 2.6)) * sa * walk + (G.runArms * 0.93 * mix(0.55, 1, S.fast) * sa + mix(0.36, -0.15, S.fast)) * run;
    // (they go straight forward and back, never across him. Jogging they hang lower from the shoulder than when he runs, near his
    // ribs, as far out all the way through)
    setPose(t, `sh${side}`, arm - c * 0.6, 0, sign * (0.12 + mix(G.jogArmsOut, G.runArmsOut, S.fast) * run + c * 0.5));
    setPose(t, `el${side}`, -0.2 - (0.22 - 0.13 * sa) * walk - (G.runElbow * mix(0.95, 1, S.fast) - mix(0.1, 0.35, S.fast) * sa) * run, 0, 0);
  }
  // (and round a turn his chest goes ahead of his hips, and his eyes ahead of both)
  const look = ent.stride ? ent.stride.look * move : 0;
  const twist = (0.06 * walk + G.runTwist * mix(0.5, 1, S.fast) * run) * s + look * 0.35;
  // (jogging, his chest dips a little as each foot takes his weight)
  const dip = 0.035 * run * (1 - S.fast) * Math.cos(Math.PI * 4 * (strideAt(ent.runPhase, 0) - 0.17));
  // (and he looks where he's going: his chest a little forward over his feet at any pace, his eyes a little down the road)
  const over = 0.05 * walk + 0.1 * run * (1 - S.fast);
  setPose(t, 'spine', tip - pitch + over + dip + c * 0.5, twist, 0);
  // His head stays level and facing ahead while his chest twists under it. Turning the head back by the twist isn't
  // enough: the chest twists about his leaning spine and the head would turn back about its own, tipped-back axis,
  // and the difference between those two axes comes out as the head rocking from side to side with every step. So
  // the neck undoes the chest's twist exactly (about the chest's own axis) and then nods: that turn-then-nod, written
  // as the nod-turn-tilt angles the joints take
  // (jogging it isn't held as still: it nods a moment after each foot takes his weight, tips a little over the one he's on,
  // and wanders a little from stride to stride; and he looks further down)
  const loose = run * (1 - S.fast), at = strideAt(ent.runPhase, 0) * Math.PI * 2, drift = ent.runPhase;
  const bob = loose * (0.1 + 0.05 * Math.cos(2 * at - 3.5) + 0.02 * Math.sin(drift * 0.23));
  const headTip = loose * (-0.045 * Math.cos(at - 1.3) + 0.015 * Math.sin(drift * 0.31)), glance = loose * (0.03 * Math.cos(at - 2) + 0.03 * Math.sin(drift * 0.17));
  const nod = 0.08 * move + bob - dip - over * 0.6 - mix(0.1, 0.22, S.fast) * run - c * 0.3 - pitch * 0.5;
  const sb = Math.sin(look - twist + glance), cb = Math.cos(look - twist + glance), sa = Math.sin(nod), ca = Math.cos(nod);
  setPose(t, 'neck', Math.atan2(sa, cb * ca), Math.asin(sb * ca), Math.atan2(-sb * sa, cb) + headTip);
  // Standing (poses.stand, shaped in the moves editor). It's laid over the cycle as the difference between the pose
  // and what the cycle on its own leaves him at a standstill (gaitRest), weighted by how still he is: so at a
  // standstill he's exactly in the pose, it fades out over his first steps as the walk fades in, and a crouch takes
  // over from it. His sway (the lean he's given, about STAND_LEAN) and his breathing go on on top
  const idle = standing ? (1 - move) * (1 - c) : 0;
  if (idle > 0) {
    const stand = HERO_MOVES.poses.stand, rest = gaitRest();
    for (const name of JOINTS) {
      const j = t[name], a = stand[name], r = rest[name];
      j.x += (a[0] - r.x) * idle; j.y += (a[1] - r.y) * idle; j.z += (a[2] - r.z) * idle;
    }
    const breath = Math.sin(performance.now() * 0.0022);
    t.elL.x -= 0.03 * breath * idle; t.elR.x -= 0.03 * breath * idle;
    t.spine.x -= 0.015 * breath * idle;
  }
  // (and once he's stopped, what he does standing about takes over from the stand. He's posed upright in it: what tips him is in it already)
  const about = standing && ent.still ? ent.still.share * (1 - c) : 0;
  if (about > 0) {
    idleJoints(ent.still.now, _idlePose);
    for (const name in _idlePose) { const j = t[name], a = _idlePose[name]; j.x += (a.x - j.x) * about; j.y += (a.y - j.y) * about; j.z += (a.z - j.z) * about; }
    ent.gaitPitch *= 1 - about;
  }
  // How much he bobs up and down running on a wall (see plantFeet; on the ground his stride says how high his hips are): none
  // of it glides him level, all of it follows his feet exactly
  ent.footBob = 1 - move + G.walkBounce * walk + G.runBounce * run;
  ent.gaitShare = move;
}
// His joints out of hero-idle.js's numbers
const _idlePose = Object.fromEntries(IDLE_JOINTS.map(([name]) => [name, { x: 0, y: 0, z: 0 }]));
const _idleWas = Object.fromEntries(IDLE_JOINTS.map(([name]) => [name, { x: 0, y: 0, z: 0 }])), _idleBefore = new Float64Array(IDLE_CHANNELS);
function idleJoints(from, out) {
  for (const [name, at, count] of IDLE_JOINTS) { const j = out[name]; j.x = from[at]; if (count > 1) { j.y = from[at + 1]; j.z = from[at + 2]; } }
  return out;
}
// Nothing else to do: stopped, on his feet, no web in hand. (Landed to a stop, once he may move his feet)
function standsAbout(ent) {
  return standsStill(ent) && !(ent.settle.time >= 0 && ent.settle.time < SETTLE_HOLD) && ent.web.phase === 'none' && ent.sling.phase === 'none' && !zipping(ent) && ent.crouch < 0.05;
}
// Its own movement is gone along with, not followed a beat behind (as with his stride): what's eased is only how he gets into it, and
// from one of them to the next
function goAlongIdle(ent, along) {
  const I = ent.still, w = ent.state === 'ground' ? I.share * (1 - along) : 0;
  if (w <= 0) return;
  for (let n = 0; n < IDLE_CHANNELS; n++) _idleBefore[n] = I.now[n] - I.moved[n];
  idleJoints(I.now, _idlePose); idleJoints(_idleBefore, _idleWas);
  for (const name in _idlePose) {
    const cur = ent.pose[name], now = _idlePose[name], was = _idleWas[name];
    if (name === 'shL' || name === 'shR') {
      quatOfAngles(_qArmAim, was).invert().premultiply(quatOfAngles(_qArmPose, now));
      anglesOfQuat(cur, _qArmNow.identity().slerp(_qArmAim, w).multiply(quatOfAngles(_qArmPose, cur)));
    } else { cur.x += (now.x - was.x) * w; cur.y += (now.y - was.y) * w; cur.z += (now.z - was.z) * w; }
  }
}
// What the walk and run cycle on its own (without poses.stand) leaves him at a standstill, uncrouched, at his usual
// lean: the pose the stand is laid over (see gaitPose). Worked out once: at no pace none of the gait's numbers
// count, so nothing the editor changes moves it
const STAND_LEAN = 0.06;
let _gaitRest = null;
function gaitRest() {
  if (!_gaitRest) {
    _gaitRest = {};
    for (const name of JOINTS) _gaitRest[name] = { x: 0, y: 0, z: 0 };
    gaitPose(_gaitRest, { crouch: 0, runPhase: 0 }, 0, STAND_LEAN, false);
  }
  return _gaitRest;
}

// Everything about how he moves that can be shaped by eye (in pose-editor.html, which runs this file's own animation
// code): his key poses, the numbers of his walk and run, how far the whole figure tips in some of them, and the feel
// of the motion. setHeroMoves() takes a saved set.
// Poses are { joint: [x, y, z] } in radians (see the top of this section for what the angles mean), written with his
// left as the leading side (the web hand, the side that reaches, the leg that leads): the game mirrors them for the
// other. Joints a pose leaves out are left as they are (at rest, or as the pose under it has them).
const HERO_MOVES = {
  poses: {
    // Standing still: not to attention but ready, feet a little apart with his weight a little more on his right
    // leg, knees soft, back a little arched, arms hanging close to his sides, a touch behind him, with the elbows a
    // little bent. (He fades out of it over his first steps, and sways and breathes on top of it: see gaitPose)
    stand: { spine: [-0.0873, 0, 0.03], neck: [0.2443, 0, 0.0349], shL: [0.1771, -0.1028, 0.193], elL: [-0.3665, 0, 0], shR: [0.0698, 0, -0.2269], elR: [-0.2269, 0, 0],
      hipL: [-0.145, 0, 0.0524], knL: [0.25, 0, 0], ftL: [-0.1, 0, 0], hipR: [-0.065, 0, -0.0698], knR: [0.11, 0, 0], ftR: [0, 0, 0] },
    // As he sets up a slingshot, the webs just stuck and not yet drawn: both arms held out ahead to them. (The arms
    // and head are as he holds them for webs stuck level with his shoulders, here and in slingBrace: the game raises
    // or lowers them to where the webs really are)
    crouch: { spine: [-0.0524, -0.0873, 0], neck: [-0.087, 0, 0], shL: [-1.0821, 0, 0.25], elL: [-0.1, 0, 0], shR: [-1.658, 0, -0.25], elR: [-0.1, 0, 0],
      hipL: [-0.5411, 0.5061, 0.2618], knL: [0.2967, 0, 0], ftL: [0.0524, 0, 0], hipR: [-0.4538, -0.0698, -0.1745], knR: [0.5061, 0, 0], ftR: [-0.192, 0, 0] },
    // Perched on a roof's edge: hunched right over, both arms straight down between his knees, fingertips on the
    // roof just ahead of his feet, head lifted to look down over the edge
    perch: { spine: [0.576, 0.0175, 0.2443], neck: [-0.3665, -0.4014, -0.2269], shL: [-0.3316, -0.4887, 0.5411], elL: [-1.501, 0, 0], shR: [-1.0996, 0, 0.15], elR: [-0.1396, 0, 0],
      hipL: [-2.618, 0, 0.45], knL: [2.2689, 0, 0], ftL: [-0.5061, 0, 0], hipR: [-2.5307, 0, -0.45], knR: [2.3, 0, 0], ftR: [-0.6458, 0, 0], lean: [-0.4014, 0, 0] },
    // Leaning back against a drawn slingshot: sat back with his feet braced out ahead, back a little rounded
    slingBrace: { spine: [0.1222, 0, 0], neck: [0.7854, 0.3665, 0], shL: [2.4947, -0.2301, 1.0962], elL: [-1.5533, 0, 0], shR: [0.1047, -0.6632, -1.6755], elR: [-1.9024, 0, 0],
      hipL: [-0.9076, 0, 0.32], knL: [1.45, 0, 0], ftL: [0.2967, 0, 0],
      hipR: [-0.925, 0, -0.32], knR: [1.45, 0, 0], ftR: [0.2967, 0, 0] },
    // Held back by the webs he stuck to the floor as he landed: a deep lunge, sliding, chest down over the front
    // knee, both arms thrown straight back to the webs, head up
    brake: { spine: [-0.0524, 0, 0], neck: [0.7854, 0.4014, 0.1396], shL: [1.05, 0, 0.3], elL: [-0.08, 0, 0], shR: [1.05, 0, -0.3], elR: [-0.08, 0, 0],
      hipL: [-1.55, 0, 0.18], knL: [1.75, 0, 0], ftL: [-0.2, 0, 0], hipR: [0.35, 0, -0.12], knR: [0.95, 0, 0], ftR: [0.75, 0, 0] },
    // Landing at speed and running on: side on to the way he's going (here his right side first), skidding on both feet,
    // the front leg reaching ahead and the back one bent under him, his left hand back along the web to the floor, the
    // other out ahead of him for balance and his eyes on where he's going
    brakeRun: { spine: [0.3, -0.12, 0.12], neck: [0.1396, -0.75, 0], shL: [-0.2094, 0, 1.5882], elL: [-0.12, 0, 0], shR: [-0.614, 0.3167, -1.0186], elR: [-1.0647, 0, 0],
      hipL: [-1.18, 0.3, 0.38], knL: [1.58, 0, 0], ftL: [-0.3, 0, -0.1], hipR: [-0.5, -0.1, -0.7], knR: [0.3, 0, 0], ftR: [0.1, 0, 0.1], lean: [0.1745, 0.5585, 0] },
    // A hard landing: down on his right knee and right fist, the left foot planted with its knee up, the left arm
    // thrown back and up, head lifting to look ahead
    heroLanding: { spine: [0.65, 0, 0], neck: [-0.95, 0, 0], shR: [-1.2, 0, 0.1], elR: [-0.05, 0, 0], shL: [1.1, 0, 0.6], elL: [-0.25, 0, 0],
      hipL: [-2.0, 0, 0.4], knL: [2.05, 0, 0], ftL: [-0.4363, 0, 0], hipR: [-0.55, 0, -0.15], knR: [1.6755, 0, 0], ftR: [0.9, 0, 0] },
    // On a web, the usual way: legs together, trailing a little behind him down the arc (and that shoulder hitched
    // up, his chest turned a little towards it, as in all of these)...
    swingPumpDown: { spine: [0.3316, -0.4712, 0.0698], neck: [-0.3665, 0.3316, 0.4189], shL: [0, 0, 3.1416], elL: [-0.06, 0, 0], shR: [0.5585, 0, -0.7156], elR: [-0.4887, 0, 0],
      hipL: [0.9599, 0.5061, 0.2793], knL: [0.9076, 0, 0], ftL: [0.55, 0, 0], hipR: [0.8029, -0.384, -0.06], knR: [0.6981, 0, 0], ftR: [0.55, 0, 0] },
    // ...then kicked forward from the bottom and held out ahead up the far side, the free arm reaching on
    swingPumpUp: { spine: [-0.1047, 0.4538, 0.16], neck: [0.6807, -0.6807, 0.4014], shL: [0.1396, 0.4363, 3.002], elL: [0, 0, 0], shR: [-0.6109, 0.1396, -0.7854], elR: [-0.6109, 0, 0],
      hipL: [-1.8151, 0, -0.2094], knL: [0.12, 0, 0], ftL: [0.55, 0, 0], hipR: [-1.6232, 0, -0.4014], knR: [0.6283, 0, 0], ftR: [0.55, 0, 0] },
    // The other ways he rides a web are pairs too, each posed from pictures of him swinging. In all of them the web
    // arm starts on the stick point (see aimWebArms) and only then goes where the pose has it.
    // Crouched on the web: down the arc his knees come up and apart under him, the web arm still up the web (its
    // angles written as raised through the front, so that it comes down in front of him, not out through his side)...
    swingTuckDown: { spine: [0.2443, -0.3, 0.07], neck: [-0.6458, 0.3316, 0.2793], shL: [-3.4907, -1.5708, 0.1571], elL: [-0.2094, 0, 0], shR: [0.35, -0.3, -0.9], elR: [-0.4, 0, 0],
      hipL: [-1.9024, 0.2, 0.9774], knL: [1.8, 0, 0], ftL: [0.6, 0, 0], hipR: [-2.1642, -0.2, -0.8203], knR: [2.1642, 0, 0], ftR: [0.6, 0, 0] },
    // ...then he draws the web down in front of him, his fist at his hips, and sits in a spider's crouch beside its
    // line: knees high and wide, the free arm flung out to the side and back with the hand open, looking down
    swingTuckUp: { spine: [0.5411, -0.2967, -0.3], neck: [-0.0698, 0.192, 0.2443], shL: [-0.5934, -1.2566, 0.4363], elL: [-0.1396, 0, 0], shR: [1.309, -0.0524, -1.0647], elR: [-0.5934, 0, 0],
      hipL: [-2.1817, 0.3, 1.5708], knL: [2.3, 0, 0], ftL: [0.6, 0, 0], hipR: [-1.7104, -0.4014, -0.384], knR: [2.618, 0, 0], ftR: [-0.1047, 0, 0] },
    // A stride: down the arc mid-step, the web-side knee forward and the other leg trailing, the free arm hanging
    // back...
    swingStrideDown: { spine: [0.4363, 0.8727, 0.0349], neck: [-1.2043, 0.7156, 0.1396], shL: [0.0175, 0, 2.95], elL: [-0.06, 0, 0], shR: [-0.1745, 0.3491, -1.2915], elR: [-0.5236, 0, 0],
      hipL: [1.3963, 0, 0.4887], knL: [1.3439, 0, 0], ftL: [0.5, 0, 0], hipR: [0.5236, 0, 0.384], knR: [1.4835, 0, 0], ftR: [0.8, 0, 0] },
    // ...then the far leg kicks through high ahead of him, the web-side one under it, his back arched and his chest
    // turned to the web, the free arm still trailing down behind
    swingStrideUp: { spine: [-0.2, -0.6283, 0.12], neck: [0.5585, 0.2793, 0.05], shL: [-0.2, 0, 2.95], elL: [-0.06, 0, 0], shR: [0.5585, 0, -0.8901], elR: [-0.25, 0, 0],
      hipL: [-2.0071, 0.1396, -0.2793], knL: [0.9599, 0, 0], ftL: [0.5, 0, 0], hipR: [-0.4538, -0.3142, -0.25], knR: [1.2217, 0, 0], ftR: [0.1396, 0, 0] },
    // Both hands on the web (the second comes up to it once he's hanging): down the arc a long arched line, chest
    // out, legs trailing, one straight and one bent at the knee...
    swingLayoutDown: { spine: [0.0873, 0.2443, 0.1222], neck: [-0.4538, -0.3316, -0.192], shL: [-3.0892, -1.0996, -0.0349], elL: [-0.384, 0, 0], shR: [-0.4712, 1.5708, -2.6529], elR: [-0.6458, 0, 0],
      hipL: [0.7679, 0.6109, -0.1571], knL: [0.9599, 0, 0], ftL: [0.8, 0, 0], hipR: [0.6458, 0.2269, -0.5061], knR: [1.3963, 0, 0], ftR: [0.8, 0, 0] },
    // ...then one knee comes up high and out to the side, the other leg hanging straight under him, looking down
    swingLayoutUp: { spine: [-0.0698, 0.25, 0.1], neck: [0.35, -0.2, 0], shL: [-3.2987, -0.2443, -0.1745], elL: [-0.4887, 0, 0], shR: [-0.3142, 1.5708, -3.1416], elR: [-0.2094, 0, 0],
      hipL: [-1.5184, 0.2793, -0.0524], knL: [0, 0, 0], ftL: [-0.2, 0, 0], hipR: [-1.5882, 0, -0.2094], knR: [0.6632, 0, 0], ftR: [0.3, 0, 0] },
// Turned hard on a web (round a corner), here to his left: hips and legs flung out long away from the pull, one knee a
    // little bent, the free arm out wide for balance. (His back's curve up to the web comes on top: see turnBend)
    swingTurn: { spine: [-0.12, 0.2, 0.05], neck: [-0.15, 0.35, 0.1], shL: [0, 0, 2.9], elL: [-0.05, 0, 0], shR: [0.35, 0, -1.25], elR: [-0.35, 0, 0],
      hipL: [-0.42, 0, 0.02], knL: [0.75, 0, 0], ftL: [0.75, 0, 0], hipR: [0.06, 0, -0.06], knR: [0.18, 0, 0], ftR: [0.8, 0, 0] },
    // A second web from his free hand (here his left) to turn into a street, while the first still holds him: he points, chest
    // turning after it, knees gathering...
    redirectAim: { spine: [0.05, 0.35, 0.05], neck: [-0.15, 0.45, 0], shL: [-0.3, 0, 1.75], elL: [-0.08, 0, 0], shR: [0, 0, -2.95], elR: [-0.08, 0, 0],
      hipL: [-0.95, 0, 0.2], knL: [1.35, 0, 0], ftL: [0.6, 0, 0], hipR: [-0.35, 0, -0.12], knR: [1.15, 0, 0], ftR: [0.65, 0, 0] },
    // ...between two tight webs, arms a wide V, legs left behind going the old way, one knee up...
    redirectBoth: { spine: [-0.22, 0.4, 0.1], neck: [-0.1, 0.35, 0], shL: [-0.15, 0, 2.25], elL: [-0.06, 0, 0], shR: [0.1, 0, -2.45], elR: [-0.1, 0, 0],
      hipL: [-1.55, 0.1, 0.05], knL: [1.9, 0, 0], ftL: [0.6, 0, 0], hipR: [0.35, 0, -0.5], knR: [0.5, 0, 0], ftR: [0.75, 0, 0] },
    // ...and the first let go: long off the new one, that arm flung wide behind, legs whipping round after him
    redirectSweep: { spine: [-0.12, 0.3, 0.22], neck: [-0.2, 0.3, -0.1], shL: [0, 0, 3.0], elL: [-0.05, 0, 0], shR: [0.65, 0, -1.35], elR: [-0.3, 0, 0],
      hipL: [-0.75, 0, -0.2], knL: [0.95, 0, 0], ftL: [0.7, 0, 0], hipR: [0.15, 0, -0.35], knR: [0.7, 0, 0], ftR: [0.75, 0, 0] },
    // ...or, now and then, he spins once round it: drawn in tight about it, the free arm across his chest, one foot at the other knee...
    redirectWhirl: { spine: [0.05, 0, 0], neck: [-0.25, 0.2, 0], shL: [0, 0, 3.05], elL: [-0.05, 0, 0], shR: [-0.75, 0.6, -0.1], elR: [-1.9, 0, 0],
      hipL: [-1.35, 0.2, 0.25], knL: [2.2, 0, 0], ftL: [0.8, 0, 0], hipR: [0.05, 0, 0], knR: [0.12, 0, 0], ftR: [0.85, 0, 0] },
    // ...and throws himself open to stop it
    redirectOpen: { spine: [-0.25, 0.2, 0.05], neck: [-0.15, 0.1, 0], shL: [0, 0, 2.95], elL: [-0.05, 0, 0], shR: [0.2, 0, -1.65], elR: [-0.25, 0, 0],
      hipL: [-1.35, 0, 0.35], knL: [1.55, 0, 0], ftL: [0.6, 0, 0], hipR: [0.35, 0, -0.3], knR: [0.6, 0, 0], ftR: [0.75, 0, 0] },
    // A tug on a web to the side (here from his left hand; he points at it as for a turn, redirectAim): that hand hauled in to his ribs,
    // crunched over towards it, knees up and tucked after it...
    sideYank: { spine: [0.35, 0.3, 0.42], neck: [-0.35, 0.1, -0.3], shL: [0.35, 0, 0.55], elL: [-1.95, 0, 0], shR: [0, 0, -2.9], elR: [-0.1, 0, 0],
      hipL: [-1.75, 0, 0.55], knL: [2.0, 0, 0], ftL: [0.6, 0, 0], hipR: [-1.45, 0, 0.1], knR: [2.05, 0, 0], ftR: [0.65, 0, 0] },
    // ...and past it, opened out, that arm flung wide as the web snaps off
    sideYankOut: { spine: [-0.15, 0.1, 0.1], neck: [-0.15, -0.15, 0], shL: [0.3, 0, 1.45], elL: [-0.2, 0, 0], shR: [0, 0, -2.95], elR: [-0.06, 0, 0],
      hipL: [-0.5, 0, 0.35], knL: [0.9, 0, 0], ftL: [0.7, 0, 0], hipR: [0.2, 0, -0.2], knR: [0.8, 0, 0], ftR: [0.75, 0, 0] },
    // Hauling himself up over something: both arms thrown up ahead...
    pullOverAim: { spine: [-0.2, 0.1, 0], neck: [-0.3, 0, 0], shL: [-2.7, 0, 0.35], elL: [-0.08, 0, 0], shR: [-2.8, 0, -0.3], elR: [-0.1, 0, 0],
      hipL: [-0.5, 0, 0.1], knL: [1.2, 0, 0], ftL: [0.65, 0, 0], hipR: [-0.2, 0, -0.1], knR: [1.1, 0, 0], ftR: [0.65, 0, 0] },
    // ...and hauled down past his hips, knees to his chest, over it like a hurdler
    pullOver: { spine: [0.6, 0.12, 0], neck: [-0.55, 0, 0], shL: [-0.15, 0, 0.45], elL: [-0.55, 0, 0], shR: [-0.35, 0, -0.4], elR: [-0.7, 0, 0],
      hipL: [-2.25, 0, 0.35], knL: [0.95, 0, 0], ftL: [0.2, 0, 0], hipR: [-1.9, 0, -0.7], knR: [2.3, 0, 0], ftR: [0.5, 0, 0] },
    // Zipping up his own web, when it has to come in for the swing to clear the street (see surgeUp), here for a web thrown from his
    // left. (swingSurgeHaul, Hip and Fly were a second pull, with the other hand: nothing goes through them now, but they're kept, as
    // shaped.) He catches it, long under it by that hand...
    swingSurgeCaught: { spine: [-0.12, -0.22, 0.12], neck: [-0.4, 0.14, -0.06], shL: [-3.2027, 0.2979, 0.6435], elL: [-0.08, 0, 0], shR: [-0.0221, -0.8633, -0.5557], elR: [-0.35, 0, 0],
      hipL: [-1.9749, -0.179, 0.4174], knL: [1.4089, 0, 0], ftL: [0.7, 0, 0], hipR: [-0.9375, 0.0179, -0.263], knR: [1.25, 0, 0], ftR: [0.65, 0, 0], lean: [-0.2094, 0.5585, 0] },
    // ...lies back from it as his knees come up, that side's ahead...
    swingSurgeKnees: { spine: [0.1, -0.5236, 0.1], neck: [-0.45, 0.12, -0.05], shL: [-2.8928, -0.0778, 0.6831], elL: [-0.15, 0, 0], shR: [0.3253, -0.219, -0.6825], elR: [-0.7, 0, 0],
      hipL: [-2.5331, -0.3171, 0.5006], knL: [2.0135, 0, 0], ftL: [0.6, 0, 0], hipR: [-1.89, 0.1356, -0.6989], knR: [2.2251, 0, 0], ftR: [0.5, 0, 0], lean: [-0.4887, 0.5585, 0] },
    // ...that elbow folds, fist at his chin, and his legs change places and shoot out ahead of him, the other elbow drawn back...
    swingSurgeShoot: { spine: [0.4014, -0.4538, 0.08], neck: [0.2269, -0.0873, -0.04], shL: [-1.1326, -0.5857, 0.2522], elL: [-1.9199, 0, 0], shR: [0.6603, 0.2188, -0.4696], elR: [-0.8727, 0, 0],
      hipL: [-1.5828, 0.0075, -0.1638], knL: [0.25, 0, 0], ftL: [0.75, 0, 0], hipR: [-2.1462, 0.033, -0.1451], knR: [0.35, 0, 0], ftR: [0.6, 0, 0], lean: [-0.3, 0.3316, 0] },
    // ...his chest comes up past it, that fist driven down across him to the other hip, his chest turned after it and bent over it a
    // little, eyes still ahead; the other hand up by his ear, one leg still out ahead...
    swingSurgeSwap: { spine: [0.34, -0.45, 0.12], neck: [-0.72, 0.35, -0.08], shL: [-0.7, -0.95, -0.1], elL: [-0.8, 0, 0], shR: [-1.4297, 0.0364, -0.821], elR: [-2.05, 0, 0],
      hipL: [-0.65, 0, 0.1], knL: [0.55, 0, 0], ftL: [0.8, 0, 0], hipR: [-1.5, 0, -0.1], knR: [0.3, 0, 0], ftR: [0.6, 0, 0], lean: [-0.12, -0.0873, 0] },
    // ...which goes up with him as he unwinds, and catches it further up, and he's long under it again...
    swingSurgeAgain: { spine: [-0.1, 0.24, -0.1], neck: [-0.55, -0.12, 0.05], shL: [0, -0.35, 0.1], elL: [-0.6, 0, 0], shR: [-4.0233, 1.3524, 1.0774], elR: [-0.1, 0, 0],
      hipL: [0.2069, 0.0134, 0.0067], knL: [0.6, 0, 0], ftL: [0.85, 0, 0], hipR: [-1.15, 0, -0.1], knR: [0.85, 0, 0], ftR: [0.65, 0, 0], lean: [-0.04, -0.4887, 0] },
    // ...and that one yanks in its turn, fist at his shoulder, his legs folded up under him as they go by, that side's ahead...
    swingSurgeHaul: { spine: [0.22, 0.32, -0.08], neck: [-0.66, -0.22, 0.04], shL: [0.6, -0.1, 0.46], elL: [-1.5, 0, 0], shR: [-1.546, 1.0631, 0.085], elR: [-1.9, 0, 0],
      hipL: [0.42, 0, 0.08], knL: [1.85, 0, 0], ftL: [0.85, 0, 0], hipR: [-0.1906, -0.1474, -0.3613], knR: [2, 0, 0], ftR: [0.65, 0, 0], lean: [0.05, 0, 0] },
    // ...down across him to the other hip in its turn, chest turned and bent after it, the first cocked by his ear, his
    // legs changing places again and kicked out straight behind him...
    swingSurgeHip: { spine: [0.3316, 0.45, -0.12], neck: [-0.2269, 0.1222, 0.08], shL: [-1.35, -0.05, 0.4], elL: [-2.15, 0, 0], shR: [-0.7, 0.95, 0.1], elR: [-0.8, 0, 0],
      hipL: [0.04, 0, 0.1], knL: [0.35, 0, 0], ftL: [0.85, 0, 0], hipR: [0.6032, -0.0416, 0.0021], knR: [0.25, 0, 0], ftR: [0.8, 0, 0], lean: [0.14, 0, 0] },
    // ...and thrown up it: that arm punched up ahead of him where it'll catch it, the other coming away down his side, his back
    // arched between them and his heels flying up after him...
    swingSurgeFly: { spine: [-0.3, -0.2, 0.1], neck: [-0.6, 0.16, -0.06], shL: [-4.4478, -1.872, -1.4013], elL: [-0.576, 0, 0], shR: [0.05, 0.35, -0.1], elR: [-0.35, 0, 0],
      hipL: [-0.1076, 0.3509, 0.2427], knL: [1.2106, 0, 0], ftL: [0.85, 0, 0], hipR: [0.6807, 0, -0.12], knR: [0.75, 0, 0], ftR: [0.85, 0, 0], lean: [0.25, 0, 0] },
    // ...till it has it again, and he rides on long under it (his arms just as he began)
    swingSurgeRide: { spine: [-0.24, -0.22, 0.1], neck: [-0.55, 0.14, -0.06], shL: [-3.2027, 0.2979, 0.6435], elL: [-0.08, 0, 0], shR: [0.1832, -0.569, -0.4192], elR: [-0.35, 0, 0],
      hipL: [0.6174, -0.0824, 0.0655], knL: [0.95, 0, 0], ftL: [0.85, 0, 0], hipR: [0.8035, 0.1488, -0.1213], knR: [0.8072, 0, 0], ftR: [0.85, 0, 0], lean: [0.12, -0.4538, 0] },
    // Crawling a wall (see crawlPose): the end of a stride, left hand and right foot furthest on; the other end is
    // its mirror image. Both poses put his palms and his toes on the wall (0.3 m in front of his hips) with elbows,
    // knees and heels clear of it. Climbing and going sideways: a long reach above his head, the other hand low
    // with its elbow well bent, the knee under the reaching hand's far side drawn up high and out, the other leg long...
    crawlUp: { spine: [0.12, 0, 0.2269], neck: [-0.8727, 0, -0.2269], shL: [-1.3265, -1.3788, 1.5708], elL: [-0.2618, 0, 0], shR: [-0.5882, -0.2947, -1.202], elR: [-1.9722, 0, 0],
      hipL: [-1.2424, 0.9191, 0.8851], knL: [0.7505, 0, 0], ftL: [0.23, 0, 0], hipR: [-2.3116, 0.0352, -1.2237], knR: [2.4292, 0, 0], ftR: [-0.7737, 0, 0], lean: [0, 0.0175, 0] },
    // ...and head first down the wall: arms out wide and bent, knees out to the sides like a spider's, back rounded
    crawlDown: { spine: [0.12, 0, 0.2269], neck: [-0.8727, 0, -0.2269], shL: [-1.3265, -1.3788, 1.5708], elL: [-0.2618, 0, 0], shR: [-0.5882, -0.2947, -1.202], elR: [-1.9722, 0, 0],
      hipL: [-1.2424, 0.9191, 0.8851], knL: [0.7505, 0, 0], ftL: [0.23, 0, 0], hipR: [-2.3116, 0.0352, -1.2237], knR: [2.4292, 0, 0], ftR: [-0.7737, 0, 0], lean: [0, 0.0175, 0] },
    // Perched on a wall, his back to it, looking down at the street: his hips against it, knees wide, both feet and
    // one hand on it (his left; mirrored, the right), the other arm resting over its knee
    wallPerch: { spine: [0.3142, 0.2094, 0], neck: [-0.1222, -0.7679, 0], shL: [0.6974, 0.4256, 1.0222], elL: [-0.7046, 0, 0], shR: [-0.0569, -0.0047, -0.768], elR: [-0.6458, 0, 0],
      hipL: [-1.493, -0.3524, 0.9745], knL: [2.5164, 0, 0], ftL: [0.2765, 0, 0], hipR: [-0.862, -0.198, -0.5172], knR: [1.1868, 0, 0], ftR: [0.2765, 0, 0], lean: [0.1047, 0.0698, 0] },
    // Pulled along a wall by a web, head first: the two poses of a zip through the air (zip, zipPull below), fitted
    // to a wall. Reaching: a dive along it, the arm that fired thrown out ahead to the web with its hand at the
    // wall (his left; mirrored, the right), chest turned after it, the other arm folded, one knee tucked and both
    // legs kicked up behind him off the wall...
    wallZip: { spine: [0.1396, -0.4363, 0], neck: [-1.0297, 0.384, 0], shL: [-2.3017, -1.0981, 0.8135], elL: [-0.2899, 0, 0], shR: [-0.576, -0.2967, -1.0821], elR: [-1.7977, 0, 0],
      hipL: [-1.2114, 0.5881, 1.0443], knL: [1.1519, 0, 0], ftL: [0.6, 0, 0], hipR: [-0.4656, -0.7975, -0.6887], knR: [0.9, 0, 0], ftR: [0.6, 0, 0] },
    // ...then hauled through on it into a tuck, his hips out from the wall and his head tipped up off it (the pull's
    // tip and out settings): knees drawn up wide, feet under him at the wall, that arm hauled straight down past
    // his chest to the wall, the other flung out to the side
    wallZipPull: { spine: [0.8552, -0.35, -0.3491], neck: [-1.0647, -0.0175, 0.384], shL: [-1.0612, -0.0158, 0.3922], elL: [-0.0175, 0, 0], shR: [-0.6282, -0.013, -1.5591], elR: [-0.5411, 0, 0],
      hipL: [-1.7039, -0.0952, 0.7727], knL: [2.3623, 0, 0], ftL: [0.562, 0, 0], hipR: [-1.4169, -0.0908, -0.9496], knR: [2.0549, 0, 0], ftR: [0.7015, 0, 0] },
    // Between webs. Reaching forward & up for the next one, a knee driven up
    airReach: { spine: [0.2967, -0.5934, 0.192], neck: [0.0698, 0.2269, 0.1222], shL: [-0.4363, -0.8378, 1.1519], elL: [-0.8727, 0, 0], shR: [0.3491, -0.1745, -0.8901], elR: [-1.1519, 0, 0],
      hipL: [-0.7156, 0.2793, 0.3316], knL: [1.3265, 0, 0], ftL: [0.4, 0, 0], hipR: [0.2618, -0.2094, -0.4189], knR: [0.5585, 0, 0], ftR: [0.5, 0, 0] },
    // The float at the top of an arc: chest open, arms wide and a little back, one knee high, the other leg folded under
    airFloat: { spine: [0.1745, 0.12, 0], neck: [0.1, 0, 0], shL: [0.4887, 0.2618, 1.2217], elL: [-0.6283, 0, 0], shR: [0.35, 0, -1.05], elR: [-0.75, 0, 0],
      hipL: [-0.6283, 0.0698, 0.4887], knL: [1.0123, 0, 0], ftL: [0.6, 0, 0], hipR: [-1.693, 0, -0.3316], knR: [1.5882, 0, 0], ftR: [0.6, 0, 0] },
    // An arrow: arched, both arms swept back in a V, legs trailing together, one knee a little bent
    airArrow: { spine: [-0.3, 0, 0], neck: [-0.3, 0, 0], shL: [0.9, 0, 0.45], elL: [-0.1, 0, 0], shR: [0.9, 0, -0.45], elR: [-0.1, 0, 0],
      hipL: [0.25, 0, 0.05], knL: [0.5, 0, 0], ftL: [0.7, 0, 0], hipR: [0.1, 0, -0.05], knR: [0.95, 0, 0], ftR: [0.7, 0, 0] },
    // Falling: the classic spread
    airSpread: { spine: [-0.1, 0, 0], neck: [0.35, 0, 0], shL: [-0.35, 0, 1.35], elL: [-0.5, 0, 0], shR: [-0.35, 0, -1.35], elR: [-0.5, 0, 0],
      hipL: [0.3665, 0, 0.3], knL: [1.7453, 0, 0], ftL: [0.4, 0, 0], hipR: [0.2, 0, -0.3], knR: [1.2, 0, 0], ftR: [0.4, 0, 0] },
    // About to come down (see meetWhatsComing): legs reaching for the ground under him, knees soft, the left a little
    // ahead, arms out for balance, eyes on where he'll land
    airLand: { spine: [0.14, 0.08, 0], neck: [0.12, 0, 0], shL: [-0.35, 0, 1.15], elL: [-0.55, 0, 0], shR: [0.15, 0, -1.25], elR: [-0.5, 0, 0],
      hipL: [-0.8, 0, 0.16], knL: [0.7, 0, 0], ftL: [0.2, 0, 0], hipR: [-0.35, 0, -0.18], knR: [0.5, 0, 0], ftR: [0.3, 0, 0] },
    // About to meet a wall head on: feet swung up ahead to take it, hands coming up either side
    airWall: { spine: [0.25, 0, 0], neck: [-0.15, 0, 0], shL: [-1.45, 0, 0.55], elL: [-0.55, 0, 0], shR: [-1.15, 0, -0.65], elR: [-0.7, 0, 0],
      hipL: [-1.75, 0, 0.3], knL: [0.95, 0, 0], ftL: [-0.2, 0, 0], hipR: [-1.4, 0, -0.32], knR: [1.05, 0, 0], ftR: [-0.15, 0, 0] },
    // Just pushed off (a jump, off a wall, flung by the slingshot): one long line from his toes to the hand thrown up ahead
    airPush: { spine: [-0.16, -0.15, 0], neck: [-0.12, 0.1, 0], shL: [-2.35, 0, 0.4], elL: [-0.3, 0, 0], shR: [0.55, 0, -0.45], elR: [-0.4, 0, 0],
      hipL: [0.05, 0, 0.08], knL: [0.22, 0, 0], ftL: [0.8, 0, 0], hipR: [0.42, 0, -0.08], knR: [0.14, 0, 0], ftR: [0.85, 0, 0] },
    // A jump off the ground (see hopPose), the left knee leading: off a run, up off his right leg, the left knee and the
    // right arm driven up ahead...
    jumpOff: { spine: [0.02, 0.22, 0], neck: [-0.1, -0.15, 0], shL: [0.75, 0, 0.42], elL: [-0.85, 0, 0], shR: [-1.75, 0, -0.3], elR: [-0.75, 0, 0],
      hipL: [-1.35, 0, 0.06], knL: [1.45, 0, 0], ftL: [0.25, 0, 0], hipR: [0.42, 0, -0.04], knR: [0.12, 0, 0], ftR: [0.85, 0, 0] },
    // ...or from standing, off both, both arms swung up...
    jumpUp: { spine: [-0.12, 0, 0], neck: [-0.15, 0, 0], shL: [-2.05, 0, 0.55], elL: [-0.45, 0, 0], shR: [-1.85, 0, -0.6], elR: [-0.55, 0, 0],
      hipL: [-0.12, 0, 0.1], knL: [0.2, 0, 0], ftL: [0.8, 0, 0], hipR: [0.12, 0, -0.1], knR: [0.15, 0, 0], ftR: [0.85, 0, 0] },
    // ...gathered in over the top: that knee up, the other leg folded under him, one arm out ahead and one to the side...
    jumpTop: { spine: [0.42, 0.12, 0], neck: [-0.2, -0.1, 0], shL: [-0.05, 0, 1.0], elL: [-0.45, 0, 0], shR: [-0.75, 0, -0.8], elR: [-0.5, 0, 0],
      hipL: [-1.7, 0, 0.22], knL: [2.15, 0, 0], ftL: [0.45, 0, 0], hipR: [-0.6, 0, -0.18], knR: [1.6, 0, 0], ftR: [0.6, 0, 0] },
    // ...and on the way down: the leg he'll run on from reaching for the ground, arms out wide, eyes on where he'll land...
    jumpDown: { spine: [0.18, 0.08, 0], neck: [0.02, -0.05, 0], shL: [-0.1, 0, 1.15], elL: [-0.4, 0, 0], shR: [-0.35, 0, -1.1], elR: [-0.4, 0, 0],
      hipL: [-0.85, 0, 0.08], knL: [0.5, 0, 0], ftL: [0.1, 0, 0], hipR: [0.05, 0, -0.08], knR: [0.95, 0, 0], ftR: [0.5, 0, 0] },
    // ...or, to stop, both of them, out ahead of him
    jumpStop: { spine: [0.32, 0.06, 0], neck: [-0.02, -0.05, 0], shL: [-0.2, 0, 1.15], elL: [-0.4, 0, 0], shR: [-0.4, 0, -1.1], elR: [-0.4, 0, 0],
      hipL: [-1.1, 0, 0.17], knL: [0.75, 0, 0], ftL: [0.12, 0, 0], hipR: [-0.8, 0, -0.17], knR: [0.62, 0, 0], ftR: [0.2, 0, 0] },
    // Landed, and sunk as far as he goes over both feet: folded forward, one arm out ahead low, the other out behind him
    landGive: { spine: [0.62, 0.1, 0], neck: [-0.62, -0.08, 0], shL: [0.35, 0, 0.75], elL: [-0.55, 0, 0], shR: [-0.75, 0, -0.55], elR: [-0.6, 0, 0],
      hipL: [-1.9, 0, 0.26], knL: [1.9, 0, 0], ftL: [-0.3, 0, 0], hipR: [-1.5, 0, -0.24], knR: [2.35, 0, 0], ftR: [-0.65, 0, 0], lean: [0.3, 0, 0] },
    // A dive as it begins: a swan dive, arms out wide, back arched, legs together...
    diveSwan: { spine: [-0.2, 0, 0], neck: [-0.5, 0, 0], shL: [0.15, 0, 1.4], elL: [-0.1, 0, 0], shR: [0.15, 0, -1.4], elR: [-0.1, 0, 0],
      hipL: [0.15, 0, 0.04], knL: [0.1, 0, 0], ftL: [0.7, 0, 0], hipR: [0.2, 0, -0.04], knR: [0.3, 0, 0], ftR: [0.7, 0, 0] },
    // ...and at speed: arms swept back along his sides, legs together and straight, toes pointed
    diveDart: { spine: [0.05, 0, 0], neck: [-0.6, 0, 0], shL: [0.35, 0, 0.3], elL: [-0.15, 0, 0], shR: [0.35, 0, -0.3], elR: [-0.15, 0, 0],
      hipL: [0.08, 0, 0.03], knL: [0.1, 0, 0], ftL: [0.7, 0, 0], hipR: [0.12, 0, -0.03], knR: [0.25, 0, 0], ftR: [0.7, 0, 0] },
    // Zipping: the web arm thrown forward, the other tucked, legs trailing
    zip: { spine: [0.1396, -0.4363, 0], neck: [-1.0297, 0.384, 0], shL: [-2.2689, -0.8552, 0.8727], elL: [-0.3491, 0, 0], shR: [-0.576, -0.2967, -1.0821], elR: [-1.7977, 0, 0],
      hipL: [-0.4887, 0.0524, 0.6458], knL: [1.9373, 0, 0], ftL: [0.6, 0, 0], hipR: [-0.1047, -0.3316, -0.4887], knR: [0.9, 0, 0], ftR: [0.6, 0, 0], lean: [0.2269, 0, 0] },
    // ...and what the zip ends in, the web hauled in past his hip: that arm drawn back along his side, the other
    // thrown forward, chest through and legs trailing
    zipPull: { spine: [0.8552, -0.35, -0.3491], neck: [-1.0647, -0.0175, 0.384], shL: [-0.7679, 0, 0.3142], elL: [-0.0175, 0, 0], shR: [0.1222, 0.1745, -1.2043], elR: [-0.5411, 0, 0],
      hipL: [-2.618, 0, 1.4137], knL: [1.9548, 0, 0], ftL: [0.7, 0, 0], hipR: [-2.1118, 0, -0.6807], knR: [2.2166, 0, 0], ftR: [0.7, 0, 0], lean: [0.1396, 0, 0] },
    // The shapes of the tricks between webs (see TRICKS). Letting go of a web, which they all go through: the web hand
    // still up where it was, the other coming up to it, his hips and long legs swung on ahead of him
    trickOff: { spine: [-0.1, 0, 0], neck: [-0.1, 0, 0], shL: [-2.7, 0, 0.3], elL: [-0.25, 0, 0], shR: [-1.75, 0, -0.45], elR: [-0.45, 0, 0],
      hipL: [-0.5, 0, 0.08], knL: [0.35, 0, 0], ftL: [0.6, 0, 0], hipR: [-0.35, 0, -0.08], knR: [0.5, 0, 0], ftR: [0.6, 0, 0] },
    // Taking off from a run, both arms thrown up, to turn over forwards...
    trickReach: { spine: [-0.35, 0, 0], neck: [-0.35, 0, 0], shL: [-2.75, 0, 0.35], elL: [-0.25, 0, 0], shR: [-2.75, 0, -0.35], elR: [-0.25, 0, 0],
      hipL: [0.3, 0, 0.06], knL: [0.45, 0, 0], ftL: [0.7, 0, 0], hipR: [0.3, 0, -0.06], knR: [0.45, 0, 0], ftR: [0.7, 0, 0] },
    // ...a tight ball, holding his shins...
    trickTuck: { spine: [0.75, 0, 0], neck: [0.45, 0, 0], shL: [-0.7, -0.35, 0.3], elL: [-1.25, 0, 0], shR: [-0.7, 0.35, -0.3], elR: [-1.25, 0, 0],
      hipL: [-2.25, 0, 0.12], knL: [2.45, 0, 0], ftL: [0.7, 0, 0], hipR: [-2.25, 0, -0.12], knR: [2.45, 0, 0], ftR: [0.7, 0, 0] },
    // ...flung wide open...
    trickStar: { spine: [-0.3, 0, 0], neck: [-0.25, 0, 0], shL: [-0.35, 0, 1.85], elL: [-0.12, 0, 0], shR: [-0.35, 0, -1.85], elR: [-0.12, 0, 0],
      hipL: [0.05, 0, 0.62], knL: [0.2, 0, 0], ftL: [0.7, 0, 0], hipR: [0.05, 0, -0.62], knR: [0.2, 0, 0], ftR: [0.7, 0, 0] },
    // ...stretched out, arched, arms wide...
    trickArch: { spine: [-0.5, 0, 0], neck: [-0.5, 0, 0], shL: [-0.15, 0, 1.5], elL: [-0.12, 0, 0], shR: [-0.15, 0, -1.5], elR: [-0.12, 0, 0],
      hipL: [0.4, 0, 0.05], knL: [0.4, 0, 0], ftL: [0.85, 0, 0], hipR: [0.4, 0, -0.05], knR: [0.8, 0, 0], ftR: [0.85, 0, 0] },
    // ...straight as a pencil, arms wrapped, for a twist...
    trickPencil: { spine: [-0.05, 0, 0], neck: [0, 0, 0], shL: [-0.5, -1, 0.1], elL: [-2, 0, 0], shR: [-0.5, 1, -0.1], elR: [-2, 0, 0],
      hipL: [0.08, 0, 0.02], knL: [0.08, 0, 0], ftL: [0.85, 0, 0], hipR: [0.08, 0, -0.02], knR: [0.08, 0, 0], ftR: [0.85, 0, 0] },
    // ...and what most of them come out in: arms wide, a knee up
    trickOpen: { spine: [-0.2, 0.15, 0], neck: [-0.1, 0, 0], shL: [-0.55, 0, 1.55], elL: [-0.35, 0, 0], shR: [0.35, 0, -1.4], elR: [-0.3, 0, 0],
      hipL: [-1.35, 0, 0.3], knL: [1.6, 0, 0], ftL: [0.6, 0, 0], hipR: [0.4, 0, -0.15], knR: [0.75, 0, 0], ftR: [0.7, 0, 0] },
    // Falling on his back, loose
    trickFall: { spine: [-0.3, 0, 0.05], neck: [-0.35, 0.1, 0], shL: [-0.55, 0, 1.35], elL: [-0.45, 0, 0], shR: [-0.95, 0, -1.15], elR: [-0.6, 0, 0],
      hipL: [-0.55, 0, 0.12], knL: [0.95, 0, 0], ftL: [0.6, 0, 0], hipR: [0.1, 0, -0.1], knR: [0.4, 0, 0], ftR: [0.7, 0, 0] },
    // The spin kick: gathered in, and the leg whipped out
    trickKickIn: { spine: [0.3, -0.5, 0], neck: [0, 0.4, 0], shL: [-1.2, 0, -0.2], elL: [-1.6, 0, 0], shR: [-1, 0, 0.2], elR: [-1.8, 0, 0],
      hipL: [-1.7, 0, 0.35], knL: [2.2, 0, 0], ftL: [0.5, 0, 0], hipR: [-1.5, 0, -0.3], knR: [2.2, 0, 0], ftR: [0.5, 0, 0] },
    trickKickOut: { spine: [0.05, 0.35, -0.35], neck: [0, -0.2, 0.2], shL: [0.55, 0, 0.7], elL: [-0.4, 0, 0], shR: [-0.9, 0, -0.9], elR: [-1.2, 0, 0],
      hipL: [-0.45, 0, 1.45], knL: [0, 0, 0], ftL: [0.2, 0, 0], hipR: [-1.55, 0, -0.35], knR: [2.35, 0, 0], ftR: [0.6, 0, 0] },
    // Keeping his balance, crouched in the air: both knees wide, shins tucked back under him, rolling his arms forwards like
    // a swimmer's crawl (see flailPose). Five moments of half a turn of it, from Jose's five pictures: his right arm out high
    // ahead and his left low behind him; the left one comes up behind him, elbow first, his chest turning that way with it;
    // goes over, as the right comes down in front of him; and is out high, the right one low. His knees come up as it goes.
    // The other half is the same with his arms changed over. And, coming out of it, he opens on from there
    trickRollA: { spine: [0.1, 0.2, 0.02], neck: [-0.1, -0.15, 0], shL: [0.3143, 0.0713, 0.755], elL: [-0.7868, 0, 0], shR: [-0.6387, 0.4577, -1.6524], elR: [-0.287, 0, 0],
      hipL: [-0.4057, 0.0796, 0.368], knL: [2.0006, 0, 0], ftL: [0.5, 0, 0], hipR: [0.24, -0.2884, -0.1038], knR: [1.8499, 0, 0], ftR: [0.5, 0, 0], lean: [0.3, 0, 0] },
    trickRollB: { spine: [0.13, 0.5, 0.1], neck: [-0.1, -0.42, -0.08], shL: [0.3408, 0.3071, 1.4284], elL: [-1.2163, 0, 0], shR: [-0.0958, 0.539, -1.7029], elR: [-0.266, 0, 0],
      hipL: [-0.7095, -0.0248, 0.4764], knL: [2.1751, 0, 0], ftL: [0.5, 0, 0], hipR: [0.0773, -0.3112, -0.1267], knR: [1.9216, 0, 0], ftR: [0.5, 0, 0], lean: [0.3, 0, 0] },
    trickRollC: { spine: [0.18, 0.52, 0.2], neck: [-0.12, -0.45, -0.15], shL: [0.1246, 0.1114, 1.7065], elL: [-0.7879, 0, 0], shR: [-0.1279, 0.4467, -1.1545], elR: [-1.0812, 0, 0],
      hipL: [-1.1309, -0.0106, 0.5014], knL: [2.141, 0, 0], ftL: [0.5, 0, 0], hipR: [-0.3014, -0.3506, -0.192], knR: [2.2497, 0, 0], ftR: [0.5, 0, 0], lean: [0.3, 0, 0] },
    trickRollD: { spine: [0.24, 0.12, 0.15], neck: [-0.2, -0.1, -0.1], shL: [0.0389, -0.1124, 1.9721], elL: [-0.2158, 0, 0], shR: [0.7454, 0.6314, -1.3572], elR: [-0.7133, 0, 0],
      hipL: [-1.2643, -0.1049, 0.4836], knL: [2.2304, 0, 0], ftL: [0.5, 0, 0], hipR: [-0.9024, -0.3749, -0.4236], knR: [2.5409, 0, 0], ftR: [0.5, 0, 0], lean: [0.34, 0, 0] },
    trickRollE: { spine: [0.3, -0.05, 0.25], neck: [-0.25, 0.05, -0.12], shL: [-0.4688, -0.2157, 1.8149], elL: [-0.1787, 0, 0], shR: [0.4297, 0.642, -1.3355], elR: [-0.3386, 0, 0],
      hipL: [-1.2833, -0.1676, 0.4409], knL: [2.2636, 0, 0], ftL: [0.5, 0, 0], hipR: [-1.1222, -0.3639, -0.6691], knR: [2.5516, 0, 0], ftR: [0.5, 0, 0], lean: [0.38, 0, 0] },
    trickFlailOut: { spine: [0.06, 0, 0], neck: [0, 0, 0], shL: [0.08, 0.05, 1.6], elL: [-0.65, 0, 0], shR: [-0.05, -0.1, -1.55], elR: [-0.6, 0, 0],
      hipL: [-0.85, 0, 0.55], knL: [1.8, 0, 0], ftL: [0.5, 0, 0], hipR: [-1.2, 0, -0.85], knR: [1.85, 0, 0], ftR: [0.65, 0, 0], lean: [0.04, 0, 0] },
    // Gliding: arms spread wide and a little forward, stretching the wings to his sides, legs apart and straight
    glide: { spine: [-0.05, 0, 0], neck: [-0.6, 0, 0], shL: [-0.25, 0, 1.45], elL: [-0.08, 0, 0], shR: [-0.25, 0, -1.45], elR: [-0.08, 0, 0],
      hipL: [0.05, 0, 0.3], knL: [0.1, 0, 0], ftL: [0.7, 0, 0], hipR: [0.05, 0, -0.3], knR: [0.1, 0, 0], ftR: [0.7, 0, 0] }
  },
  // His walk and run (see gaitPose): how far the legs swing, how high the knee bends coming through, how far the arms
  // swing, how far out from his sides he carries them running and how bent they are, the lean, the chest's twist
  // against the hips, and how much he bobs up and down walking and running (a share: 0 glides level, 1 follows his feet's every rise and fall)
  gait: {
    walkStride: 0.3142, walkKnee: 0.4189, walkArms: 0.5585, walkBounce: 0.49, walkLean: 0.1,
    runStride: 1.2217, runReach: 0.192, runKnee: 2.1817, runArms: 0.9774, runArmsOut: 0.192, jogArmsOut: 0.0698, runElbow: 1.501, runLean: 0.4538, runTwist: 0.3142, runBounce: 0.1
  },
  // How far the whole figure tips (rad): forward as he sets up a slingshot, perched, and in the hard landing, back against a drawn
  // slingshot
  tilt: { crouch: 0.1396, perch: 0.8552, heroLanding: 0.45, slingBack: 0.7505 },
  // Perched on a wall (a double click of the stick, crawling): how long he takes to turn round to it (s), how far the
  // whole figure tips forward out over the street (rad), and how far out from the wall's face his hips sit (m)
  wallPerch: { time: 0.35, tip: 0.35, out: 0.16 },
  // Pulled along a wall by a web (a web button, crawling): the speed it adds to his crawl (m/s) and how fast that
  // fades (m/s²), which is how long the pull lasts; how long he takes to get into its first pose (s); when, through
  // the pull (0 its start, 1 its end), his legs and the rest of him go from that pose to the second, as in a zip
  // through the air (kickAt, kickSpan, flowAt, flowSpan); how far through it he starts back to the crawl; and, in
  // the first pose and in the second, how far his whole figure is tipped up off the wall about his hips, his head
  // out from it (tipStart, tipEnd: rad), and how much further out from it his hips are held than crawling
  // (outStart, outEnd: m), both moving from the one to the other with his arms, chest and head
  wallZip: { speed: 15, fade: 14, into: 0.1, kickAt: 0.22, kickSpan: 0.22, flowAt: 0.3, flowSpan: 0.37, backAt: 0.75,
    tipStart: 0, tipEnd: 0.6, outStart: 0, outEnd: 0.15 },
  // A run along a wall. How it looks (rad): `lean` is how far he leans up off the wall, from standing square to it
  // (0: straight out from it sideways, as he'd stand on a floor; a quarter turn: upright, flat alongside it); from
  // that lean his legs angle back in to the wall (`legsIn`), and his chest and head bend on up towards upright
  // (`chestUp`, `headUp`). The run itself is his run on the street (see gait). And what the wall costs him: hitting
  // it rubs off `hitLoss` of the speed he's thrown against it with, from the speed he keeps along it; then, on it,
  // he loses `shed` (a second) of whatever speed he has over `keep` (m/s), the fastest he can run on a wall
  wallRun: { lean: 0.9774, legsIn: -0.0175, stepIn: 0.2, feetTogether: 0.15, chestUp: 0.3491, headUp: 0.2, hitLoss: 0.35, shed: 0.8, keep: 13 },
  // When, along a swing's arc (-1 well before the bottom, 0 the bottom, 1 well up the far side), he goes from the
  // going-down pose to the going-up one. His legs and the rest of him keep their own time, as a person on a swing
  // does: the legs kick through quickly near the bottom (kickAt: where; kickSpan: over how much of the arc), while
  // his arms, chest and head change gradually over most of it (flowAt, flowSpan). Each way of riding a web keeps its
  // own four (named after it: tuckKickAt, ...): the crouch hauls its web down at once, the others take their time
  swing: {
    pumpKickAt: 0.4, pumpKickSpan: 0.6, pumpFlowAt: -0.2, pumpFlowSpan: 0.8,
    tuckKickAt: -1, tuckKickSpan: 0.04, tuckFlowAt: -0.6, tuckFlowSpan: 1.08,
    strideKickAt: 0.4, strideKickSpan: 0.6, strideFlowAt: -0.2, strideFlowSpan: 0.8,
    layoutKickAt: 0.4, layoutKickSpan: 0.6, layoutFlowAt: -0.2, layoutFlowSpan: 0.8
  },
  // Crawling a wall (see crawlPose): how fast he goes up it, down it and sideways (m/s, the stick held right over),
  // how much of a stride a metre of wall is (`stride`, radians of the cycle: more is shorter, quicker steps), how far
  // each hand comes off the wall on its way to its next hold (`lift`, rad at the shoulder; `liftDown` head first down)
  // and each foot on its way to its own (`footLift`, rad at the hip),
  // how quickly his body turns to the way he's crawling (`turn`, 1/s), and how far round from head up he has to have
  // turned before he starts going over to the head-first pose (downFrom) and is all the way in it (downBy; rad).
  // `snap` is how fast his joints follow the stride (1/s, as the walk, the zip and the zips up a web have their own: the
  // feel's is too soft for a cycle this quick, and left his hands going barely half as far as the poses reach) and
  // `settle` the damping they follow it with (1: no overshoot)
  crawl: { upSpeed: 4.2, downSpeed: 3.2, sideSpeed: 3.6, stride: 2.4, lift: 0.3, liftDown: 0.3, footLift: 0.15, turn: 7, downFrom: 1.75, downBy: 2.45,
    snap: 25, settle: 0.7 },
  // ...and where his hands and feet go on the wall as he does (see holdWall), in metres: up from under his feet as he stands (his
  // hips are at 1, his shoulders at 1.46), and out to the side from the middle of him. His wrist: taking hold, letting go, and
  // halfway on its way back up; and the balls of his feet
  hold: { topX: 0.2, topY: 1.95, lowX: 0.32, lowY: 1.36, backX: 0.27, footTop: 0.82, footLow: 0.2, footOut: 0.27 },
  // Zipping up the web as it's taken in (see surgeUp): he does once at least minHaul metres of it have to come in, by one pull that
  // takes in at least `least` metres and at most `most`, in `beat` seconds. When he's in each of the poses between the first and the last
  // (SURGE_POSES), of the way through it: `kneesAt` to `againAt`. The last `reach` of it goes on the hand that catches the web further
  // up. It throws him up to `heave` metres ahead of the web's coming in. `gain`
  // is how much of the speed it would give him he gets (1: all of it). sideLean is the feel's webLean for as long: how much of
  // the way his body tips over to a web off to one side. `snap` is how fast his joints follow (1/s, as the zip has its own) and
  // `ease` and `easeOut` how long he takes going into it and coming out of it into the ride (seconds)
  surge: { minHaul: 0.75, least: 5, most: 9, beat: 0.86, kneesAt: 0.13, shootAt: 0.24, swapAt: 0.4, againAt: 0.95, reach: 0.24, heave: 0.55, gain: 1, sideLean: 0.75, snap: 31, ease: 0.14, easeOut: 0.34 },
  // The zip, as he's seen doing it: from the reaching pose (poses.zip) to the hauled-through one (poses.zipPull) over
  // `time` seconds. As on a swing his legs and the rest of him change at their own times (kickAt, flowAt: where
  // along the zip, 0 its start and 1 its end; kickSpan, flowSpan: over how much of it), and the whole figure tips
  // forward from leanStart to leanEnd (rad; 1.57 would be flat out) with his arms, chest and head. `snap` is how
  // fast his joints follow through it (1/s), whatever the feel's own is, and webUntil how far through the zip he
  // lets the web go (the strand is seen until then). `bend` is how far the elbow of the arm he pulls with is bent halfway from the
  // one pose to the other (rad; 0: a straight arm, see bendZipArm)
  zip: { time: 0.8, kickAt: 0.3, kickSpan: 0.3, flowAt: 0.4, flowSpan: 0.5, leanStart: 0.7156, leanEnd: 0.2269, snap: 17, webUntil: 0.69, bend: 0.1833 },
  // The feel of it: how fast his joints follow their poses (1/s; on a web, gentler for his arms, chest and head and
  // quicker for his legs, so that a kick stays a kick) and how much they overshoot and settle (damping 1: none), how
  // hard he leans into turns in the air, how far his head leads a turn, and how long he points his arm at the stick
  // point before a swing web leaves his wrist (seconds), and how much of the way his whole body tips over towards a
  // web stuck off to one side (0: not at all, only his arm goes out to it; 1: he hangs in line with it)
  feel: { stiffness: 6, swingStiffness: 10, swingLegStiffness: 12.5, damping: 0.45, bank: 0.18, headLook: 0.78, webAim: 0.1, webLean: 0.5 },
  // What the web's pull does to him (see moveBody), over the poses; 1 is as it's meant, 0 none of it. How hard he's
  // jerked as a web pulls tight (snap); how loosely his limbs, chest and head trail and swing on (trail); how much he's
  // drawn out long by the pull and gathers himself without it (stretch); how far his whole figure swings round to
  // hang in line with it (sway); how firmly he holds what he has pulled in, against going along with the pull (firm); and off
  // the web, how much of his weight shows as he lands, pushes off, sets off and
  // pulls up (weight)
  // And what makes it a living body that all that's done to and not a doll's (see SUPPLE): how much his back and hips
  // work under his poses, and each change of pose runs out through him from there (supple); how steadily he holds his
  // head through it all, on where he's going (steady)
  body: { snap: 1, trail: 1, stretch: 1, sway: 1, firm: 1, weight: 1, supple: 1, steady: 1 }
};
// (every pose can lean him from the hips: none does until it's given one)
for (const name in HERO_MOVES.poses) HERO_MOVES.poses[name].lean ||= [0, 0, 0];
const HERO_MOVES_DEFAULT = JSON.parse(JSON.stringify(HERO_MOVES));

// Takes a saved set of moves (pose-editor.html): any part of HERO_MOVES; what it leaves out stays as it is
function setHeroMoves(saved) {
  if (!saved) return HERO_MOVES;
  for (const name in saved.poses || {}) {
    const pose = HERO_MOVES.poses[name];
    if (!pose) continue;
    for (const joint in saved.poses[name]) {
      const a = saved.poses[name][joint];
      if (JOINTS.includes(joint) && Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)) pose[joint] = [a[0], a[1], a[2]];
    }
  }
  for (const group of ['gait', 'tilt', 'wallRun', 'wallPerch', 'wallZip', 'swing', 'crawl', 'hold', 'surge', 'zip', 'feel', 'body']) {
    // (the timings of a save from when he zipped up his web by two pulls, one with each hand, are another move's)
    if (group === 'surge' && saved.surge && 'haulAt' in saved.surge) continue;
    for (const key in saved[group] || {}) {
      if (key in HERO_MOVES[group] && Number.isFinite(saved[group][key])) HERO_MOVES[group][key] = saved[group][key];
    }
  }
  return HERO_MOVES;
}

// Lays `pose` over what t already holds, by the share w of it (1: all the pose)
function overPose(t, pose, w, mirror = 1) {
  for (const name of JOINTS) setPose(_other, name, 0, 0, 0);
  addPose(_other, pose, 1, mirror);
  mixPose(t, _other, w);
}
// Takes t the share w of the way to `other`. His shoulders are turned there, the short way round: an arm straight up
// can be written as raised through the front or out through the side, and halfway between the numbers of those two is
// an arm held out sideways
const _qMixA = new THREE.Quaternion(), _qMixB = new THREE.Quaternion();
// How he is, zipping up his web (see SURGE_POSES): each joint goes on through the poses in one line, slowing down only where it turns
// back, instead of coming to rest in every one of them. If he goes on after the first two yanks, from the last but one into the first again
const _surgeKeys = [], _surgeKeyAt = [];
const _qSurgeA = new THREE.Quaternion(), _qSurgeB = new THREE.Quaternion();
const _surgeRate = new THREE.Vector3(), _surgeBefore = new THREE.Vector3(), _surgeAfter = new THREE.Vector3();
const _keyTurn = { x: 0, y: 0, z: 0 };
function keyTurn(a, out) {
  _keyTurn.x = a[0]; _keyTurn.y = a[1]; _keyTurn.z = a[2];
  return quatOfAngles(out, _keyTurn);
}
function surgePose(t, web) {
  const P = HERO_MOVES.poses, when = surgeWhen(), last = SURGE_POSES.length - 1, own = web.side > 0 ? 1 : -1;
  // (done, he's in the last of them until he's back to riding the swing)
  const done = web.surge < 0, n = last, u = Math.min(web.surge, when[last - 1]);
  for (let i = 0; i < n; i++) { _surgeKeys[i] = P[SURGE_POSES[done ? last : i]]; _surgeKeyAt[i] = when[i]; }
  const legs = surgeLegs(web, u);
  // (the last of them is the other hand's, so it's the other way round: all but the way the whole of him is turned. That goes on as it was
  // in the zip, or he'd be spun about as his hands change. `surgeFrom`: the hand he pulled with)
  const turned = done && web.surgeFrom ? web.surgeFrom : own;
  for (const name of JOINTS) {
    const now = name === 'lean' || isLegJoint(name) ? legs : u;
    let k = 0;
    while (k < n - 2 && now >= _surgeKeyAt[k + 1]) k++;
    const from = _surgeKeyAt[k], span = _surgeKeyAt[k + 1] - from, at = Math.max(from, Math.min(from + span, now));
    const side = name.slice(-1), to = t[own < 0 && (side === 'L' || side === 'R') ? name.slice(0, -1) + (side === 'L' ? 'R' : 'L') : name];
    if (name === 'shL' || name === 'shR') {
      // A shoulder goes from one to the next as the turn it is, the short way: the same arm can be written in angles that are nothing
      // alike, and taken there one by one they'd carry it round by somewhere else, its elbow swinging out and back
      const turnTo = (i, out) => turnBetween(out, keyTurn(_surgeKeys[i][name], _qSurgeA), keyTurn(_surgeKeys[i + 1][name], _qSurgeB)).divideScalar(_surgeKeyAt[i + 1] - _surgeKeyAt[i]);
      turnTo(k, _surgeRate);
      if (k > 0) turnTo(k - 1, _surgeBefore); else _surgeBefore.set(0, 0, 0);
      if (k + 2 < n) turnTo(k + 1, _surgeAfter); else _surgeAfter.set(0, 0, 0);
      for (const c of ['x', 'y', 'z']) {
        const rate = _surgeRate[c], before = _surgeBefore[c], after = _surgeAfter[c];
        _surgeRate[c] = eased(at, from, from + span, 0, rate * span, before * rate > 0 ? 2 * before * rate / (before + rate) : 0, rate * after > 0 ? 2 * rate * after / (rate + after) : 0);
      }
      const angle = _surgeRate.length();
      keyTurn(_surgeKeys[k][name], _qSurgeA);
      if (angle > 1e-7) _qSurgeA.premultiply(_qSurgeB.setFromAxisAngle(_surgeRate.divideScalar(angle), angle));
      anglesOfQuat(to, _qSurgeA);
      to.y *= own; to.z *= own;
      continue;
    }
    for (let c = 0; c < 3; c++) {
      const a = _surgeKeys[k][name][c], b = _surgeKeys[k + 1][name][c], rate = (b - a) / span;
      // (how fast it's going at each of the two: between the rate it came at and the one it goes on at, and still where it turns)
      const before = k > 0 ? (a - _surgeKeys[k - 1][name][c]) / (from - _surgeKeyAt[k - 1]) : 0;
      const after = k + 2 < n ? (_surgeKeys[k + 2][name][c] - b) / (_surgeKeyAt[k + 2] - _surgeKeyAt[k + 1]) : 0;
      const going = before * rate > 0 ? 2 * before * rate / (before + rate) : 0, coming = rate * after > 0 ? 2 * rate * after / (rate + after) : 0;
      const v = eased(at, from, from + span, a, b, going, coming);
      to[c === 0 ? 'x' : c === 1 ? 'y' : 'z'] = c === 0 ? v : v * (name === 'lean' ? turned : own);
    }
  }
}
function mixPose(t, other, w) {
  for (const name of JOINTS) {
    const j = t[name], o = other[name];
    if (name === 'shL' || name === 'shR') {
      anglesOfQuat(j, quatOfAngles(_qMixA, j).slerp(quatOfAngles(_qMixB, o), w));
    } else {
      j.x = mix(j.x, o.x, w); j.y = mix(j.y, o.y, w); j.z = mix(j.z, o.z, w);
    }
  }
}

// Pulled along a wall by a web (see wallZip in the controller): how far through the pull he is, 0 .. 1 (it's over when
// the speed it gave him has faded away), or -1 not being pulled
function wallZipThrough(ent) {
  const Z = HERO_MOVES.wallZip, w = ent.wall;
  if (ent.state !== 'wall' || w.dash <= 0) return -1;
  return Math.max(0, Math.min(1, 1 - w.dash / Math.max(0.1, Z.speed)));
}
// How much of the wall zip's poses he's in, over the crawl: into them over `into` seconds from the shot, and back to
// the crawl from `backAt` of the way through the pull
function wallZipShare(ent) {
  const Z = HERO_MOVES.wallZip, u = wallZipThrough(ent);
  if (u < 0) return 0;
  const whole = Z.speed / Math.max(0.1, Z.fade);
  return smoothstep01(u * whole / Math.max(0.02, Z.into)) * (1 - smoothstep01((u - Z.backAt) / Math.max(0.02, 1 - Z.backAt)));
}
// ...and how far from its first pose (reaching) to its second (hauled through) his legs (`part` 'kick') or the rest of
// him ('flow') are, as in a zip through the air (see zipAlong)
function wallZipAlong(ent, part) {
  const Z = HERO_MOVES.wallZip;
  return smoothstep01((Math.max(0, wallZipThrough(ent)) - Z[`${part}At`]) / Math.max(Z[`${part}Span`], 0.02) + 0.5);
}
// ...and how far the pull has his whole figure tipped up off the wall (`part` 'tip': rad) or his hips out from it
// ('out': m), from the one setting to the other with the rest of him, and back to none as he goes back to the crawl
function wallZipLift(ent, part) {
  const Z = HERO_MOVES.wallZip, share = wallZipShare(ent);
  return share > 0 ? share * mix(Z[`${part}Start`], Z[`${part}End`], wallZipAlong(ent, 'flow')) : 0;
}

// Adds `pose` into t by weight (t starts from rest: all zeros); `mirror` -1 swaps his sides
function addPose(t, pose, w, mirror = 1) {
  for (const name in pose) {
    const a = pose[name];
    const side = name.slice(-1);
    const to = mirror < 0 && (side === 'L' || side === 'R') ? name.slice(0, -1) + (side === 'L' ? 'R' : 'L') : name;
    const j = t[to];
    j.x += a[0] * w; j.y += a[1] * w * mirror; j.z += a[2] * w * mirror;
  }
}
// (the same, with one weight for his legs and another for the rest of him)
function addPoseParts(t, pose, legs, rest, mirror = 1) {
  for (const name in pose) {
    const a = pose[name];
    const w = isLegJoint(name) ? legs : rest;
    const side = name.slice(-1);
    const to = mirror < 0 && (side === 'L' || side === 'R') ? name.slice(0, -1) + (side === 'L' ? 'R' : 'L') : name;
    const j = t[to];
    j.x += a[0] * w; j.y += a[1] * w * mirror; j.z += a[2] * w * mirror;
  }
}
function isLegJoint(name) {
  return name.startsWith('hip') || name.startsWith('kn') || name.startsWith('ft');
}
// (moves the joints `pose` names from where they are towards it, leaving the rest)
function leanPose(t, pose, w) {
  for (const name in pose) {
    const a = pose[name], j = t[name];
    j.x = mix(j.x, a[0], w); j.y = mix(j.y, a[1], w); j.z = mix(j.z, a[2], w);
  }
}

// Between webs: how he carries himself through this flight (ent.airStyle, picked as he takes off), by whether he's
// on his way up, floating over the top, or falling: up, he reaches for the next web (or, an arrow, is already swept
// back); over the top he holds the style's pose; falling, he opens out into the spread. The side that reaches is the
// hand the next web will come from
function airPose(t, ent) {
  const up = Math.max(-1, Math.min(1, ent.velocity.y / 9));
  const rise = Math.max(0, up), fall = smoothstep01(-up), top = 1 - rise - fall;
  const side = ent.nextSide > 0 ? 1 : -1;
  const style = ent.airStyle;
  const P = HERO_MOVES.poses;
  addPose(t, style === 'arrow' ? P.airArrow : P.airReach, rise, side);
  addPose(t, P.airSpread, fall, side);
  if (style === 'reach') {
    addPose(t, P.airReach, top * 0.5, side);
    addPose(t, P.airSpread, top * 0.5, side);
  } else {
    addPose(t, style === 'arrow' ? P.airArrow : P.airFloat, top, side);
  }
}

// A jump off the ground, from the way up to the way down, by how fast he's still going up: off his toes in one line, then
// gathered in over the top, one knee up and his arms out, then opened again, legs reaching for the ground: the one that
// comes down first ahead, if he'll run on, or both, out ahead of him to stop on
function hopPose(t, ent) {
  const H = ent.hop, P = HERO_MOVES.poses, up = Math.max(-1, Math.min(1, ent.velocity.y / GROUND_JUMP)), down = hopDown(up);
  addPose(t, P.jumpTop, 1, H.lead);
  overPose(t, H.ran ? P.jumpOff : P.jumpUp, hopOff(up), H.lead);
  if (down <= 0) return;
  overPose(t, P.jumpDown, down, H.lead);
  overPose(t, P.jumpStop, down * (1 - hopOn(ent)), H.lead);
}
const hopOff = (up) => smoothstep01((up - 0.05) / 0.75), hopDown = (up) => smoothstep01((-0.02 - up) / 0.72);
// (at any pace he runs on for a few steps, whatever's asked of him)
const hopOn = (ent) => Math.max(ent.goesOn, smoothstep01((Math.hypot(ent.velocity.x, ent.velocity.z) - SETTLE_SPEED) / 2));
// Come down to stop: his feet stay where they landed (see stepFeet), ahead of him, and he's stopped by the time he's over
// them. He goes on down over them, folding at hips and knees, arms coming down after, and pushes himself back up
function startSettle(ent, landed, fall, x, z) {
  const T = ent.settle, ahead = Math.max(0.12, Math.min(0.55, x * Math.sin(ent.heading) + z * Math.cos(ent.heading)));
  T.time = 0;
  T.hard = Math.min(1, 0.2 + 0.8 * smoothstep01((fall - SETTLE_FALL * 0.6) / GROUND_JUMP));
  T.brake = Math.max(30, Math.min(110, landed * landed / (2 * Math.max(0.1, ahead - 0.09))));
  T.lead = ent.stride.foot === 0 ? 1 : -1;
  ent.crouch = 0;
}
const SETTLE_DOWN = 0.17;        // s: how long he's going down...
const SETTLE_UP = 0.55;          // ...and coming up;
const SETTLE_LOW = 0.3;          // m: how far down he is at the bottom of it, as he runs on out of it
const SETTLE_HOLD = 0.38;        // and how long his feet stay just where they landed
function settleShare(ent) {
  const T = ent.settle;
  return T.time < 0 ? 0 : T.hard * (1 - smoothstep01((T.time - SETTLE_DOWN) / SETTLE_UP));
}
function settlePose(t, ent) {
  gaitPose(t, ent, 0, STAND_LEAN);
  overPose(t, HERO_MOVES.poses.landGive, settleShare(ent), ent.settle.lead);
}

// Coming off a push he's still in the long line of it, and he's ready for what he's about to hit before he hits it: his
// feet are under him as he comes down, or up ahead of him for a wall
function meetWhatsComing(t, ent) {
  const side = ent.nextSide > 0 ? 1 : -1, P = HERO_MOVES.poses;
  const push = pushing(ent), land = readyToLand(ent), wall = readyForWall(ent);
  if (push > 0) overPose(t, P.airPush, push, side);
  if (land > 0) overPose(t, P.airLand, land, side);
  if (wall > 0) overPose(t, P.airWall, wall, side);
}
const PUSH_TIME = 0.17;          // s: how long he holds the line of a push...
const PUSH_FADE = 0.28;          // ...and how long he takes out of it
const PUSH_CATCH = 0.24;         // s: how long he then takes to be where he is
const PUSH_OFF = 0.1;            // s: how long his feet are seen still down as he already leaves...
const PUSH_DIP = 0.125;          // ...and how long he takes to bend and straighten his legs for it
function pushing(ent) {
  return ent.pushed < Infinity && ent.state === 'air' ? HERO_MOVES.body.weight > 0 ? 1 - smoothstep01((ent.pushed - PUSH_TIME) / PUSH_FADE) : 0 : 0;
}
function jumpLag(ent) {
  return ent.pushLag * (1 - smoothstep01((ent.pushed - PUSH_OFF) / PUSH_CATCH));
}
function readyToLand(ent) {
  if (!(ent.landIn < LOOK_AHEAD) || HERO_MOVES.body.weight <= 0) return 0;
  // (out of a dive he has further to turn, so he sets about it sooner; and a step down needs none of it)
  const early = ent.diving ? 0.5 : 0.36;
  return smoothstep01((early - ent.landIn) / 0.2) * smoothstep01((-ent.velocity.y - 3) / 6) * (1 - pushing(ent));
}
function readyForWall(ent) {
  if (!(ent.wallIn < LOOK_AHEAD) || HERO_MOVES.body.weight <= 0) return 0;
  return smoothstep01((0.3 - ent.wallIn) / 0.2) * smoothstep01((ent.wallOn - 0.35) / 0.4) * (1 - readyToLand(ent));
}
// How far he's given as he takes a landing: down quickly, a moment after his feet, and back up past level and settled, not
// eased up from an instant crouch
function given(ent) {
  return ent.body && ent.body.idle <= 0.25 ? mix(ent.crouch, ent.body.give, Math.min(1, HERO_MOVES.body.weight)) : ent.crouch;
}

// The shapes of the trick he's in, from the pose he was making for as it began (`t`, as it comes in, on the first of it)
const _shape = {};
for (const name of JOINTS) _shape[name] = { x: 0, y: 0, z: 0 };
function trickPose(t, ent) {
  const trick = TRICKS[ent.trick], keys = trick.pose, u = ent.flip;
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const into = (out, name) => {
    for (const joint of JOINTS) setPose(out, joint, 0, 0, 0);
    if (name === 'flail') flailPose(out, ent);
    else if (name !== 'from') addPose(out, HERO_MOVES.poses[name], 1, ent.trickSide);
    else if (ent.trickFrom) addPose(out, ent.trickFrom, 1);
    else addPose(out, HERO_MOVES.poses[trick.upright ? 'airReach' : 'swingPumpUp'], 1, ent.trickSide);
  };
  into(t, keys[i][1]);
  into(_shape, keys[i + 1][1]);
  mixPose(t, _shape, smoothstep01((u - keys[i][0]) / (keys[i + 1][0] - keys[i][0])));
}
// Falling with nothing to hold on to: crouched in the air, he keeps his balance with his arms, rolling them forwards, one
// up as the other's down. His five poses are moments of half a turn; the other half is their mirror image as far as his
// arms, chest and head go, so each arm does what the other did. His legs aren't changed over (he'd be pedalling): his
// knees come up through the five and sink back the way they came. When each pose comes is as far apart as the pictures
// they're from were taken, 1 being from the first to the last. He goes round starting anywhere and not quite evenly, so no
// two falls are quite the same (just once through the five, where the editor shows them one by one: no seed)
const FLAIL_PACE = 0.85; // turns a second
const FLAIL_POSES = ['trickRollA', 'trickRollB', 'trickRollC', 'trickRollD', 'trickRollE'];
const FLAIL_AT = [0, 0.22, 0.54, 0.87, 1], FLAIL_HALF = 1.2, FLAIL_ROUND = 2 * FLAIL_HALF;
const FLAIL_SHOWN = FLAIL_AT.map((at) => 0.3 + 0.4 * at); // (of the way through the trick: where the editor has each)
// [when, which pose, changed over]
const FLAIL_ARMS = [...FLAIL_AT.map((at, k) => [at, k, 0]), ...FLAIL_AT.map((at, k) => [at + FLAIL_HALF, k, 1])];
const FLAIL_LEGS = [...FLAIL_AT.map((at, k) => [at, k, 0]), [1.35, 3, 0], [1.7, 2, 0], [2.05, 1, 0]];
const _flail = [0, 1].map(() => FLAIL_POSES.map(() => Object.fromEntries(JOINTS.map((name) => [name, { x: 0, y: 0, z: 0 }]))));
const _flailTurn = () => ({ x: 0, y: 0, z: 0, w: 1, set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; } });
const _flailMix = _flailTurn(), _flailQ = _flailTurn();
const _flailBy = { arms: [0, 1, 2, 3].map(() => ({ pose: null, share: 0 })), legs: [0, 1, 2, 3].map(() => ({ pose: null, share: 0 })) };
// A smooth curve round through `keys`: the four of them about `at`, and how much of each
function flailShares(out, keys, at) {
  const n = keys.length, when = (i) => keys[((i % n) + n) % n][0] + Math.floor(i / n) * FLAIL_ROUND;
  at -= Math.floor(at / FLAIL_ROUND) * FLAIL_ROUND;
  let i = n - 1;
  while (i > 0 && keys[i][0] > at) i--;
  const a = when(i - 1), b = when(i), c = when(i + 1), d = when(i + 2), h = c - b, x = (at - b) / h, x2 = x * x, x3 = x2 * x;
  const from = (x3 - 2 * x2 + x) * h / (c - a), to = (x3 - x2) * h / (d - b);
  const share = [-from, 2 * x3 - 3 * x2 + 1 - to, 3 * x2 - 2 * x3 + from, to];
  for (let k = 0; k < 4; k++) {
    const [, pose, over] = keys[(i - 1 + k + n) % n];
    out[k].pose = _flail[over][pose];
    out[k].share = share[k];
  }
  return out;
}
function flailPose(out, ent) {
  const seed = ent.trickSeed, time = ent.flip * ent.trickTime;
  for (let over = 0; over < 2; over++) {
    FLAIL_POSES.forEach((name, k) => {
      for (const joint of JOINTS) setPose(_flail[over][k], joint, 0, 0, 0);
      addPose(_flail[over][k], HERO_MOVES.poses[name], 1, over ? -ent.trickSide : ent.trickSide);
    });
  }
  let at;
  if (seed === null) at = (ent.flip - FLAIL_SHOWN[0]) / 0.4;
  else {
    const chance = (i) => { const v = Math.sin((seed + i * 0.71) * 78.233 + 1.7) * 43758.5453; return v - Math.floor(v); };
    at = FLAIL_ROUND * (chance(1) + FLAIL_PACE * (0.92 + 0.16 * chance(0)) * time + 0.02 * Math.sin((time * 0.8 + chance(3)) * TURN));
  }
  const arms = flailShares(_flailBy.arms, FLAIL_ARMS, at), legs = flailShares(_flailBy.legs, FLAIL_LEGS, at);
  for (const joint of JOINTS) {
    const j = out[joint];
    if (joint === 'shL' || joint === 'shR') {
      // (a shoulder's angles can say the same turn in quite different numbers, so the turns themselves are mixed, each
      // the short way from the one before: right round, they come back as the same turn the other way about)
      const q = _flailMix.set(0, 0, 0, 0);
      let px = 0, py = 0, pz = 0, pw = 0;
      for (const { pose, share } of arms) {
        const a = quatOfAngles(_flailQ, pose[joint]), way = a.x * px + a.y * py + a.z * pz + a.w * pw < 0 ? -1 : 1;
        px = a.x * way; py = a.y * way; pz = a.z * way; pw = a.w * way;
        q.set(q.x + px * share, q.y + py * share, q.z + pz * share, q.w + pw * share);
      }
      const size = 1 / Math.hypot(q.x, q.y, q.z, q.w);
      anglesOfQuat(j, q.set(q.x * size, q.y * size, q.z * size, q.w * size));
      continue;
    }
    for (const { pose, share } of joint === 'lean' || isLegJoint(joint) ? legs : arms) {
      const from = pose[joint];
      j.x += from.x * share; j.y += from.y * share; j.z += from.z * share;
    }
  }
  // (a knee or an elbow only bends the one way)
  for (const name of ['elL', 'elR']) out[name].x = Math.min(-0.08, out[name].x);
  for (const name of ['knL', 'knR']) out[name].x = Math.max(0.08, out[name].x);
}

// The whole figure's forward tip in a crouch: his usual one, except drawing a slingshot, where he starts tipped
// forward like that and leans further and further back against the webs as he draws them
function slingLean(ent) {
  return smoothstep01(ent.sling.draw / SLING_DRAW);
}
function crouchPitch(ent) {
  const T = HERO_MOVES.tilt;
  return ent.state === 'sling' ? mix(T.crouch, -T.slingBack, slingLean(ent)) : T.perch;
}

function crouched(ent) {
  return ent.state === 'sling' || (ent.state === 'ground' && ent.perch.on);
}

// A run on a wall: how much of it is along the wall rather than up or down it (1 level, 0 straight up or down), and
// which side of him the way up the building is on (1 his left, -1 his right)
function wallRunLevel(ent) {
  return Math.sqrt(Math.max(0, 1 - ent.wallRun.dy * ent.wallRun.dy));
}
function wallRunUpSide(ent) {
  const w = ent.wall, r = ent.wallRun;
  return w.nz * r.dx - w.nx * r.dz >= 0 ? 1 : -1;
}

// The pace he's asked for with the stick this far out: from a walk, or already going faster (`going`), and asked to `run` or not
function paceOf(stick, going, run) {
  if (stick <= STICK_WALKS - (going ? STICK_EASED : 0)) return STICK_WALK * stick / STICK_WALKS;
  const out = Math.max(0, stick - STICK_WALKS) / (1 - STICK_WALKS);
  return run ? mix(RUN_EASY, RUN_SPEED, out) : mix(STICK_JOG, STICK_FULL, out);
}

// Whether he's walking or running (ent.stride.run, 0 to 1), which all of him goes by. His pace says which, and he goes over
// from the one to the other in about a step; asked for a run, he's into it from his first step, ahead of his pace
function changeGait(ent, dt) {
  const R = ent.stride, speed = Math.hypot(ent.velocity.x, ent.velocity.z);
  const want = runShare(speed + (speed > 0.3 ? 0.55 * Math.max(0, Math.min(3, R.asked - speed)) : 0));
  if (ent.state !== 'ground' || ent.body.idle > 0.25) { R.run = R.runWas = runShare(speed); R.going = 0; return; }
  R.going += ((want - R.run) * GAIT_CHANGE - R.going) * (1 - Math.exp(-dt * GAIT_CHANGE * 4));
  R.run = Math.max(0, Math.min(1, R.run + R.going * dt));
}
const strideOf = (ent, speed) => strideFor(speed, HERO_MOVES.gait, ent.stride ? ent.stride.quick : 1, ent.stride && ent.state === 'ground' ? ent.stride.run : undefined);

// How fast his legs go round (rad/s of the cycle, two steps in each) at `speed`: see hero-stride.js
function cadence(speed) {
  return strideCadence(speed, HERO_MOVES.gait);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

// Whether he's seen zipping (see zip.anim in the controller), and how far through its two poses his legs (`part`
// 'kick') or the rest of him ('flow') are
function zipping(ent) {
  return ent.zip.anim >= 0 && ent.state === 'air';
}
function zipAlong(ent, part) {
  const Z = HERO_MOVES.zip;
  const u = Math.min(1, ent.zip.anim / Math.max(Z.time, 0.05));
  return smoothstep01((u - Z[`${part}At`]) / Math.max(Z[`${part}Span`], 0.02) + 0.5);
}
// The elbow of the arm he pulls with, in between the two: bent by HERO_MOVES.zip.bend halfway from the one to the other, and as
// they have it at either end. Set to less than they'd have it there by themselves, it's that much straighter from as soon as the web's
// caught: with none, his arm's straight all through the pull
const ZIP_STRAIGHT = 0.12;       // s: by when it is
function bendZipArm(t, side, flow, time) {
  const P = HERO_MOVES.poses, el = t[side > 0 ? 'elL' : 'elR'], bend = HERO_MOVES.zip.bend, own = -(P.zip.elL[0] + P.zipPull.elL[0]) / 2;
  if (bend > own) el.x -= (bend - own) * Math.sin(Math.PI * flow) ** 2;
  else if (own > 0) el.x *= 1 - (1 - Math.max(0, bend) / own) * smoothstep01(time / ZIP_STRAIGHT) * (1 - smoothstep01(2 * flow - 1));
}

function targetPose(ent, t) {
  // (going into a trick: the pose he has been making for till now, which is where it begins)
  if (ent.flip < 1 && !ent.trickFrom && ent.posed) ent.trickFrom = Object.fromEntries(JOINTS.map((name) => [name, [t[name].x, t[name].y, t[name].z]]));
  ent.posed = true;
  for (const name of JOINTS) setPose(t, name, 0, 0, 0);
  const v = ent.velocity;
  const web = ent.web;
  ent.footLift = 0;
  ent.gaitPitch = 0;
  ent.footBob = 1;
  ent.gaitShare = 0;
  const P = HERO_MOVES.poses;
  if (ent.state === 'ground' && ent.brake.time >= 0) {
    // (one web or two; and at the end of a skid he's already coming up into his stride)
    if (ent.brake.hand) {
      const up = smoothstep01((ent.brake.time - SKID_TIME * 0.6) / (SKID_TIME * 0.4));
      gaitPose(t, ent, Math.hypot(v.x, v.z), STAND_LEAN);
      for (const name of JOINTS) { t[name].x *= up; t[name].y *= up; t[name].z *= up; }
      ent.gaitPitch *= up; ent.footLift = 0; ent.footBob = 1; ent.gaitShare = 0;
      addPose(t, P.brakeRun, 1 - up, ent.brake.hand);
    } else {
      addPose(t, P.brake, 1);
    }
  } else if (edging(ent)) {
    const M = edgeMove(ent.edge.time, ent.edge.side, ent.edge.move).joints;
    for (const name in M) setPose(t, name, M[name].x, M[name].y, M[name].z);
  } else if (ent.state === 'ground' && ent.perch.on) {
    addPose(t, P.perch, 1);
  } else if (ent.state === 'ground' && ent.landing >= 0) {
    addPose(t, P.heroLanding, 1);
  } else if (ent.settle.time >= 0) {
    settlePose(t, ent);
  } else if (ent.state === 'ground') {
    gaitPose(t, ent, Math.hypot(v.x, v.z), STAND_LEAN + Math.sin(performance.now() * 0.002) * 0.02);
  } else if (ent.state === 'wallrun') {
    // Running on a wall: his run, as on the street (up the wall, leaning well into it). Along the wall he isn't
    // square to it, standing straight out sideways, but leaning up off it (see bodyOrientation); and from that lean
    // his legs angle back in under him to the wall, his chest and head bend up towards upright
    const W = HERO_MOVES.wallRun, r = ent.wallRun;
    gaitPose(t, ent, Math.max(9, Math.min(RUN_SPEED, r.speed)), mix(0.06, 0.5, smoothstep01((r.dy - 0.3) / 0.4)));
    const level = wallRunLevel(ent) * wallRunUpSide(ent);
    t.hipL.z += W.legsIn * level; t.hipR.z += W.legsIn * level;
    // Each foot steps in to the wall as it takes his weight and comes away from it as it swings through: without it the
    // foot nearer the wall stayed on it nearly all the stride while the other only brushed it, and he hopped along on
    // one leg, limping. (The time of each foot's step on it as in his run, see gaitPose)
    for (let i = 0; i < 2; i++) {
      const step = Math.cos(wrapAngle(ent.runPhase + i * Math.PI - 0.55 - Math.PI));
      t[i === 0 ? 'hipL' : 'hipR'].z += W.stepIn * step * level;
    }
    // ...and they step along one line on it, close together, rather than a hip's width apart
    t.hipL.z -= W.feetTogether * Math.abs(level); t.hipR.z += W.feetTogether * Math.abs(level);
    t.spine.z -= W.chestUp * level;
    t.neck.z -= W.headUp * level;
  } else if (ent.state === 'wall') {
    // The crawl; pulled along the wall by a web, the pose for that over it for as long as the pull is strong; and
    // perched on the wall, the perch (each mirrored for the hand that fires, or holds on)
    crawlPose(t, ent);
    const zipped = wallZipShare(ent), turned = smoothstep01(ent.wall.perchTurn);
    if (zipped > 0) {
      // (reaching along the web, then hauled through on it: his legs and the rest of him at their own times, as in
      // a zip through the air)
      const kick = wallZipAlong(ent, 'kick'), flow = wallZipAlong(ent, 'flow'), s = ent.zip.side > 0 ? 1 : -1;
      for (const name of JOINTS) { const j = t[name]; j.x *= 1 - zipped; j.y *= 1 - zipped; j.z *= 1 - zipped; }
      addPoseParts(t, P.wallZip, zipped * (1 - kick), zipped * (1 - flow), s);
      addPoseParts(t, P.wallZipPull, zipped * kick, zipped * flow, s);
    }
    if (turned > 0) overPose(t, P.wallPerch, turned, ent.wall.perchSide);
  } else if (ent.state === 'sling') {
    // Drawing the slingshot. He starts in the crouch pose and, as he draws the webs back, leans back against them
    // into the brace pose (the whole figure tipping with it: crouchPitch). Both poses hold his arms and head as for
    // webs stuck level with his shoulders; they're raised (or lowered) from there to where the webs really are:
    // high on a building, or on the floor ahead (and his arms then laid exactly along them: see armsToWebs). (The steps he backs off in are his feet's own: see stepFeet)
    addPose(t, P.crouch, 1);
    leanPose(t, P.slingBrace, slingLean(ent));
    const [a0, a1] = ent.sling.anchors;
    const ahead = Math.hypot((a0.x + a1.x) * 0.5 - ent.position.x, (a0.z + a1.z) * 0.5 - ent.position.z);
    const rise = Math.atan2((a0.y + a1.y) * 0.5 - ent.position.y - 0.85, Math.max(ahead, 0.5));
    t.shL.x = Math.max(-3.1, t.shL.x - rise);
    t.shR.x = Math.max(-3.1, t.shR.x - rise);
    t.neck.x -= rise * 0.8;
  } else if (ent.gliding) {
    addPose(t, P.glide, 1);
  } else if (ent.diving && readyToLand(ent) < 0.05) {
    // Diving head first: a swan dive as it begins, arms out wide, drawn back along his sides as he picks up speed
    const fast = smoothstep01((-v.y - 14) / 16);
    addPose(t, P.diveSwan, 1 - fast);
    addPose(t, P.diveDart, fast);
  } else if (zipping(ent)) {
    // Reaching for the web, then hauled through on it: mirrored for the hand the web is in
    const s = ent.zip.side > 0 ? 1 : -1;
    const kick = zipAlong(ent, 'kick'), flow = zipAlong(ent, 'flow');
    addPoseParts(t, P.zip, 1 - kick, 1 - flow, s);
    addPoseParts(t, P.zipPull, kick, flow, s);
    bendZipArm(t, s, flow, ent.zip.anim);
  } else if ((web.phase !== 'none' && !(ent.hop.on && dashing(ent))) || ent.state === 'swing') { // (jumping off a roof at a run, he's in his jump till the web has him)
    // One arm up the web; the rest by how he rides this one (web.style), and by where on the arc he is. The poses
    // are mirrored for the hand the web is in
    const up = web.side > 0 ? 'L' : 'R';
    const free = web.side > 0 ? 'R' : 'L';
    const s = web.side > 0 ? 1 : -1;
    // (how far from the going-down pose to the going-up one: his legs kick through near the bottom, the rest of him
    // changes gradually along the arc)
    const W = HERO_MOVES.swing;
    const style = SWING_POSES[web.style] ? web.style : 'pump';
    const along = (at, span) => (web.phase === 'attached' ? smoothstep01((web.arc - at) / Math.max(span, 0.02) + 0.5) : 0);
    // (and never quite still in either: see heldOn)
    const kick = heldOn(ent, along(W[`${style}KickAt`], W[`${style}KickSpan`])), flow = heldOn(ent, along(W[`${style}FlowAt`], W[`${style}FlowSpan`]));
    // (every way he rides a web is a pair of poses: going down, going up)
    const pair = SWING_POSES[style] || SWING_POSES.pump;
    // (less of it, by as much as he's zipping up the web instead: long under it, gathered on it, thrown up it, and long
    // under it again by the next hand)
    const surge = web.phase === 'attached' ? web.surgeShare : 0;
    addPoseParts(t, P[pair[0]], 1 - kick, 1 - flow, s);
    addPoseParts(t, P[pair[1]], kick, flow, s);
    if (surge > 0) {
      surgePose(_other, web);
      easePoseElbow(_other, web.side > 0 ? 1 : -1);
      mixPose(t, _other, smoothstep01(surge));
    }
    if (web.double) {
      // A double web: both arms up, one to each side of the street, hanging square between them
      setPose(t, `sh${free}`, t[`sh${up}`].x, -t[`sh${up}`].y, -t[`sh${up}`].z);
      setPose(t, `el${free}`, t[`el${up}`].x, 0, 0);
      t.spine.y = t.spine.z = t.neck.y = t.neck.z = 0;
    } else if (style === SWING_BOTH_HANDS) {
      // Hanging from one web by both hands, his shoulders are square under it (zipping up it, they work)
      const square = smoothstep01(surge);
      t.spine.y *= square; t.spine.z *= square; t.neck.y *= square; t.neck.z *= square;
    }
    // Turned hard, his legs fly out long behind the pull, and his back curves up from them to the web
    const hard = hardTurn(ent) * (1 - surge);
    if (hard > 0) {
      const to = ent.turnPull > 0 ? 1 : -1;
      for (const name of JOINTS) setPose(_other, name, 0, 0, 0);
      addPose(_other, P.swingTurn, 1, to);
      for (const name of [`sh${up}`, `el${up}`]) setPose(_other, name, t[name].x, t[name].y, t[name].z);
      if (web.double || style === SWING_BOTH_HANDS || to !== s) for (const name of [`sh${free}`, `el${free}`]) setPose(_other, name, t[name].x, t[name].y, t[name].z);
      const bend = turnBend(ent);
      _other.spine.z += bend;
      _other.neck.z += bend * 0.6;
      mixPose(t, _other, hard);
    }
    // (until the web pulls tight he's still flying: it's the pull that swings him into the pose, all at once)
    const loose = stillFlying(ent);
    if (loose > 0) {
      for (const name of JOINTS) setPose(_other, name, 0, 0, 0);
      airPose(_other, ent);
      for (const name of [`sh${up}`, `el${up}`]) setPose(_other, name, t[name].x, t[name].y, t[name].z);
      if (web.double || style === SWING_BOTH_HANDS) for (const name of [`sh${free}`, `el${free}`]) setPose(_other, name, t[name].x, t[name].y, t[name].z);
      mixPose(t, _other, loose);
    }
    secondPose(t, ent);
    balance(t, ent);
    edgePose(t, ent);
  } else if (ent.flip < 1) {
    trickPose(t, ent);
  } else if (ent.hop.on) {
    hopPose(t, ent);
    balance(t, ent);
    const wall = readyForWall(ent);
    if (wall > 0) overPose(t, P.airWall, wall, ent.nextSide > 0 ? 1 : -1);
  } else {
    airPose(t, ent);
    balance(t, ent);
    meetWhatsComing(t, ent);
  }
  if (ent.edge.run && ent.state !== 'swing') edgePose(t, ent);
  // His head leads a turn: towards where the stick points, on foot and in the air
  if (ent.stickYaw !== null && ent.flip >= 1 && (ent.state === 'air' || ent.state === 'swing' || (ent.state === 'ground' && ent.brake.time < 0 && !ent.perch.on))) {
    t.neck.y += Math.max(-0.7, Math.min(0.7, angleDiff(ent.stickYaw, ent.heading) * HERO_MOVES.feel.headLook));
  }
}

const _target = {}, _other = {};
for (const name of JOINTS) { _target[name] = { x: 0, y: 0, z: 0 }; _other[name] = { x: 0, y: 0, z: 0 }; }
const _qWant = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3();
const _pelvisWant = new THREE.Vector3();
const _pelvis = new THREE.Vector3();
const _seg = new THREE.Vector3();
const _axis = new THREE.Vector3();
// A hard turn on a web. What pulls him then is mostly sideways, many times his own weight, so his hips and legs swing out
// level away from it, while the web, and the arm up it, still point up to where it's stuck: his back curves from the one
// into the other, a tilted, smooth L
const TURN_PULL_MOST = 14;       // g: (more than that, and it's a knock and not a turn)
const TURN_PULLED = [1.5, 6.5];  // g: he starts to go out with it, and is all the way out
const TURN_FLAT = 0.4;           // rad: as near level as his hips and legs get, above it
const TURN_BEND = 0.42;          // of the angle between his hips and the web, how much his back takes (the rest is his arm's)...
const TURN_BEND_MOST = 0.62;     // rad: ...at most
// How far into it he is (0 .. 1), and the angle from his hips up to the web, about the way he's facing (+: his left side up)
function hardTurn(ent) {
  return smoothstep01((Math.abs(ent.turnPull) - TURN_PULLED[0]) / (TURN_PULLED[1] - TURN_PULLED[0]));
}
function turnRoll(ent) {
  return Math.atan2(Math.max(1, Math.abs(ent.turnPull) * Math.tan(TURN_FLAT)), Math.abs(ent.turnPull));
}
function turnBend(ent) {
  const web = ent.web, p = ent.position;
  if (web.phase !== 'attached') return ent.turnBent * Math.sign(ent.turnPull);
  const lx = Math.cos(ent.heading), lz = -Math.sin(ent.heading), side = Math.sign(ent.turnPull);
  const x = web.aim.x - p.x, y = web.aim.y - p.y - 1.0, z = web.aim.z - p.z;
  ent.turnBent = Math.max(0, Math.min(TURN_BEND_MOST, (Math.atan2(y, side * (x * lx + z * lz)) - turnRoll(ent)) * TURN_BEND));
  return ent.turnBent * side;
}

// Orientation of the whole figure: upright on the ground, hanging along the web while swinging, leaning into the
// flight path in the air, chest to the wall (head the way he crawls) when crawling, feet to the wall when running
// along it
// The way up his web from him, with only `share` of how far it runs off to his side (0: as much of the line as lies
// along his arc, ahead of or behind him; 1: the line itself)
// How much of the way his body tips over to a web off to one side: the feel's own, or the zips' while he zips up it
function webLean(ent) {
  const web = ent.web;
  // (held in both hands, he hangs straight down from it; two webs turning him have him right over to them)
  if (ent.second.share > 0) return mix(HERO_MOVES.feel.webLean, ent.second.move === 'yank' ? 0.75 : ent.second.move === 'over' ? 0.2 : 0.85, smoothstep01(ent.second.share));
  return mix(web.style === SWING_BOTH_HANDS && !web.double ? 1 : HERO_MOVES.feel.webLean, HERO_MOVES.surge.sideLean, web.phase === 'attached' ? web.surgeShare : 0);
}
function webLine(ent, out, share) {
  const web = ent.web, p = ent.position;
  out.set(web.aim.x - p.x, web.aim.y - p.y - 1.0, web.aim.z - p.z);
  const lx = Math.cos(ent.heading), lz = -Math.sin(ent.heading);
  const across = (out.x * lx + out.z * lz) * (1 - share);
  out.x -= lx * across; out.z -= lz * across;
  return out.normalize();
}
function bodyOrientation(ent, out) {
  const v = ent.velocity;
  const p = ent.position;
  const web = ent.web;
  const w = ent.wall;
  const h = Math.hypot(v.x, v.z);
  _bz.set(Math.sin(ent.heading), 0, Math.cos(ent.heading));
  if (ent.state === 'wall') {
    const c = Math.cos(w.angle), s = Math.sin(w.angle);
    const yaw = wallYaw(w), ix = Math.sin(yaw), iz = Math.cos(yaw);
    _bz.set(ix, 0, iz);
    _by.set(iz * s, c, -ix * s);
    const turned = smoothstep01(w.perchTurn);
    if (turned > 0) {
      // Perching on it: round about his own upright (away from the hand that stays on the wall) until his back is to
      // it, and tipped forward out over the street
      const about = turned * Math.PI * w.perchSide;
      _axis.crossVectors(_by, _bz);
      _bz.multiplyScalar(Math.cos(about)).addScaledVector(_axis, Math.sin(about));
      const tip = HERO_MOVES.wallPerch.tip * turned;
      _axis.copy(_by);
      _by.multiplyScalar(Math.cos(tip)).addScaledVector(_bz, Math.sin(tip));
      _bz.multiplyScalar(Math.cos(tip)).addScaledVector(_axis, -Math.sin(tip));
    }
    // Pulled along it by a web: tipped up off it about his hips, his head out from the wall
    const lift = wallZipLift(ent, 'tip');
    if (lift !== 0) {
      _axis.copy(_by);
      _by.multiplyScalar(Math.cos(lift)).addScaledVector(_bz, -Math.sin(lift));
      _bz.multiplyScalar(Math.cos(lift)).addScaledVector(_axis, Math.sin(lift));
    }
  } else if (ent.state === 'wallrun') {
    // Running on a wall, the way he's going. Straight up or down it he stands square to it, as on a floor. Along it
    // he leans up off it, his head higher than his feet: by `lean` from square to the wall, on a level run
    const r = ent.wallRun;
    _bz.set(r.dx, r.dy, r.dz);
    _axis.set(0, 1, 0).addScaledVector(_bz, -r.dy); // (up the wall, square to the way he runs: its length is how level the run is)
    const lean = HERO_MOVES.wallRun.lean * _axis.length();
    _by.set(w.nx, 0, w.nz).multiplyScalar(Math.cos(lean));
    if (_axis.lengthSq() > 1e-6) _by.addScaledVector(_axis.normalize(), Math.sin(lean));
    _by.addScaledVector(_bz, Math.tan(ent.gaitPitch)).normalize();
  } else if (ent.diving && v.lengthSq() > 4 && readyToLand(ent) < 0.05) {
    _by.copy(v).normalize();
    _bz.set(0, -1, 0).addScaledVector(_by, _by.y);
    if (_bz.lengthSq() < 1e-4) _bz.set(Math.sin(ent.heading), 0, Math.cos(ent.heading));
  } else if (ent.gliding) {
    // Gliding: flat out, chest down, head the way he flies with the nose a little up (down, the stick pushed on)
    const fx = h > 1 ? v.x / h : _bz.x, fz = h > 1 ? v.z / h : _bz.z;
    const nose = 0.18 - ent.glidePitch * 0.3;
    _by.set(fx * Math.cos(nose), Math.sin(nose), fz * Math.cos(nose));
    _bz.set(0, -1, 0);
  } else if (ent.state === 'air' || ent.state === 'swing' || ent.state === 'whip') {
    // In flight he leans into the way he's going: head first and body stretched out at speed (more so falling,
    // less on the way up, when he tips back a little); zipping, as far as the zip's own settings tip him
    const pitch = Math.max(-0.9, Math.min(0.5, Math.atan2(v.y, Math.max(h, 1)) * 0.55));
    const lean = zipping(ent) ? mix(HERO_MOVES.zip.leanStart, HERO_MOVES.zip.leanEnd, zipAlong(ent, 'flow'))
      : Math.max(-0.35, Math.min(0.95, AIR_LEAN * Math.min(1, h / 25) - Math.sin(pitch) * 0.8));
    const hop = ent.hop.on ? Math.max(-1, Math.min(1, v.y / GROUND_JUMP)) : 0;
    const ready = mix(ent.hop.on ? mix(mix(0.16, ent.hop.ran ? 0.2 : 0.04, hopOff(hop)), 0.04, hopDown(hop)) : mix(lean, 0.12, readyToLand(ent)), -0.4, readyForWall(ent));
    _by.set(0, Math.cos(ready), 0).addScaledVector(_bz, Math.sin(ready));
    // On a web his up turns to the line of the web (facing his heading, square to it, so always along the arc),
    // eased in over the first half second; a web still flying out draws him a little towards it already
    let toWeb = 0;
    // (whipping round a corner, at once: the turn's pull flings him out along the web, feet first)
    if (web.phase === 'attached') toWeb = Math.min(1, web.swingTime / (ent.state === 'whip' ? 0.15 : Math.max(0.3, Math.min(0.55, 14 / Math.max(1, v.length())))));
    else if (web.phase === 'shooting') toWeb = 0.3 * Math.min(1, web.travelled / Math.max(1, web.distance));
    if (toWeb > 0) {
      toWeb = toWeb * toWeb * (3 - 2 * toWeb);
      // (the web's own line, so he leans over sideways to a web stuck to a building off to one side. The feel's
      // webLean takes that sideways part down: at less than all of it his body keeps nearer the line of his arc
      // and his arm goes out to the web instead, see aimWebArms. Whipping round a corner he always leans fully)
      webLine(ent, _axis, ent.state === 'whip' ? 1 : webLean(ent));
      // (swung up past where it's stuck, or hauling himself over something, it isn't what's holding him up: he comes
      // up off its line, or he'd hang head down from a web below him)
      if (ent.state === 'swing') toWeb *= smoothstep01((_axis.y + 0.3) / 0.5) * (1 - 0.65 * tugOverIt(ent.second));
      _by.multiplyScalar(1 - toWeb).addScaledVector(_axis, toWeb);
    }
    _by.normalize();
    // (turned hard, his hips go out in line with the pull instead: see hardTurn)
    const hard = hardTurn(ent);
    if (hard > 0) {
      const roll = turnRoll(ent), side = Math.sign(ent.turnPull);
      _axis.set(Math.cos(ent.heading) * side * Math.cos(roll), Math.sin(roll), -Math.sin(ent.heading) * side * Math.cos(roll));
      _axis.addScaledVector(_bz, _by.dot(_bz) * 0.6).normalize();
      _by.multiplyScalar(1 - hard).addScaledVector(_axis, hard).normalize();
    }
  } else if (crouched(ent) || (ent.state === 'ground' && ent.landing >= 0)) {
    const pitch = crouched(ent) ? crouchPitch(ent) : HERO_MOVES.tilt.heroLanding;
    _by.set(0, Math.cos(pitch), 0).addScaledVector(_bz, Math.sin(pitch));
  } else {
    // (on foot: tipped forward into a walk or a run; skidding out of a landing, turned side on)
    if (ent.state === 'ground' && ent.brake.time >= 0 && ent.brake.hand) {
      const turned = 1 - smoothstep01((ent.brake.time - SKID_TIME * 0.6) / (SKID_TIME * 0.4));
      const yaw = ent.heading + ent.brake.hand * SKID_TURN * turned;
      // (and leaning back against the web)
      const back = Math.tan(SKID_LEAN) * turned;
      _by.set(-Math.sin(ent.heading) * back, 1, -Math.cos(ent.heading) * back);
      _bz.set(Math.sin(yaw), 0, Math.cos(yaw));
    } else _by.set(0, 1, 0);
    _by.addScaledVector(_bz, Math.tan(ent.gaitPitch)).normalize();
  }
  _bx.crossVectors(_by, _bz);
  if (_bx.lengthSq() < 1e-6) _bx.set(Math.cos(ent.heading), 0, -Math.sin(ent.heading));
  _bx.normalize();
  _bz.crossVectors(_bx, _by).normalize();
  _m.makeBasis(_bx, _by, _bz);
  out.setFromRotationMatrix(_m);
  if (ent.gliding) {
    // banked into a turn, the inside wing down
    out.multiply(_qSpin.setFromAxisAngle(_axis.set(0, 1, 0), -ent.glideBank * 0.5));
  } else if (Math.abs(ent.bank) > 1e-3 && !ent.diving && !(ent.state === 'swing' && web.style === SWING_BOTH_HANDS && !web.double)) {
    // leaning into a turn (in the air and on a web; a little, running)
    out.multiply(_qSpin.setFromAxisAngle(_axis.set(0, 0, 1), -ent.bank * (1 - hardTurn(ent))));
  }
  return out;
}

// Turns a rotation towards another by a damped spring (`spin`, its speed: rad/s about each axis): it sets off and
// arrives smoothly, whatever is asked of it from one moment to the next
const _qErr = new THREE.Quaternion();
const _errAxis = new THREE.Vector3();
function springTurn(q, spin, want, stiff, damping, h) {
  turnBetween(_errAxis, q, want);
  spin.addScaledVector(_errAxis, stiff * stiff * h).multiplyScalar(1 / (1 + 2 * damping * stiff * h));
  const angle = spin.length() * h;
  if (angle > 1e-7) q.premultiply(_qErr.setFromAxisAngle(_errAxis.copy(spin).normalize(), angle)).normalize();
}
// (the turn from one to the other, the short way: its axis, as long as its angle)
function turnBetween(out, from, to) {
  _qErr.copy(from).invert().premultiply(to);
  if (_qErr.w < 0) _qErr.set(-_qErr.x, -_qErr.y, -_qErr.z, -_qErr.w);
  const n = Math.hypot(_qErr.x, _qErr.y, _qErr.z);
  return out.set(_qErr.x, _qErr.y, _qErr.z).multiplyScalar(n > 1e-8 ? 2 * Math.atan2(n, _qErr.w) / n : 0);
}

// Where a turn of a trick has got to, `u` of the way through it: a smooth way through its points that never goes past
// one and doesn't stop at each (`carries`: it starts already going). In radians
function turnAt(points, u, carries) {
  const n = points.length;
  if (u >= 1) return points[n - 1][1] * Math.PI / 180;
  let i = 1;
  while (i < n - 2 && u > points[i + 1][0]) i++;
  const [t0, a0] = points[i], [t1, a1] = points[i + 1];
  const slope = (k) => (points[k + 1][1] - points[k][1]) / (points[k + 1][0] - points[k][0]);
  const at = (k) => {
    if (k === n - 1) return 0;
    if (k === 1) return carries ? slope(1) * TRICK_CARRY : 0;
    const a = slope(k - 1), b = slope(k);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  };
  const h = t1 - t0, x = Math.max(0, (u - t0) / h), x2 = x * x, x3 = x2 * x;
  return ((2 * x3 - 3 * x2 + 1) * a0 + (x3 - 2 * x2 + x) * h * at(i) + (3 * x2 - 2 * x3) * a1 + (x3 - x2) * h * at(i + 1)) * Math.PI / 180;
}

// Turns his whole body to where it's wanted, `rate` how quickly (1/s), with any trick laid on top of that. Throwing a
// web, landing or opening his wings part way through one, he comes out of it: each of its turns on round to the next
// whole one if he's past the worst of it, or back to the one before
const TUMBLE_BACK = 1.6;         // rad: broken off before this far round, he goes back
const TURN = Math.PI * 2;
function turnBody(ent, want, rate, dt) {
  const T = ent.tumble;
  // (off a web, he keeps the attitude and the turn it left him with, and only comes round to how he'd fly as he opens
  // out: leaning forward into his flight at once would fight the way he's going over)
  if (ent.flip < 1 && !TRICKS[ent.trick].upright) rate *= mix(0.2, 1, smoothstep01((ent.flip - 0.35) / 0.5));
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) springTurn(ent.carryQuat, ent.carrySpin, want, rate * 2, 1, Math.min(left, 1 / 60));
  if (ent.flip < 1 && ent.state === 'air' && !ent.gliding && !ent.diving && ent.web.phase === 'none') {
    // (one begun before he was out of the last: from however that has him now)
    if (T.on ? T.trick !== ent.trick || ent.flip < T.at : tumbling(T)) { tumble(ent.carryQuat, T); endTumble(T); }
    const { turn, carries, flails } = TRICKS[ent.trick];
    T.trick = ent.trick;
    T.side = ent.trickSide;
    T.at = ent.flip;
    for (let i = 0; i < turn.length; i++) {
      const angle = turnAt(turn[i], ent.flip, carries) * (flails ? 0.8 + 0.3 * ((ent.trickSeed * 7.3 + i * 0.41) % 1) : 1);
      T.speed[i] = T.on && dt > 1e-4 ? (angle - T.angle[i]) / dt : 0;
      T.angle[i] = angle;
    }
    T.on = true;
  } else if (T.on) {
    T.on = false;
    ent.flip = 1;
    const { turn } = TRICKS[T.trick];
    for (let i = 0; i < turn.length; i++) {
      const end = turn[i][turn[i].length - 1][1] * Math.PI / 180, way = Math.sign(end);
      T.to[i] = way * Math.min(Math.abs(end), Math.max(0, Math.floor((T.angle[i] * way + TURN - TUMBLE_BACK) / TURN)) * TURN);
    }
  }
  if (!T.on && tumbling(T)) {
    let still = true;
    for (let i = 0; i < T.angle.length; i++) {
      for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        T.speed[i] = (T.speed[i] + (T.to[i] - T.angle[i]) * TUMBLE_OUT * TUMBLE_OUT * h) / (1 + 2 * TUMBLE_OUT * h);
        T.angle[i] += T.speed[i] * h;
      }
      if (Math.abs(T.to[i] - T.angle[i]) > 0.002 || Math.abs(T.speed[i]) > 0.05) still = false;
    }
    if (still) endTumble(T);
  }
  tumble(ent.bodyQuat.copy(ent.carryQuat), T);
  const whirl = whirled(ent.second);
  if (whirl) ent.bodyQuat.multiply(_qErr.setFromAxisAngle(_errAxis.set(0, 1, 0), whirl));
}
function tumbling(T) {
  return T.angle[0] !== 0 || T.angle[1] !== 0 || T.angle[2] !== 0;
}
function endTumble(T) {
  T.on = false;
  for (const a of [T.angle, T.speed, T.to]) a.fill(0);
}
function tumble(q, T) {
  const { turn } = TRICKS[T.trick];
  for (let i = 0; i < turn.length; i++) {
    if (T.angle[i] === 0) continue;
    const axis = turn[i][0];
    _axis.set(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
    q.multiply(_qSpin.setFromAxisAngle(_axis, axis === 'x' ? T.angle[i] : T.angle[i] * T.side));
  }
  return q;
}
// (how far from upright a trick has him, rad)
const _qTumbled = new THREE.Quaternion();
function tumbled(ent) {
  if (!tumbling(ent.tumble)) return 0;
  return 2 * Math.acos(Math.min(1, Math.abs(tumble(_qTumbled.set(0, 0, 0, 1), ent.tumble).w)));
}

// Where the pelvis sits relative to the simulated position (the feet, on the ground): crouched on landing, close
// to the facade when crawling, a leg's length out from it when running along it
function pelvisOffset(ent, out) {
  const w = ent.wall;
  if (ent.state === 'wall') {
    // (crawling, his hips 0.3 m off the wall; perched, as near it as the perch says; and swung out from it in
    // between, to bring his knees and feet round clear of it)
    const turned = smoothstep01(w.perchTurn);
    // (...and pulled along it by a web, as far further out as the pull's settings hold him)
    const yaw = wallYaw(w);
    const back = mix(0.12, WALL_GAP - HERO_MOVES.wallPerch.out, turned) - 0.3 * Math.sin(Math.PI * turned) - wallZipLift(ent, 'out');
    return out.set(Math.sin(yaw) * back, 1.0, Math.cos(yaw) * back);
  }
  // (the feet's placing moves him in or out to the wall's face from here: see plantFeet)
  if (ent.state === 'wallrun') return out.set(w.nx * 0.1, 1.0, w.nz * 0.1);
  if (crouched(ent)) return out.set(0, CROUCH_PELVIS, 0);
  return out.set(0, PELVIS_HEIGHT - (ent.body.idle <= 0.25 ? 0 : ent.crouch * 0.3), 0);
}

// The lowest point of his feet (heels and toes) along the direction (nx, ny, nz), as the rig is posed
const _sole = new THREE.Vector3();
const _soleQ = new THREE.Quaternion();
function lowestSole(rig, nx, ny, nz) {
  return Math.min(footLow(rig, 0, nx, ny, nz), footLow(rig, 1, nx, ny, nz));
}
// (one foot's: 0 the left, 1 the right)
function footLow(rig, i, nx, ny, nz) {
  const a = rig.pose;
  const bone = i === 0 ? PERSON_BONES.FOOT_L : PERSON_BONES.FOOT_R;
  const o = bone * 8;
  const ankle = rig.bind[bone];
  let low = Infinity;
  _soleQ.set(a[o], a[o + 1], a[o + 2], a[o + 3]);
  for (let k = 0; k < 2; k++) {
    _sole.set(ankle.x, 0, ankle.z + (k === 0 ? -0.07 : 0.2) * FOOT.long).multiplyScalar(a[o + 7]).applyQuaternion(_soleQ);
    low = Math.min(low, (_sole.x + a[o + 4]) * nx + (_sole.y + a[o + 5]) * ny + (_sole.z + a[o + 6]) * nz);
  }
  return low;
}

// Puts his feet on what he stands on: the posed body is moved along the surface's normal until its lowest foot is on
// the surface (the floor at his feet, plus the height of a running stride's flight; on a wall, its face). Angles alone
// can't do it: how far the pelvis is from the floor depends on how the legs are bent at that moment. `amount` eases it
// in after a landing
const WALL_GAP = 0.42; // how far out from a wall's face his simulated position is held (the collision radius)
function plantFeet(ent, model, amount, dt) {
  const p = ent.position;
  let nx = 0, ny = 1, nz = 0, surface = p.y;
  if (ent.state === 'wallrun') {
    nx = ent.wall.nx; ny = 0; nz = ent.wall.nz;
    surface = p.x * nx + p.z * nz - WALL_GAP;
  }
  // Running, following his feet exactly makes him bob with every bend of his legs. So his body glides at a level
  // instead (the highest his feet ask for, so that they never sink into the floor: they skim just over it in between)
  // and follows the feet's rise and fall only by the share ent.footBob
  const exact = surface - lowestSole(model.rig, nx, ny, nz);
  if (ent.footBob >= 1) ent.plantLevel = exact;
  else ent.plantLevel += (exact - ent.plantLevel) * (1 - Math.exp(-dt * (exact > ent.plantLevel ? 40 : 1.5)));
  let shift = (mix(ent.plantLevel, exact, ent.footBob) + ent.footLift) * amount;
  // On the ground his stride says how high his hips are over the floor, and his feet are brought to it after (placeStride)
  const on = ent.stride.on;
  if (on > 0) {
    readBone(model.rig, PERSON_BONES.PELVIS, _legTurn, _legA);
    shift = mix(shift, surface + ent.stride.hips + HIPS_UP - ent.stride.sunk - _legA.y, on);
  }
  liftBody(model, nx * shift, ny * shift, nz * shift);
}
const HIPS_UP = 0.04;            // m: his pelvis over the joints of his legs

// ---- His stride on the floor. Each foot goes where the stride has it (footAt), seen from him, but one that's down is held
// to the spot on the floor where it came down, whichever way he turns, speeds up or slows down meanwhile: what comes of that,
// how far it is from where the stride alone would have it (`off`), he makes up as it next swings through. Coming into it
// (from standing, or a landing) he starts from wherever his feet are, the same way
const STRIDE_HELD = 0.3;         // m: how far off a foot's held before it's dragged along
const STRIDE_APART = [0.085, 0.045]; // m: his feet to either side of his line, walking and running
const _stepQ = new THREE.Quaternion(), _stepToes = new THREE.Quaternion(), _stepAt = new THREE.Vector3(), _stepUp = new THREE.Vector3();
function placeStride(ent, model, dt) {
  const R = ent.stride, rig = model.rig, p = ent.position, G = HERO_MOVES.gait;
  const speed = Math.hypot(ent.velocity.x, ent.velocity.z), S = strideOf(ent, speed), was = R.was ? strideFor(R.speed, G, R.quickWas, R.runWas) : S, live = ent.body.idle <= 0.25;
  const fx = Math.sin(ent.heading), fz = Math.cos(ent.heading);
  // (leaning over into a turn, or back against stopping, his feet are out the other way from under him)
  _stepUp.set(0, 1, 0).applyQuaternion(ent.bodyQuat);
  const out = -(_stepUp.x * fz - _stepUp.z * fx) * 0.85, on = -(_stepUp.x * fx + _stepUp.z * fz - Math.sin(ent.gaitPitch + ent.body.lean)) * 0.85 - Math.sin(ent.body.lean) * 0.4;
  const held = STRIDE_HELD + 0.35 * ent.still.share; // (he may have had a leg right out as he stood about: it's drawn in, not put there at once)
  for (let i = 0; i < 2; i++) {
    const f = R.feet[i], u = strideAt(ent.runPhase, i);
    if (i === 0) R.turned = R.was ? Math.min(1, R.turned + dt * 9) : 0;
    footAt(S, G, u, R.hips, _step);
    readBone(rig, PERSON_BONES[LEG_BONES[i][2]], _legQ[0], _legA);
    const aside = (i === 0 ? 1 : -1) * mix(STRIDE_APART[0], STRIDE_APART[1], S.run) + out;
    const x = p.x + fx * on + fz * aside, z = p.z + fz * on - fx * aside; // (the line this foot goes along, under his hips)
    if (!live || !f.set) { f.off.set(0, 0, 0); f.down = false; f.yaw = ent.heading; }
    else if (!R.was) {
      f.off.set(f.at.x - x - fx * _step.z, f.at.y - p.y - _step.y, f.at.z - z - fz * _step.z);
      if (f.off.length() > 1.2) f.off.set(0, 0, 0); // (put somewhere else altogether)
      f.down = false;
    }
    // (a leg that was up as he stood about is put down, not dropped)
    f.off.y *= Math.exp(-dt * (ent.still.share > 0 && f.off.y > 0.03 ? 7 : f.off.y < 0 && !_step.down ? 40 : ent.groundTime < 0.12 && ent.stride.quick > 1.1 ? 50 : 16));
    let rise = 0;
    if (live && _step.down) {
      if (!f.down) { f.down = true; f.x = x + fx * _step.flat + f.off.x; f.z = z + fz * _step.flat + f.off.z; }
      f.off.x = f.x - x - fx * _step.flat; f.off.z = f.z - z - fz * _step.flat;
      const far = Math.hypot(f.off.x, f.off.z);
      if (far > held) { const k = held / far; f.off.x *= k; f.off.z *= k; f.x = x + fx * _step.flat + f.off.x; f.z = z + fz * _step.flat + f.off.z; }
      f.yaw = ent.heading + Math.max(-0.7, Math.min(0.7, angleDiff(f.yaw, ent.heading)));
    } else if (live) {
      f.down = false;
      // (his pace changing changes how the foot swings, but not where it is)
      footAt(was, G, u, R.hips, _stepWas);
      f.off.x += fx * (_stepWas.z - _step.z); f.off.z += fz * (_stepWas.z - _step.z); f.off.y += _stepWas.y - _step.y;
      const left = Math.max(1e-3, (1 - u) * S.far / Math.max(speed, 0.3)), k = Math.exp(-dt * Math.max(9, 3 / left));
      f.off.x *= k; f.off.z *= k;
      f.yaw = ent.heading + angleDiff(f.yaw, ent.heading) * k;
      // (one with further to go than its stride has it steps higher to get there, and never through the floor)
      rise = Math.min(0.05, Math.hypot(f.off.x, f.off.z) * 0.2);
    }
    f.rise += (rise - f.rise) * (1 - Math.exp(-dt * 22));
    const over = f.rise + (live && !_step.down ? Math.max(0, rolled(_step.pitch, _stepWas).y - _step.y - f.off.y - f.rise) : 0);
    _stepAt.set(x + Math.sin(f.yaw) * (_step.z - _step.flat) + fx * _step.flat + f.off.x, p.y + _step.y + f.off.y + over, z + Math.cos(f.yaw) * (_step.z - _step.flat) + fz * _step.flat + f.off.z);
    f.pitch = _step.pitch; f.toes = _step.toes;
    // (at once: he starts from where they are. Shaping it in the editor, as much as he's in his stride)
    const share = live && f.set ? 1 : R.on;
    moveFoot(rig, i, _stepAt.sub(_legA).multiplyScalar(share), _stepQ.setFromAxisAngle(_legAxis.set(0, 1, 0), f.yaw).multiply(_legTurn.setFromAxisAngle(_legB.set(1, 0, 0), _step.pitch)),
      _stepToes.setFromAxisAngle(_legAxis, f.yaw).multiply(_legTurn.setFromAxisAngle(_legB, _step.toes)), Math.max(R.on, live ? R.turned : 0));
  }
  R.was = R.on > 0;
  R.speed = speed; R.quickWas = R.quick; R.runWas = S.run;
}
// How much of him's in his stride, and how far his legs have given under him to a landing
function takeStride(ent, dt) {
  const R = ent.stride, going = ent.state === 'ground' ? ent.gaitShare : 0;
  R.on = ent.state !== 'ground' || ent.brake.time >= 0 || ent.landing >= 0 || ent.settle.time >= 0 || ent.perch.on || edging(ent) ? 0 : ent.body.idle > 0.25 ? going : R.on + (going - R.on) * (1 - Math.exp(-dt * 22));
  if (R.on < 0.004) R.on = 0;
  R.low *= Math.exp(-dt * 5.5);
  R.sunk = _forced ? 0.42 * given(ent) * (ent.body.giveLegs ?? 1) + R.low : 0;
  const turning = ent.state === 'ground' ? Math.max(-0.55, Math.min(0.55, ent.turnRate * 0.16)) : 0;
  R.look += (turning - R.look) * (1 - Math.exp(-dt * 9));
}
// His hips go with his legs: round with the one that's swinging forward, down a little on that side, and over onto the
// foot that's down. His chest and his legs are turned back by as much, so only his hips are seen to. (And standing about, as
// that has them)
const _strideHips = { x: 0, y: 0, z: 0 }, _strideTurn = new THREE.Quaternion(), _strideBack = new THREE.Quaternion(), _strideKeep = new THREE.Quaternion();
const _strideJoints = { spine: { x: 0, y: 0, z: 0 }, hipL: { x: 0, y: 0, z: 0 }, hipR: { x: 0, y: 0, z: 0 } };
function strideHips(ent, pelvis) {
  const on = ent.stride.on, about = ent.still.share, idle = ent.still.now;
  if (on <= 0 && about <= 0) return false;
  const S = strideOf(ent, Math.hypot(ent.velocity.x, ent.velocity.z)), turn = armsAt(S, ent.runPhase), over = Math.cos(turn);
  // (jogging they're quiet: it's his legs that do the work)
  _strideHips.y = -mix(0.08, mix(0.09, 0.17, S.fast), S.run) * Math.sin(turn) * on;
  _strideHips.z = -mix(0.042, mix(0.032, 0.075, S.fast), S.run) * over * on;
  _strideKeep.copy(ent.bodyQuat);
  quatOfAngles(_strideTurn, _strideHips);
  if (about > 0) {
    _strideHips.x = idle[IDLE_HIPS] * about; _strideHips.y = idle[IDLE_HIPS + 1] * about; _strideHips.z = idle[IDLE_HIPS + 2] * about;
    _strideTurn.multiply(quatOfAngles(_strideBack, _strideHips));
    _strideHips.x = 0;
  }
  _strideBack.copy(_strideTurn).invert();
  ent.bodyQuat.multiply(_strideTurn);
  for (const name in _strideJoints) {
    const j = ent.pose[name], k = _strideJoints[name];
    k.x = j.x; k.y = j.y; k.z = j.z;
    anglesOfQuat(j, quatOfAngles(_legTurn, j).premultiply(_strideBack));
  }
  const sway = -mix(0.016, mix(0.004, 0.012, S.fast), S.run) * over * on + idle[IDLE_HIPS + 3] * about, ahead = idle[IDLE_HIPS + 4] * about;
  pelvis.x += Math.cos(ent.heading) * sway + Math.sin(ent.heading) * ahead; pelvis.z += Math.cos(ent.heading) * ahead - Math.sin(ent.heading) * sway;
  return true;
}
function restoreHips(ent) {
  ent.bodyQuat.copy(_strideKeep);
  for (const name in _strideJoints) { const j = ent.pose[name], k = _strideJoints[name]; j.x = k.x; j.y = k.y; j.z = k.z; }
}
// Moves the whole posed body
function liftBody(model, x, y, z) {
  const a = model.rig.pose;
  for (let b = 0; b < 15; b++) {
    a[b * 8 + 4] += x;
    a[b * 8 + 5] += y;
    a[b * 8 + 6] += z;
  }
  for (const hand of model.hands) hand.set(hand.x + x, hand.y + y, hand.z + z);
}

// Where his hips sit depends on what he's on (his feet on the floor, on a wall; crawling; hanging in the air), and now and
// then he's moved bodily in an instant, over a parapet or round a corner. Either way he's seen to go there, not to jump:
// whatever of it comes from one frame to the next is taken up over the next quarter second
const HIPS_EASE = 13;            // 1/s
const HIPS_EASE_MAX = 1.8;       // m: further than this he has been put somewhere else altogether
function easeHips(ent, model, dt) {
  const H = ent.hips;
  readBone(model.rig, PERSON_BONES.PELVIS, _legTurn, _legA);
  _legA.sub(ent.position);
  _legA.y += _lagged; // (a jump's push isn't something to ease: his feet are still on the ground)
  if (!H.state) {
    H.off.set(0, 0, 0); H.speed.set(0, 0, 0);
  } else if (H.state !== ent.state || ent.jolt.lengthSq() > 0) {
    H.off.copy(H.at).sub(ent.jolt).sub(_legA);
    if (H.off.length() > HIPS_EASE_MAX) H.off.set(0, 0, 0);
  }
  H.state = ent.state;
  ent.jolt.set(0, 0, 0);
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    H.speed.addScaledVector(H.off, -HIPS_EASE * HIPS_EASE * h).multiplyScalar(1 / (1 + 2 * HIPS_EASE * h));
    H.off.addScaledVector(H.speed, h);
  }
  H.at.addVectors(_legA, H.off);
  if (H.off.lengthSq() > 1e-8) liftBody(model, H.off.x, H.off.y, H.off.z);
}

// Backing off as he draws a slingshot, he steps: a foot stays where it came down while his body moves on over it, then
// lifts and comes down again past where his pose would have it, the other one holding meanwhile. (The pose alone has
// both feet travel along with him, skating over the floor.) How fast he steps follows from how fast he's moving, so the
// steps come slower as the webs tighten. The legs are bent from the pose to reach the feet, after the body is placed;
// once he lets go, they ease back into the pose
const LEG_BONES = [['THIGH_L', 'SHIN_L', 'FOOT_L', 'TOE_L'], ['THIGH_R', 'SHIN_R', 'FOOT_R', 'TOE_R']];
const _legQ = [0, 1, 2, 3].map(() => new THREE.Quaternion());
const _legP = [0, 1, 2, 3].map(() => new THREE.Vector3());
const _legWant = new THREE.Vector3();
const _legA = new THREE.Vector3();
const _legB = new THREE.Vector3();
const _legAxis = new THREE.Vector3();
const _legTurn = new THREE.Quaternion();
const _ankles = [new THREE.Vector3(), new THREE.Vector3()], _posed = [new THREE.Vector3(), new THREE.Vector3()];
const _qFoot = new THREE.Quaternion();
function readBone(rig, bone, q, at) {
  const a = rig.pose, o = bone * 8;
  q.set(a[o], a[o + 1], a[o + 2], a[o + 3]);
  at.copy(rig.bind[bone]).applyQuaternion(q).multiplyScalar(a[o + 7]);
  at.x += a[o + 4]; at.y += a[o + 5]; at.z += a[o + 6];
}
// Moves one ankle by `off` from where the pose has it: the knee bends as far as that takes, the way it bends in the
// pose, and the leg turns at the hip; the foot stays at the angle it was, or goes `share` of the way to the one it's given
// (its toes to theirs)
function moveFoot(rig, i, off, foot = null, toes = null, share = 1) {
  const bones = LEG_BONES[i];
  for (let k = 0; k < 4; k++) readBone(rig, PERSON_BONES[bones[k]], _legQ[k], _legP[k]);
  const [hip, knee, ankle, toe] = _legP;
  _legWant.copy(ankle).add(off);
  const thigh = hip.distanceTo(knee), shin = knee.distanceTo(ankle);
  const reach = Math.max(Math.abs(thigh - shin) + 0.01, Math.min((thigh + shin) * 0.998, hip.distanceTo(_legWant)));
  // (the knee: always forwards, however straight the pose has it)
  _legA.subVectors(knee, hip); _legB.subVectors(ankle, knee);
  _legAxis.set(1, 0, 0).applyQuaternion(_legQ[0]);
  const bent = Math.atan2(_legWant.copy(_legA).cross(_legB).dot(_legAxis), _legA.dot(_legB));
  const bend = Math.PI - Math.acos(Math.max(-1, Math.min(1, (thigh * thigh + shin * shin - reach * reach) / (2 * thigh * shin))));
  _legWant.copy(ankle).add(off);
  _legTurn.setFromAxisAngle(_legAxis, bend - bent);
  _legB.applyQuaternion(_legTurn);
  _legQ[1].premultiply(_legTurn);
  // (the hip)
  _legA.subVectors(knee, hip);
  _legWant.sub(hip).normalize();
  _legTurn.setFromUnitVectors(_legAxis.copy(_legA).add(_legB).normalize(), _legWant);
  _legQ[0].premultiply(_legTurn);
  _legQ[1].premultiply(_legTurn);
  _legA.applyQuaternion(_legTurn).add(hip);
  _legB.applyQuaternion(_legTurn).add(_legA);
  toe.sub(ankle);
  if (foot) { toe.applyQuaternion(_qFoot.copy(_legQ[2]).invert()); _legQ[2].slerp(foot, share); _legQ[3].slerp(toes, share); toe.applyQuaternion(_legQ[2]); }
  toe.add(_legB);
  rig.writeBone(PERSON_BONES[bones[0]], _legQ[0], hip);
  rig.writeBone(PERSON_BONES[bones[1]], _legQ[1], _legA);
  rig.writeBone(PERSON_BONES[bones[2]], _legQ[2], _legB);
  rig.writeBone(PERSON_BONES[bones[3]], _legQ[3], toe);
}
// Standing, he does the same: come to a stop, or turned on the spot, his feet stay where they were, and then step into his
// stance one after the other
const STAND_STEP = { time: 0.2, lift: 0.05, at: 0.045, turned: 0.5 };
const SLING_STEP = { time: SLING_STEP_TIME, lift: SLING_STEP_LIFT, at: SLING_STEP_AT, turned: Infinity };
const IDLE_LIFTED = 0.008;       // m: a foot this far up is in the air
const _idleUp = [0, 0];
function standsStill(ent) {
  return ent.state === 'ground' && !edging(ent) && ent.body.idle <= 0.25 && (ent.settle.time >= 0 || Math.hypot(ent.velocity.x, ent.velocity.z) < 0.05) && !ent.perch.on && !ent.perch.going && ent.brake.time < 0 && ent.landing < 0;
}
function stepFeet(ent, model, dt) {
  const F = ent.feet, rig = model.rig, still = !F.stepping && standsStill(ent), step = still ? STAND_STEP : SLING_STEP;
  if (still !== F.still) { F.still = still; F.placed = false; }
  if (!F.stepping && !still) {
    F.placed = false;
    for (let i = 0; i < 2; i++) {
      const off = F.each[i].off;
      if (off.lengthSq() < 1e-6) continue;
      off.multiplyScalar(Math.exp(-dt * 12));
      moveFoot(rig, i, off);
    }
    return;
  }
  // Where the pose has his feet
  for (let i = 0; i < 2; i++) readBone(rig, PERSON_BONES[LEG_BONES[i][2]], _legQ[0], _ankles[i]);
  const p = ent.position;
  // (standing about, where that has them: see below)
  const I = ent.still, about = still ? I.share : 0, sin = Math.sin(ent.heading), cos = Math.cos(ent.heading);
  for (let i = 0; i < 2; i++) {
    const a = _ankles[i], at = IDLE_FEET[i];
    _posed[i].copy(a);
    a.x = mix(a.x, p.x + cos * I.now[at] + sin * I.now[at + 1], about); a.z = mix(a.z, p.z + cos * I.now[at + 1] - sin * I.now[at], about);
  }
  const midX = (_ankles[0].x + _ankles[1].x) * 0.5, midZ = (_ankles[0].z + _ankles[1].z) * 0.5;
  if (!F.placed) {
    F.placed = true;
    F.since = 1;
    F.sink = F.vx = F.vz = 0;
    for (let i = 0; i < 2; i++) {
      // (from where they were a moment ago, one that was in the air coming down)
      const f = F.each[i], was = ent.stride.feet[i], from = still && was.set ? was.at : _ankles[i];
      f.x = from.x; f.z = from.z; f.t = -1; f.yaw = still && was.set ? was.yaw : ent.heading; f.pitch = still ? was.pitch : 0; f.toes = still ? was.toes : 0; f.high = still && was.set ? Math.max(0, was.at.y - p.y - rolled(f.pitch, _step).y) : 0;
    }
    F.midX = midX; F.midZ = midZ;
    F.out[0] = F.out[1] = 0;
  }
  // Standing about, a foot goes along with its own movement there, and how far off it was stays as it was while it's on the floor:
  // it's made up in the air, or by a step of its own if it's too far
  const up = _idleUp;
  for (let i = 0; i < 2; i++) {
    const f = F.each[i], at = IDLE_FEET[i], home = _ankles[i], out = I.now[at + 3] * about;
    up[i] = I.now[at + 2] * about;
    if (!still) { F.out[i] = 0; continue; }
    f.yaw -= out - F.out[i] - I.moved[at + 3] * about;
    F.out[i] = out;
    if (f.t >= 0 || about <= 0) continue;
    f.x += (cos * I.moved[at] + sin * I.moved[at + 1]) * about; f.z += (cos * I.moved[at + 1] - sin * I.moved[at]) * about;
    if (up[i] > IDLE_LIFTED) {
      const k = 1 - Math.exp(-dt * 7);
      f.x += (home.x - f.x) * k; f.z += (home.z - f.z) * k; f.yaw -= angleDiff(f.yaw, ent.heading) * k;
    }
  }
  const lifted = up[0] > IDLE_LIFTED || up[1] > IDLE_LIFTED;
  // ...and how fast that's moving over the floor: with him, less what leaning back puts his feet further ahead of him
  // (evened out a little, so a foot on its way doesn't change its mind)
  const even = 1 - Math.exp(-dt * 14);
  if (dt > 0) {
    F.vx += ((midX - F.midX) / dt - F.vx) * even;
    F.vz += ((midZ - F.midZ) / dt - F.vz) * even;
  }
  const vx = F.vx, vz = F.vz;
  F.midX = midX; F.midZ = midZ;
  // The foot furthest from where it should be goes next, once the other has been down a moment
  if (F.each[0].t < 0 && F.each[1].t < 0) {
    F.since += dt;
    const far = F.each.map((f, i) => Math.max(Math.hypot(f.x - _ankles[i].x, f.z - _ankles[i].z), still ? Math.abs(angleDiff(f.yaw, ent.heading)) * step.at / step.turned : 0));
    const next = far[0] > far[1] ? 0 : 1;
    if (F.since > SLING_STEP_GAP && far[next] > step.at && !lifted && !(ent.settle.time >= 0 && ent.settle.time < SETTLE_HOLD)) {
      const f = F.each[next];
      f.t = 0; f.fromX = f.x; f.fromZ = f.z; f.fromYaw = f.yaw;
    }
  }
  const rx = -Math.cos(ent.heading), rz = Math.sin(ent.heading); // (his right)
  for (let i = 0; i < 2; i++) {
    const f = F.each[i], home = _ankles[i], other = F.each[1 - i];
    let lift = 0;
    if (f.t >= 0) {
      f.t = Math.min(1, f.t + dt / step.time);
      // It comes down as far past where the pose will have it by then as that moves on in half the time the foot's to
      // stay down, so on average it's where the pose wants it while it holds him
      const lead = still ? 0 : step.time * (1.5 - f.t) + SLING_STEP_GAP;
      let toX = home.x + vx * lead, toZ = home.z + vz * lead;
      // (never across the other one)
      const s = i === 0 ? -1 : 1;
      const apart = ((toX - other.x) * rx + (toZ - other.z) * rz) * s;
      if (apart < SLING_STEP_APART) { toX += rx * s * (SLING_STEP_APART - apart); toZ += rz * s * (SLING_STEP_APART - apart); }
      const u = smoothstep01(f.t);
      f.x = mix(f.fromX, toX, u); f.z = mix(f.fromZ, toZ, u);
      if (still) f.yaw = ent.heading + angleDiff(f.fromYaw, ent.heading) * (1 - u);
      lift = step.lift * Math.sin(Math.PI * f.t);
      if (f.t >= 1) { f.t = -1; F.since = 0; }
    }
    if (still) {
      const k = Math.exp(-dt * (ent.settle.time >= 0 && ent.settle.time < SETTLE_DOWN ? 34 : 14));
      f.high *= k; f.pitch *= k; f.toes *= k;
      lift += f.high + rolled(f.pitch, _step).y - rolled(0, _leg).y;
      f.yaw = ent.heading + Math.max(-0.9, Math.min(0.9, angleDiff(f.yaw, ent.heading)));
    } else f.yaw = ent.heading;
    // (and each flat on the floor, where the pose might have one a little off it)
    f.off.set(f.x - _posed[i].x, p.y + lift - footLow(rig, i, 0, 1, 0), f.z - _posed[i].z);
    if (about > 0) {
      const pitch = I.now[IDLE_FEET[i] + 4];
      f.off.y = mix(f.off.y, p.y + lift + I.now[IDLE_FEET[i] + 2] + rolled(pitch, _step).y - _posed[i].y, about);
    }
  }
  // A long step takes his hips down with it, as far as the leg needs to reach the foot with its knee still a little bent
  let sink = 0;
  for (let i = 0; i < 2; i++) {
    const bones = LEG_BONES[i];
    for (let k = 0; k < 3; k++) readBone(rig, PERSON_BONES[bones[k]], _legQ[k], _legP[k]);
    const [hip, knee, ankle] = _legP;
    const leg = (hip.distanceTo(knee) + knee.distanceTo(ankle)) * (still ? 0.997 : 0.965);
    _legWant.copy(ankle).add(F.each[i].off).sub(hip);
    const across = Math.hypot(_legWant.x, _legWant.z);
    sink = Math.max(sink, -_legWant.y - Math.sqrt(Math.max(0, leg * leg - across * across)));
  }
  F.sink += (Math.min(0.25, sink) - F.sink) * (1 - Math.exp(-dt * (sink > F.sink ? 40 : 6)));
  liftBody(model, 0, -F.sink, 0);
  for (let i = 0; i < 2; i++) {
    const f = F.each[i];
    f.off.y += F.sink;
    if (!still) { moveFoot(rig, i, f.off); continue; }
    readBone(rig, PERSON_BONES[LEG_BONES[i][2]], _stepQ, _legA);
    readBone(rig, PERSON_BONES[LEG_BONES[i][3]], _stepToes, _legA);
    _legTurn.setFromAxisAngle(_legAxis.set(0, 1, 0), angleDiff(f.yaw, ent.heading));
    _stepQ.premultiply(_legTurn); _stepToes.premultiply(_legTurn);
    if (about > 0) {
      // (turned as it's turned there, whatever the leg over it does)
      const at = IDLE_FEET[i], yaw = f.yaw + I.now[at + 3];
      _stepQ.slerp(_legTurn.setFromAxisAngle(_legAxis, yaw).multiply(_qFoot.setFromAxisAngle(_legB.set(1, 0, 0), I.now[at + 4])), about);
      _stepToes.slerp(_legTurn.setFromAxisAngle(_legAxis, yaw).multiply(_qFoot.setFromAxisAngle(_legB, I.now[at + 5])), about);
    }
    _legAxis.set(1, 0, 0);
    moveFoot(rig, i, f.off, _stepQ.multiply(_legTurn.setFromAxisAngle(_legAxis, f.pitch)), _stepToes.multiply(_legTurn.setFromAxisAngle(_legAxis, f.toes)));
    ent.stride.feet[i].yaw = f.yaw + F.out[i];
  }
}

// Drawing a slingshot, each forearm lies along its own web, wherever that is stuck: it's the web's pull that holds it
// there. Undrawn the whole arm is out straight along it; as he draws, his elbow comes back and out to where his pose has
// it. Solved last, from where his shoulders have ended up; letting go, his arms ease from there into what comes next
const WEB_ARM_TURN = 0.11;    // s: an arm comes round to a new web
const WEB_ARM_OUT = 0.45;     // rad: how far out to its side a web is for the elbow to be just where the pose has it...
const WEB_ARM_FOLLOW = 0.6;   // ...and how much of the way it follows one that's further round
const WEB_ARM_BEND = 2.45;    // rad: the most an elbow bends
const ARM_BONES = [['UPPER_ARM_L', 'FOREARM_L'], ['UPPER_ARM_R', 'FOREARM_R']];
const _armQ = [0, 1].map(() => new THREE.Quaternion());
const _armS = new THREE.Vector3();
const _armE = new THREE.Vector3();
const _armU = new THREE.Vector3();
const _armF = new THREE.Vector3();
const _armUWant = new THREE.Vector3();
const _armFWant = new THREE.Vector3();
const _armLine = new THREE.Vector3();
const _armV = new THREE.Vector3();
const _armTurn = new THREE.Quaternion();
const _armPart = new THREE.Quaternion();
const _armBack = new THREE.Quaternion();
// `out` = the direction `share` of the way round from `a` to `b` (unit vectors)
function turnTowards(out, a, b, share) {
  _armPart.identity().slerp(_armTurn.setFromUnitVectors(a, b), share);
  return out.copy(a).applyQuaternion(_armPart).normalize();
}
function armsToWebs(ent, model, dt) {
  const A = ent.webArms, sling = ent.sling, rig = model.rig;
  const on = sling.phase !== 'none';
  A.weight = on ? Math.min(1, A.weight + dt / WEB_ARM_TURN) : A.weight * Math.exp(-dt * 10);
  if (A.weight < 0.01) { A.weight = 0; return; }
  const share = smoothstep01(A.weight), bent = slingLean(ent);
  readBone(rig, PERSON_BONES.CHEST, _legTurn, _armV);
  _armBack.copy(_legTurn).invert();
  for (let i = 0; i < 2; i++) {
    const arm = A.each[i], hand = model.hands[i], side = i === 0 ? 1 : -1;
    const upper = PERSON_BONES[ARM_BONES[i][0]], fore = PERSON_BONES[ARM_BONES[i][1]];
    readBone(rig, upper, _armQ[0], _armS);
    readBone(rig, fore, _armQ[1], _armE);
    _armU.subVectors(_armE, _armS); _armF.subVectors(hand, _armE);
    const upperLength = _armU.length(), foreLength = _armF.length();
    _armU.divideScalar(upperLength); _armF.divideScalar(foreLength);
    if (on) {
      // The way to the web from his shoulder, swinging round to it from where he pointed before if it's a new one
      _armLine.subVectors(sling.anchors[i], _armS);
      const distance = _armLine.length();
      _armLine.divideScalar(distance);
      if (arm.at.distanceToSquared(sling.anchors[i]) > 1) {
        arm.t = A.weight < 1 ? 1 : 0; // (the first one he comes to from his pose, by the weight)
        arm.from.copy(arm.now);
      }
      arm.at.copy(sling.anchors[i]);
      arm.t = Math.min(1, arm.t + dt / WEB_ARM_TURN);
      if (arm.t < 1) turnTowards(_armLine, arm.from, _armV.copy(_armLine), smoothstep01(arm.t));
      arm.now.copy(_armLine);
      // The upper arm: along that line undrawn, and drawn, as the pose has it, taken some of the way round with a web
      // that's further to one side
      const round = angleDiff(Math.atan2(_armLine.x, _armLine.z), ent.heading) - side * WEB_ARM_OUT;
      _armV.copy(_armU).applyQuaternion(_armTurn.setFromAxisAngle(UP, round * WEB_ARM_FOLLOW));
      turnTowards(_armUWant, _armLine, _armV, bent);
      // ...and the forearm from the elbow to the web itself
      _armLine.multiplyScalar(distance).addScaledVector(_armUWant, -upperLength).normalize();
      const bend = Math.acos(Math.max(-1, Math.min(1, _armUWant.dot(_armLine))));
      if (bend > WEB_ARM_BEND) turnTowards(_armUWant, _armV.copy(_armUWant), _armLine, 1 - WEB_ARM_BEND / bend);
      _armFWant.copy(_armLine);
      arm.upper.copy(_armUWant).applyQuaternion(_armBack);
      arm.fore.copy(_armFWant).applyQuaternion(_armBack);
    } else {
      _armUWant.copy(arm.upper).applyQuaternion(_legTurn);
      _armFWant.copy(arm.fore).applyQuaternion(_legTurn);
    }
    turnTowards(_armUWant, _armU, _armV.copy(_armUWant), share);
    turnTowards(_armFWant, _armF, _armV.copy(_armFWant), share);
    // Turn the upper arm there, and about its own length until the elbow bends the way the forearm goes
    _armTurn.setFromUnitVectors(_armU, _armUWant);
    _armQ[0].premultiply(_armTurn);
    _armQ[1].premultiply(_armTurn);
    _armF.applyQuaternion(_armTurn);
    _armLine.copy(_armFWant).addScaledVector(_armUWant, -_armFWant.dot(_armUWant));
    const bendy = _armLine.length();
    _armV.set(0, 0, 1).applyQuaternion(_armQ[0]);
    _armV.addScaledVector(_armUWant, -_armV.dot(_armUWant));
    const cos = _armV.dot(_armLine), sin = _armV.cross(_armLine).dot(_armUWant);
    _armTurn.setFromAxisAngle(_armUWant, Math.atan2(sin, cos) * smoothstep01(bendy / 0.5));
    _armQ[0].premultiply(_armTurn);
    _armQ[1].premultiply(_armTurn);
    _armF.applyQuaternion(_armTurn).normalize();
    _armQ[1].premultiply(_armTurn.setFromUnitVectors(_armF, _armFWant));
    _armE.copy(_armS).addScaledVector(_armUWant, upperLength);
    rig.writeBone(upper, _armQ[0], _armS);
    rig.writeBone(fore, _armQ[1], _armE);
    hand.copy(_armE).addScaledVector(_armFWant, foreLength);
  }
}

// What each hand's doing (hero-body.js: HANDS): pressing the button in its palm as it shoots a web, closed round one it's
// holding, flat on a wall or thrown open in the air, loosely closed at a run, or just hanging. It goes from one to the
// next in a blink, by way of what's between
const HAND_PACE = 16; // a second
function handShape(ent, i) {
  const { web, zip, sling, brake } = ent, lead = (web.side > 0 ? 0 : 1) === i;
  if (sling.phase !== 'none') return sling.flying[i] ? 'web' : 'grip';
  if (brake.time >= 0) return brake.hand === (i === 0 ? -1 : 1) ? 'splay' : 'grip';
  if (web.phase === 'shooting' && lead) return 'web';
  if (web.phase === 'attached' && !web.double && web.surgeShare > 0.5) {
    const at = surgeAt(web);
    return ((i === 0 ? 1 : -1) === at.side ? at.grip : at.caught) > 0.5 ? 'grip' : 'open';
  }
  if (web.phase === 'attached' && (lead || web.double)) return 'grip';
  if (zipWebOut(ent) && (zip.side > 0 ? 0 : 1) === i) return zip.time >= 0 ? 'web' : 'grip';
  if (ent.state === 'wall') return 'splay';
  if (ent.state === 'ground' || ent.state === 'wallrun') return Math.hypot(ent.velocity.x, ent.velocity.y, ent.velocity.z) > 3 ? 'loose' : 'relaxed';
  return 'open';
}
function shapeHands(ent, model, dt) {
  const ease = 1 - Math.exp(-dt * HAND_PACE);
  for (let i = 0; i < 2; i++) {
    const shape = handShape(ent, i), grip = model.grips[i];
    for (let n = 0; n < grip.length; n++) grip[n] += ((HAND_NAMES[n] === shape ? 1 : 0) - grip[n]) * ease;
  }
}

// Joint angles (nod, turn, tilt; applied in that order) as a rotation, and back
function quatOfAngles(out, e) {
  const c1 = Math.cos(e.x / 2), c2 = Math.cos(e.y / 2), c3 = Math.cos(e.z / 2);
  const s1 = Math.sin(e.x / 2), s2 = Math.sin(e.y / 2), s3 = Math.sin(e.z / 2);
  return out.set(s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3);
}
function anglesOfQuat(out, q) {
  const { x, y, z, w } = q;
  const m13 = 2 * (x * z + y * w);
  out.y = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.99999) {
    out.x = Math.atan2(-2 * (y * z - x * w), 1 - 2 * (x * x + y * y));
    out.z = Math.atan2(-2 * (x * y - z * w), 1 - 2 * (y * y + z * z));
  } else {
    out.x = Math.atan2(2 * (y * z + x * w), 1 - 2 * (x * x + z * z));
    out.z = 0;
  }
  return out;
}

// The rotations below are a shoulder's, in his chest's frame; an arm at rest hangs straight down
const _qArmNow = new THREE.Quaternion();
const _qArmPose = new THREE.Quaternion();
const _qArmAim = new THREE.Quaternion();
const _qChestNow = new THREE.Quaternion();
const _qChestBack = new THREE.Quaternion();
const _qPart = new THREE.Quaternion();
const _armDir = new THREE.Vector3();
const _armFrom = new THREE.Vector3();
const _armMid = new THREE.Vector3();
const _armTo = new THREE.Vector3();
const _armHand = new THREE.Vector3();
// An arm that has a long way round to go (up from his side to overhead, say) goes there in front of him and out to its
// own side, not behind his back or across him: where to head for first, going from the rotation `from` to `to` (and
// the direction halfway between two, by that way round)
function armHalfway(out, a, b, side, far) {
  _armHand.subVectors(b, a);
  const apart = Math.max(1e-6, _armHand.lengthSq());
  const across = (side * 0.6 * _armHand.x + 0.8 * _armHand.z) / apart;
  out.set(side * 0.6, 0, 0.8).addScaledVector(_armHand, -across);
  return out.multiplyScalar(far).add(a).add(b).normalize();
}
function armWaypoint(out, from, to, side) {
  _armFrom.set(0, -1, 0).applyQuaternion(from);
  _armTo.set(0, -1, 0).applyQuaternion(to);
  const far = smoothstep01((_armFrom.angleTo(_armTo) - 1.7) / 0.9);
  out.copy(to);
  if (far > 0) {
    armHalfway(_armMid, _armFrom, _armTo, side, 1);
    out.slerp(_qPart.setFromUnitVectors(_armFrom, _armMid).multiply(from), far);
  }
  return out;
}
// Turns an arm (`q`, its elbow bent by `el`) the share w of the way to where the line from his shoulder to its hand
// points along `dir`, round the same way
function pointArm(q, el, dir, w, side) {
  _armFrom.set(0, -0.3 - 0.33 * Math.cos(el), -0.33 * Math.sin(el)).normalize().applyQuaternion(q);
  const far = smoothstep01((_armFrom.angleTo(dir) - 1.5) / 1.2);
  // (halfway: as far from the one as from the other)
  armHalfway(_armMid, _armFrom, dir, side, far);
  _armTo.copy(_armFrom).multiplyScalar((1 - w) * (1 - w)).addScaledVector(_armMid, 2.4 * w * (1 - w)).addScaledVector(dir, w * w).normalize();
  return q.premultiply(_qPart.setFromUnitVectors(_armFrom, _armMid)).premultiply(_qPart.setFromUnitVectors(_armMid, _armTo));
}

// Which way his elbow points. Between two poses that are both fine an arm turns the shortest way, and laid on the line of a web it's
// swung there the shortest way too: neither knows about elbows, so on the way one can come round by his ribs or his ear, pointing in, with
// the forearm folding out. No shoulder does that (the limits are the moves editor's: js/joint-limits.js). So the arm is swivelled
// about the line from his shoulder to his hand, which stays where it is, to the nearest place an elbow can be. Where it is within its
// limits nothing's touched
const ELBOW_SPARE = 6;           // degrees inside its limit it's kept
const ELBOW_ROUND = 20;          // rad/s: the fastest it's swivelled
const ELBOW_BACK = 6;            // 1/s: a pose that has an elbow past its limit is somebody's choice: how quickly it gets there...
const ELBOW_STILL = 2;           // rad/s: ...once the pose itself is moving slower than this (between two poses it's nobody's)
const _qElbow = new THREE.Quaternion();
const _elbowAxis = new THREE.Vector3();
const _elbowD = [0, 0, 0], _elbowF = [0, 0, 0];
// How far an arm is turned from the middle of what it can be, and how far either way that is (degrees): turnFrom
function elbowTurn(q, side) {
  _armFrom.set(0, -1, 0).applyQuaternion(q); _armTo.set(0, 0, 1).applyQuaternion(q);
  _elbowD[0] = _armFrom.x * side; _elbowD[1] = _armFrom.y; _elbowD[2] = _armFrom.z;
  _elbowF[0] = _armTo.x * side; _elbowF[1] = _armTo.y; _elbowF[2] = _armTo.z;
  return turnFrom('shoulder', _elbowD, _elbowF);
}
// How far (degrees) an elbow is from its limit: less than none is past it
const elbowRoom = (q, side) => { const [turn, most] = elbowTurn(q, side); return most - Math.abs(turn); };
// The line from his shoulder to his hand
function handLine(q, el) {
  return _elbowAxis.set(0, -0.3 - 0.33 * Math.cos(el), -0.33 * Math.sin(el)).normalize().applyQuaternion(q);
}
// How far round that line (`_elbowAxis`; rad) an arm has to be swivelled for its elbow to be `room` inside its limit: whichever way round it's
// nearest, or nearer to how far round it is already (`was`). Looked for a step at a time, both ways: with an elbow bent double, the upper arm goes
// round so wide a circle that how far it's past says nothing about how far that is
const ELBOW_STEP = Math.PI / 20;
const elbowAt = (q, side, roll) => elbowRoom(swivel(_qElbow.copy(q), roll), side);
function elbowRoll(q, side, room, was = 0) {
  let best = 0, least = Infinity, most = elbowAt(q, side, 0);
  if (most >= room) return 0;
  for (const way of [1, -1]) for (let n = 1; n <= 20; n++) {
    const has = elbowAt(q, side, way * n * ELBOW_STEP);
    if (least === Infinity && has > most) { most = has; best = way * n * ELBOW_STEP; }
    if (has < room) continue;
    let out = (n - 1) * ELBOW_STEP, within = n * ELBOW_STEP;
    for (let k = 0; k < 5; k++) { const mid = (out + within) / 2; if (elbowAt(q, side, way * mid) < room) out = mid; else within = mid; }
    const far = within + 0.6 * Math.abs(angleDiff(way * within, was));
    if (far < least) { least = far; best = way * within; }
    break;
  }
  return best;
}
const swivel = (q, roll) => roll ? q.premultiply(_qPart.setFromAxisAngle(_elbowAxis, roll)) : q;
// The same for a pose he's yet to go to (`t`'s arm on that side): held to it only once he's there, he could set off for it the
// wrong way round, half a turn from where his arm is
function easePoseElbow(t, side) {
  const sh = t[side > 0 ? 'shL' : 'shR'];
  handLine(quatOfAngles(_qArmPose, sh), t[side > 0 ? 'elL' : 'elR'].x);
  const roll = elbowRoll(_qArmPose, side, ELBOW_SPARE);
  if (roll) anglesOfQuat(sh, swivel(_qArmPose, roll));
}
// An arm on its way to its pose (`want`; `spin`, how it's turning): as soon as its elbow's at the limit it goes no further that way,
// and from there the short way on is the right way round
function keepElbow(arm, q, spin, el, side, want, h) {
  const room = Math.min(ELBOW_SPARE, elbowRoom(want, side)), moving = arm.want.angleTo(want) / h;
  arm.want.copy(want);
  if (room > arm.room) arm.room = room;
  else arm.room += (room - arm.room) * (1 - Math.exp(-h * ELBOW_BACK * Math.max(0, 1 - moving / ELBOW_STILL)));
  handLine(q, el);
  const roll = elbowRoll(q, side, arm.room), most = 2 * ELBOW_ROUND * h;
  if (!roll) return;
  swivel(q, Math.max(-most, Math.min(most, roll)));
  const out = spin.dot(_elbowAxis);
  if (out * roll < 0) spin.addScaledVector(_elbowAxis, -out);
}
// A moment (`h`) of an arm's way to its pose (`want`), as a spring turns it there (`spin`, how it's turning)
function turnArm(arm, q, want, spin, el, side, stiff, damping, h, flying) {
  springTurn(q, spin, armWaypoint(_qArmAim, q, want, side), stiff, damping, h);
  if (flying) keepElbow(arm, q, spin, el, side, want, h);
  return q;
}
// And both as he is at last, on a web, pulled about by his weight, or with both hands on the one web. An arm the web pulls straight back,
// or on its way from over his head to behind him, stops there (`REACH_OVER` past where it's comfortable) and goes round by his side, not
// behind his back: `arm.way`, the way it points, follows the way it's asked to (`arm.ask`) as far as it can. Then its elbow, which goes on
// from where it was a moment ago (`arm.fold`, the hinge's own line, and `arm.line`, the way to his hand), at some speed and no faster, and
// never through where it can't be: if that's the short way, it goes the other. All of it in his chest's frame; `arm.lean` and `arm.roll`:
// how far that puts it from where the rest has it
const REACH_OVER = 20;           // degrees
const REACH_BACK = 8;            // rad/s: how quickly it's back where it's asked to be once it can
const ELBOW_HANG = [1, -1].map((side) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), side * 0.14)); // (his arms are drawn that far out from hanging straight)
const inFlight = (ent) => ent.state === 'air' || ent.state === 'swing' || ent.state === 'whip';
const _elbowFold = new THREE.Vector3();
function reachRound(arm, q, side, flying, dt) {
  _armFrom.set(0, -1, 0).applyQuaternion(q);
  if (!arm.kept) { arm.ask.copy(_armFrom); arm.way.copy(_armFrom); }
  const left = arm.way.angleTo(_armFrom), step = arm.ask.angleTo(_armFrom) + REACH_BACK * dt;
  arm.ask.copy(_armFrom);
  if (step >= left) arm.way.copy(_armFrom);
  else {
    _armTo.crossVectors(arm.way, _armFrom);
    if (_armTo.lengthSq() < 1e-8) _armTo.set(0, 1, 0);
    arm.way.applyQuaternion(_qPart.setFromAxisAngle(_armTo.normalize(), step)).normalize();
  }
  if (flying) {
    _elbowD[0] = arm.way.x * side; _elbowD[1] = arm.way.y; _elbowD[2] = arm.way.z;
    const d = keepReach('shoulder', _elbowD, REACH_OVER);
    if (d !== _elbowD) arm.way.set(d[0] * side, d[1], d[2]);
  }
  return arm.way.angleTo(_armFrom) > 1e-3 ? arm.lean.setFromUnitVectors(_armFrom, arm.way) : arm.lean.set(0, 0, 0, 1);
}
function keepElbows(ent, model, dt) {
  const rig = model.rig, flying = inFlight(ent), most = ELBOW_ROUND * dt;
  readBone(rig, PERSON_BONES.CHEST, _armTurn, _armV);
  _qChestBack.copy(_armTurn).invert();
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1, arm = ent.armAim.each[i], hand = model.hands[i], upper = PERSON_BONES[ARM_BONES[i][0]], fore = PERSON_BONES[ARM_BONES[i][1]];
    if (!flying && !arm.roll && arm.lean.w === 1) { arm.kept = false; continue; }
    readBone(rig, upper, _armQ[0], _armS);
    readBone(rig, fore, _armQ[1], _armE);
    _qArmNow.copy(_armQ[0]).multiply(ELBOW_HANG[i]).premultiply(_qChestBack);
    if (reachRound(arm, _qArmNow, side, flying, dt).w < 1) {
      _qArmNow.premultiply(arm.lean);
      _qPart.copy(_qChestBack).premultiply(arm.lean).premultiply(_armTurn);
      _armQ[0].premultiply(_qPart); _armQ[1].premultiply(_qPart);
      _armE.sub(_armS).applyQuaternion(_qPart).add(_armS);
      hand.sub(_armS).applyQuaternion(_qPart).add(_armS);
    }
    _elbowAxis.subVectors(hand, _armS).normalize().applyQuaternion(_qChestBack);
    const room = !flying ? -360 : arm.held ? ELBOW_SPARE : Math.min(0, arm.room);
    let was = 0;
    if (arm.kept) {
      _elbowFold.set(1, 0, 0).applyQuaternion(_qArmNow);
      arm.fold.applyQuaternion(_qPart.setFromUnitVectors(arm.line, _elbowAxis));
      was = Math.atan2(_elbowAxis.dot(_handOff.crossVectors(_elbowFold, arm.fold)), _elbowFold.dot(arm.fold));
    }
    const to = elbowRoll(_qArmNow, side, room, was);
    // (or, where that's come to be past its limit, along with the arm, as far round from it as it was)
    if (flying && Math.abs(angleDiff(to, arm.roll)) < Math.abs(angleDiff(to, was)) && elbowAt(_qArmNow, side, was) < room - ELBOW_SPARE) was = arm.roll;
    let by = angleDiff(to, was);
    if (flying && Math.abs(by) > 1) {
      // (whichever way round it's less, and less long, where it can't be)
      const round = by - Math.sign(by) * 2 * Math.PI, wrong = (by) => [0.2, 0.4, 0.6, 0.8].reduce((sum, u) => sum + Math.max(0, -elbowAt(_qArmNow, side, was + by * u)), 0) * Math.abs(by);
      if (wrong(round) < wrong(by)) by = round;
    }
    const roll = angleDiff(was + Math.max(-most, Math.min(most, by)), 0);
    arm.roll = Math.abs(roll) < 1e-4 ? 0 : roll;
    arm.line.copy(_elbowAxis);
    arm.fold.set(1, 0, 0).applyQuaternion(swivel(_qArmNow, arm.roll));
    arm.kept = true;
    if (arm.roll) {
      _qPart.setFromAxisAngle(_armLine.subVectors(hand, _armS).normalize(), arm.roll);
      _armE.sub(_armS).applyQuaternion(_qPart).add(_armS);
      _armQ[0].premultiply(_qPart); _armQ[1].premultiply(_qPart);
    } else if (arm.lean.w === 1) continue;
    rig.writeBone(upper, _armQ[0], _armS);
    rig.writeBone(fore, _armQ[1], _armE);
  }
}

// How much of the strand to a web's anchor `distance` away is out: none while he's still pointing, then it flies
// out, then 1. (Only what's seen: the web itself may have caught already. It starts springy, so in that moment he
// isn't yet being hauled round by a web that isn't drawn)
function webShown(web, distance) {
  return Math.max(0, Math.min(1, (web.shotTime - web.aimTime) / Math.max(WEB_FLIGHT_MIN, distance / WEB.speed)));
}
// His arms and the webs they hold. He points before he shoots: the arm swings up onto the point the web sticks at in the
// beat before the strand leaves his wrist (a longer beat, the further round it has to come). From then on the web is
// taut and his hand is on the end of it, so for as long as the pose has that arm up the web, the arm lies along the
// web itself, whatever his body is doing; where the pose takes the hand somewhere else (the crouched swing hauls it
// down low) it comes off that line to it. Letting go, the arm carries on from just how it was. Both arms for a double
// web; and the same, briefer, for a zip. The arms' own angles are kept (see restoreArms): this is laid over them for
// the frame, not fed back into their springs
const _armKeep = [{ x: 0, y: 0, z: 0, el: 0 }, { x: 0, y: 0, z: 0, el: 0 }];
function webArms(ent, dt, pelvis) {
  const A = ent.armAim, web = ent.web, zip = ent.zip;
  const zipping = web.phase === 'none' && zip.time >= 0 && zip.time < ZIP_AIM_TIME + 0.07;
  const fired = web.phase !== 'none' && web.shotTime < A.shot, zipped = zipping && zip.time < A.zip;
  const letGo = web.phase === 'none' && A.shot < Infinity;
  A.shot = web.phase !== 'none' ? web.shotTime : Infinity;
  A.zip = zipping ? zip.time : Infinity;
  quatOfAngles(_qChestNow, ent.pose.spine).premultiply(ent.bodyQuat);
  _qChestBack.copy(_qChestNow).invert();
  const flight = Math.max(WEB_FLIGHT_MIN, web.distance / WEB.speed);
  const surge = web.phase === 'attached' && !web.double ? smoothstep01(web.surgeShare) : 0;
  // (somersaulting, his arms go round with him)
  const upright = 1 - smoothstep01((tumbled(ent) - 0.5) / 0.9);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 1 : -1, arm = A.each[i];
    const sh = ent.pose[i === 0 ? 'shL' : 'shR'], el = ent.pose[i === 0 ? 'elL' : 'elR'];
    const two = ent.second.on && side === ent.second.hand ? ent.second : null;
    const onWeb = Boolean(two) || (web.phase !== 'none' && (web.double || side === web.side)), onZip = zipping && side === zip.side;
    if (arm.held && !onWeb && !onZip) {
      // Let go: the arm's own again, from just where it is and moving as it was
      handLine(arm.shown.premultiply(arm.lean), arm.el);
      anglesOfQuat(sh, swivel(arm.shown, arm.roll));
      A.spin[i].copy(arm.turn);
      el.x = arm.el;
      ent.poseSpeed[i === 0 ? 'elL' : 'elR'].x = Math.max(-14, Math.min(14, arm.elSpeed));
      arm.weight = arm.speed = arm.roll = 0;
      arm.ask.copy(arm.way);
    }
    if (letGo) A.spin[i].clampLength(0, LET_GO_SPIN);
    arm.held = onWeb || onZip;
    const keep = _armKeep[i];
    keep.x = sh.x; keep.y = sh.y; keep.z = sh.z; keep.el = el.x;
    quatOfAngles(_qArmNow, sh);
    if (arm.held) {
      // The way to it from his shoulder (near enough: it's tens of metres off), as his chest sees it
      arm.at.copy(two ? two.hold : onZip ? zip.anchor : web.double && side !== web.side ? web.anchor2 : web.anchor);
      _armDir.set(side * 0.19, 0.48, 0).applyQuaternion(ent.bodyQuat).add(pelvis);
      _armDir.subVectors(arm.at, _armDir).normalize().applyQuaternion(_qChestBack);
      if (fired && onWeb) {
        const round = _armTo.set(0, -1, 0).applyQuaternion(_qArmNow).angleTo(_armDir) / Math.PI;
        web.aimTime = Math.max(side === web.side ? 0 : web.aimTime, edging(ent) || dashing(ent) ? EDGE.aim : HERO_MOVES.feel.webAim * (0.9 + WEB_AIM_ROUND * round));
      }
      if ((fired && onWeb && !two) || zipped) arm.weight = arm.speed = 0;
      const since = two ? two.time : onZip ? zip.time : web.shotTime, aim = two ? REDIRECT_AIM : onZip ? ZIP_AIM_TIME : web.aimTime;
      const landed = two ? REDIRECT_TIGHT : onZip ? Infinity : aim + flight;
      let straight = 1, hold = 1;
      if (since < landed) {
        arm.weight = Math.max(arm.weight, smoothstep01(onWeb && (edging(ent) || dashing(ent)) ? 1 - (aim - since) / EDGE.swing : since / Math.max(0.02, aim)));
        arm.speed = 0;
      } else {
        // On the web: as much on its line as the pose has it up the web
        const up = Math.max(_armTo.set(0, -1, 0).applyQuaternion(quatOfAngles(_qArmPose, _target[i === 0 ? 'shL' : 'shR'])).y, _armTo.dot(_armDir));
        const want = smoothstep01((up - 0.2) / 0.5);
        for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
          const h = Math.min(left, 1 / 60);
          arm.speed = (arm.speed + (want - arm.weight) * GRIP_SPEED * GRIP_SPEED * h) / (1 + 2 * GRIP_SPEED * h);
          arm.weight += arm.speed * h;
        }
        straight = 1 - smoothstep01((since - landed) / 0.35);
        hold = 1 - surge * smoothstep01((since - landed) / 0.2);
      }
      const w = Math.max(0, Math.min(1, arm.weight)) * hold * upright;
      // (bent a little till the web pulls it straight)
      const give = onWeb ? Math.max(0, -ent.body.wave[0]) * 0.9 * ent.body.share * HERO_MOVES.body.stretch * smoothstep01((since - aim) / 0.08) : 0;
      el.x += (-0.08 - el.x) * w * straight;
      el.x -= give * w;
      pointArm(_qArmNow, el.x, _armDir, w, side);
    }
    if (dt > 0) {
      turnBetween(arm.turn, arm.shown, _qArmNow).divideScalar(dt);
      arm.elSpeed = (el.x - arm.el) / dt;
    }
    arm.shown.copy(_qArmNow);
    arm.el = el.x;
    anglesOfQuat(sh, _qArmNow);
  }
}
// Hands that share a web, laid over the posed body by bending the arms to reach. Zipping up it, the hand whose turn it
// is is on the web itself, as high on it as its poses have it up his body, and the other goes where its poses have it till it
// catches it. Riding it with both hands, they come together on it over his head as
// the strand lands, the second just under the first; the poses alone get them only near the web, and late
const SURGE_AHEAD = 0.17;        // m: how far in front of his shoulders the web runs past him as he zips up it...
const SURGE_DRIVEN = 1;          // (and how far it leaves that line by the end of the pull: it's across him then, at the other hip, and the web comes to it there)
const SURGE_ASIDE = 0.55;        // ...and how much of the way out from the middle of him to the shoulder of the arm he's doing it with
const HEAD_MIDDLE = 0.12;        // m: from the top of his neck up to the middle of his head...
const GRIP_AHEAD = 0.05;         // ...and how far in front of that the web he holds in both hands comes down
const GRIP_REACH = 0.988;        // how much of an arm's length up it his hands are: hanging, his weight pulls his arms all but straight
const GRIP_SHRUG = [0.05, 0.012]; // m: and his shoulders up towards it, the upper hand's further
const GRIP_BEHIND = 0.5;         // rad: how far back from straight up their hold on it goes, the web behind him
const GRIP_ELBOWS = 0.35;        // and how far forward his elbows point, for each part out to the side
const HAND_CLEAR = 0.36;         // m: how near his shoulder a hand on its way up to join the other comes
const HAND_BACK = 10;            // 1/s: how quickly a hand that lets go of such a web comes back to its pose
const _handTo = new THREE.Vector3();
const _handOff = new THREE.Vector3();
const _webFrom = new THREE.Vector3();
const _webUp = new THREE.Vector3();
const _handFrom = [new THREE.Vector3(), new THREE.Vector3()];
const _handNow = [new THREE.Vector3(), new THREE.Vector3()];
function handsOnWeb(ent, model, dt) {
  const A = ent.armAim, web = ent.web, rig = model.rig;
  const on = web.phase !== 'none';
  const riding = on && web.style === SWING_BOTH_HANDS && !web.double && web.surgeShare < 0.5 && !((edging(ent) || dashing(ent)) && ent.edge.time < EDGE.grab)
    && web.shotTime > web.aimTime + Math.max(WEB_FLIGHT_MIN, web.distance / WEB.speed) - SECOND_HAND_LEAD;
  A.second = !on ? 0 : riding ? Math.min(1, A.second + dt / SECOND_HAND) : Math.max(0, A.second - dt / SECOND_HAND);
  const surge = web.phase === 'attached' && !web.double ? smoothstep01(web.surgeShare) : 0;
  const busy = surge > 0 || A.second > 0;
  if (!busy && !A.busy && A.back <= 0) return;
  readBone(rig, PERSON_BONES.CHEST, _armTurn, _armV);
  _qChestBack.copy(_armTurn).invert();
  _armV.set(0, 0, 1).applyQuaternion(_armTurn); // (his chest's front)
  for (let i = 0; i < 2; i++) { _handFrom[i].copy(model.hands[i]); _handNow[i].copy(model.hands[i]); }
  if (surge > 0) {
    const at = surgeAt(web);
    readBone(rig, PERSON_BONES.UPPER_ARM_L, _armQ[0], _armS);
    readBone(rig, PERSON_BONES.UPPER_ARM_R, _armQ[0], _armE);
    _webFrom.lerpVectors(_armS, _armE, 0.5 - 0.5 * SURGE_ASIDE * at.side * (at.grip - at.caught)).addScaledVector(_armV, SURGE_AHEAD);
    _webUp.subVectors(web.anchor, _webFrom).normalize();
    _armU.set(0, 1, 0).applyQuaternion(ent.bodyQuat);
    // (a web that comes down to him at a slant runs into him further down: his hands stop short of there)
    const lowest = mix(0.06, -0.5, smoothstep01((_webUp.dot(_armU) - 0.8) / 0.18));
    for (let i = 0; i < 2; i++) {
      // (driven all the way down, it's across him at the other hip and the web comes to it there)
      const held = (i === 0 ? 1 : -1) === at.side ? at.grip * (1 - SURGE_DRIVEN * at.pull) : at.caught;
      const high = Math.max(lowest, Math.min(0.58, _handOff.subVectors(_handFrom[i], _webFrom).dot(_armU)));
      _handTo.copy(_webFrom).addScaledVector(_webUp, high);
      _handNow[i].lerp(_handTo, surge * held);
    }
  }
  if (A.second > 0) {
    // The web runs down to the top of his head, and he has it at arm's length straight above it, the hand he threw it
    // from on top: as anyone hangs from a rope, not from one shoulder with the other arm across to it
    // (throwing another before he's quite let go, it's still that one they come off)
    if (riding) { A.top = web.side > 0 ? 0 : 1; A.from.copy(web.anchor); }
    const top = A.top, w = smoothstep01(A.second);
    readBone(rig, PERSON_BONES.HEAD, _armQ[0], _webFrom);
    _webFrom.add(_handOff.set(0, HEAD_MIDDLE, 0).applyQuaternion(_armQ[0])).addScaledVector(_armV, GRIP_AHEAD);
    _webUp.subVectors(A.from, _webFrom).normalize();
    // (gone by behind him, it's held no further back than arms go: the hands stay together)
    _handOff.copy(_webUp).applyQuaternion(_qChestBack);
    const far = Math.acos(Math.max(-1, Math.min(1, _handOff.y))), flat = Math.hypot(_handOff.x, _handOff.z);
    const most = flat > 1e-6 ? mix(GRIP_BEHIND, Math.PI, smoothstep01(0.5 + 0.5 * _handOff.z / flat)) : Math.PI;
    if (far > most) _webUp.set(_handOff.x / flat * Math.sin(most), Math.cos(most), _handOff.z / flat * Math.sin(most)).applyQuaternion(_armTurn);
    let high = Infinity;
    for (const i of [top, 1 - top]) {
      shrug(model, i, _webUp, w * GRIP_SHRUG[i === top ? 0 : 1]);
      readBone(rig, PERSON_BONES[ARM_BONES[i][0]], _armQ[0], _armS);
      readBone(rig, PERSON_BONES[ARM_BONES[i][1]], _armQ[0], _armE);
      const reach = (_armS.distanceTo(_armE) + _armE.distanceTo(model.hands[i])) * GRIP_REACH;
      _handOff.subVectors(_webFrom, _armS);
      const along = _handOff.dot(_webUp);
      high = Math.min(high - SECOND_HAND_BELOW, -along + Math.sqrt(Math.max(0, along * along - _handOff.lengthSq() + reach * reach)));
      _handTo.copy(_webFrom).addScaledVector(_webUp, high).sub(_handNow[i]);
      // (by way of the front)
      const bulge = Math.min(0.25, _handTo.length() * 0.35) * 4 * w * (1 - w);
      _handNow[i].addScaledVector(_handTo, w).addScaledVector(_armV, bulge);
      // (and clear of his own shoulder, or the elbow folds flat on the way past it)
      const near = _handOff.subVectors(_handNow[i], _armS).length();
      if (near < HAND_CLEAR) _handNow[i].copy(_armS).add(_handOff.addScaledVector(_armV, HAND_CLEAR - near).setLength(HAND_CLEAR));
    }
  }
  // (letting go of the web, they come back to their poses from where they were on it)
  if (A.busy && !busy) A.back = 1;
  A.busy = busy;
  A.back = busy ? 0 : A.back * Math.exp(-dt * HAND_BACK);
  if (A.back < 0.01) A.back = 0;
  for (let i = 0; i < 2; i++) {
    const off = A.each[i].off;
    if (busy) off.subVectors(_handNow[i], _handFrom[i]).applyQuaternion(_qChestBack);
    else _handNow[i].addScaledVector(_handOff.copy(off).applyQuaternion(_armTurn), A.back);
  }
  for (let i = 0; i < 2; i++) if (_handNow[i].distanceToSquared(_handFrom[i]) > 1e-8) moveHand(model, i, _handNow[i]);
  // (and his elbows out to either side of his head)
  if (A.second > 0) for (let i = 0; i < 2; i++) {
    _handTo.set(i === 0 ? 1 : -1, 0, GRIP_ELBOWS).applyQuaternion(_qChestBack.copy(ent.bodyQuat));
    turnElbow(model, i, _handTo, smoothstep01(A.second));
  }
}
// Puts a hand (0 his left, 1 his right) at a point, or as near it as the arm reaches: the elbow bends as far as that
// takes, the way it's bent already, and the arm turns at the shoulder
function moveHand(model, i, to) {
  const rig = model.rig, hand = model.hands[i];
  const upper = PERSON_BONES[ARM_BONES[i][0]], fore = PERSON_BONES[ARM_BONES[i][1]];
  readBone(rig, upper, _armQ[0], _armS);
  readBone(rig, fore, _armQ[1], _armE);
  _armU.subVectors(_armS, _armE); _armF.subVectors(hand, _armE);
  const a = _armU.length(), b = _armF.length();
  const reach = Math.max(Math.abs(a - b) + 0.02, Math.min((a + b) * 0.998, _armS.distanceTo(to)));
  const bent = Math.acos(Math.max(-1, Math.min(1, _armU.dot(_armF) / (a * b))));
  const bend = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - reach * reach) / (2 * a * b))));
  // (which way it bends: as its forearm folds forward)
  _armLine.set(-1, 0, 0).applyQuaternion(_armQ[0]);
  _armLine.addScaledVector(_armU, -_armLine.dot(_armU) / (a * a)).normalize();
  _armTurn.setFromAxisAngle(_armLine, bent - bend);
  _armF.applyQuaternion(_armTurn);
  _armQ[1].premultiply(_armTurn);
  _armU.negate().add(_armF).normalize();
  _armTurn.setFromUnitVectors(_armU, _armLine.subVectors(to, _armS).normalize());
  _armE.sub(_armS).applyQuaternion(_armTurn).add(_armS);
  _armF.applyQuaternion(_armTurn);
  _armQ[0].premultiply(_armTurn);
  _armQ[1].premultiply(_armTurn);
  rig.writeBone(upper, _armQ[0], _armS);
  rig.writeBone(fore, _armQ[1], _armE);
  hand.addVectors(_armE, _armF);
}
// ---- His hands and feet on a wall. The crawl's poses say where along the wall each of them goes; how far out from it is
// worked out here, from his own skin: a hand or a foot that holds is on the wall's face, palm flat and fingers up it (or the
// ball of the foot, heel off it), and one on its way to its next hold is a little clear of it. (Angles alone can't: they'd
// have to be right to the centimetre for every body shape and every moment between two poses.) Nor where along it: between two
// poses an arm swings round in an arc, and a hand that reaches goes straight there. So each hand goes between points of its own
// (HERO_MOVES.hold): it takes hold at `top`, holds that spot on the wall as he goes by it, lets go at `low`, and passes `back`
// on its way up again. Holding takes as much of his stride as he needs to go from the one to the other, so nothing slides; and
// as a spot on the wall can't move out to his side, it's he who shifts his weight over (holdSway)
const holdSpan = (top, low) => Math.max(0.3, Math.min(1.35, (top - low) * HERO_MOVES.crawl.stride / 2)); // (rad of his stride, either side of the middle of the pull)
// Where a hand (or foot) is, `u` rad of his stride past the middle of its pull: how far `out` to its side and `up` him (m, from
// the middle of his feet as he stands), and how far through its way to the next hold (`onward`, 0 holding)
const HOLD_THROUGH = 0.25;         // the share of the wall's own pace it still has as it lets go, and has again as it takes hold
function holdPath(u, hand, out) {
  const P = HERO_MOVES.hold, top = hand ? P.topY : P.footTop, low = hand ? P.lowY : P.footLow, span = holdSpan(top, low), away = TAU - 2 * span;
  if (Math.abs(u) <= span) {
    out.up = mix(top, low, (u / span + 1) / 2);
    out.out = hand ? (P.topX + P.lowX) / 2 + (P.lowX - P.topX) / 2 * Math.sin(u) / Math.sin(span) : P.footOut;
    out.onward = 0;
    return out;
  }
  const t = (u > 0 ? u - span : u + TAU - span) / away, back = 1 - t, pull = HOLD_THROUGH * (low - top) / (2 * span) * away;
  out.up = mix(low, top, t * t * (3 - 2 * t)) + pull * (t * back * back - t * t * back);
  out.out = hand ? P.lowX * back * back + (2 * P.backX - (P.lowX + P.topX) / 2) * 2 * t * back + P.topX * t * t : P.footOut;
  out.onward = t;
  return out;
}
// How far over to his left he's shifted his weight (m)
function holdSway(phase) {
  const P = HERO_MOVES.hold;
  return (P.lowX - P.topX) / 2 * Math.sin(phase) / Math.sin(holdSpan(P.topY, P.lowY));
}
// Where in his stride his body is by now
const holdPhase = (ent) => ent.climbPhase - (ent.body.idle <= 0.25 ? ent.wall.move * HERO_MOVES.crawl.stride * HOLD_LATE : 0);
const _holdPath = { up: 0, out: 0, onward: 0 };
const HOLD_LATE = 0.045;           // s: how far his body is behind the stride's own pose
const HOLD_CLEAR = [0.4, 0.55];    // m off the wall halfway to the next hold, for each radian of the crawl's `lift`s
const HOLD_ROUND = 0.32;           // m: how far out to his side a hand goes to get past his shoulder
const HOLD_TIME = 0.22;            // s: ...taking hold of the wall as he gets to it
const HOLD_FAR = 0.25;             // m: he goes for a wall this near where the pose has his hand or foot (and ever less for one further)
const HOLD_EASE = 15;              // 1/s: ...and letting go of it
const PALM_DEEP = 0.046, BALL_DEEP = 0.03, HAND_LENGTH = 0.17; // m: his wrist, and the ball of his foot, over what they're on
const HAND_LEAN = 0.24;            // rad: the most a hand on a wall leans in with his forearm
const FOOT_ON_WALL = 0.7;          // rad: how far his heel's off it
const _holdN = new THREE.Vector3(), _holdUp = new THREE.Vector3(), _holdGo = new THREE.Vector3(), _holdSide = new THREE.Vector3(), _holdMid = new THREE.Vector3(), _holdBy = new THREE.Vector3();
const _holdAt = new THREE.Vector3(), _holdTo = new THREE.Vector3(), _holdFace = new THREE.Vector3(), _holdWay = new THREE.Vector3(), _holdInto = new THREE.Vector3();
const _holdQ = new THREE.Quaternion(), _holdBack = new THREE.Quaternion(), _holdToes = new THREE.Quaternion(), _holdWayQ = new THREE.Quaternion();
const _holdX = new THREE.Vector3();
const _holdM = new THREE.Matrix4();
// The wall's face by a point next to him: `n`, the way out of it, and the distance from it to the point. On his way round a
// corner, whichever of its two faces that is
function wallFace(ent, at, n) {
  const w = ent.wall, R = w.round, p = ent.position;
  if (!R.on) {
    n.set(w.nx, 0, w.nz);
    return (at.x - p.x) * w.nx + (at.z - p.z) * w.nz + WALL_GAP;
  }
  const x = at.x - (R.x + R.tx * R.edge - R.nx * WALL_GAP), z = at.z - (R.z + R.tz * R.edge - R.nz * WALL_GAP);
  const old = x * R.nx + z * R.nz, next = x * R.tx + z * R.tz;
  if (next > old) { n.set(R.tx, 0, R.tz); return next; }
  n.set(R.nx, 0, R.nz);
  return old;
}
// How far a limb `whole` metres long goes towards something `far` off, `deep` of that square to the wall: all the way, but
// over its last `HOLD_SOFT` ever less, so that it never comes to its end with a snap. As a share of the way along the wall
const HOLD_SOFT = 0.1;             // m
function softReach(far, whole, deep) {
  const from = whole - HOLD_SOFT;
  if (far <= from) return 1;
  const to = whole - HOLD_SOFT * Math.exp((from - far) / HOLD_SOFT);
  return Math.sqrt(Math.max(0, to * to - deep * deep) / Math.max(1e-6, far * far - deep * deep));
}
// Brings the end of a limb (`to`) as much nearer its root as softReach has it, along the wall whose way out is `n`
function withinReach(to, root, whole, n, share) {
  _holdX.subVectors(to, root);
  const deep = _holdX.dot(n), k = softReach(_holdX.length(), whole, deep);
  if (k < 1) to.addScaledVector(_holdX.addScaledVector(n, -deep), (k - 1) * share);
}
function holdWall(ent, model, dt) {
  const H = ent.hold, w = ent.wall, rig = model.rig, C = HERO_MOVES.crawl, p = ent.position;
  const crawling = ent.state === 'wall', live = ent.body.idle <= 0.25;
  const ease = 1 - Math.exp(-dt * HOLD_EASE);
  // (perched he has his back to it, and pulled along it by a web he's stretched out over it: his hands and feet are where
  // those poses have them, but still never go into it)
  const want = crawling ? (1 - smoothstep01(w.perchTurn)) * (1 - wallZipShare(ent)) : 0;
  if (!crawling && (H.on < 0.004 || !live)) {
    H.on = H.near = H.along = 0;
    for (const f of H.limbs) { f.by.set(0, 0, 0); f.share = 0; f.down = false; }
    for (const h of model.laid) h.share = 0;
    return;
  }
  H.near = !crawling ? 0 : live ? Math.min(1, H.near + dt / HOLD_TIME) : 1;
  const near = smoothstep01(H.near);
  H.on = crawling ? want * near : H.on * (1 - ease);
  // (and to their own points on it: turning off a perch, only once he's round to face it, or an arm on its way there gets
  // folded up against his shoulder)
  H.along = !crawling ? H.on : !live ? want : Math.min(H.on, H.along + (w.perchTurn > 0 ? 0 : dt / HOLD_TIME));
  _holdUp.set(0, 1, 0).applyQuaternion(ent.bodyQuat);
  _holdBack.copy(ent.bodyQuat).invert();
  const going = smoothstep01((w.move - 0.15) / 0.8), phase = holdPhase(ent), down = crawlDownShare(w.angle);
  // (up him, along the wall, and across to his left)
  _holdN.set(w.nx, 0, w.nz);
  _holdGo.copy(_holdUp).addScaledVector(_holdN, -_holdUp.dot(_holdN)).normalize();
  _holdSide.crossVectors(_holdN, _holdGo);
  readBone(rig, PERSON_BONES.PELVIS, _holdQ, _holdMid);
  for (let i = 0; i < 4; i++) {
    const f = H.limbs[i], hand = i < 2, side = i % 2; // (0 his left, 1 his right)
    if (hand) wristOf(rig, side, _holdAt); else readBone(rig, PERSON_BONES[LEG_BONES[side][3]], _holdToes, _holdAt);
    let share = 0;
    if (crawling) {
      // Where it is in its own hold, or on its way to the next (his left hand and right foot go on together)
      const at = holdPath(wrapAngle(phase - (hand === (side === 0) ? Math.PI : 0)), hand, _holdPath), clear = Math.sin(Math.PI * at.onward) * going;
      f.down = at.onward === 0;
      _holdWay.copy(_holdMid).addScaledVector(_holdGo, at.up - 1).addScaledVector(_holdSide, (side === 0 ? at.out : -at.out) - (hand ? 0 : holdSway(phase)));
      _holdWay.addScaledVector(_holdN.set(w.nx, 0, w.nz), _holdBy.subVectors(_holdAt, _holdWay).dot(_holdN));
      // Out from it
      f.free = hand && zipWebOut(ent) && (ent.zip.side > 0 ? 0 : 1) === side ? 0 : live ? Math.min(1, f.free + dt / HOLD_TIME) : 1; // (the hand a web's coming from has let go)
      const reached = _holdTo.copy(_holdAt).lerp(_holdWay, smoothstep01(H.along) * f.free);
      const from = wallFace(ent, reached, _holdN), on = H.on * f.free * (1 - smoothstep01((from - HOLD_FAR) / 0.3)); // (round a corner, not a face out of his reach)
      share = on * (1 - 0.5 * clear);
      // (a hand that isn't laid flat on it needs room for its fingers)
      const deep = hand ? PALM_DEEP + (1 - on) * HAND_LENGTH * Math.max(0, -_holdWay.subVectors(model.hands[side], _holdAt).normalize().dot(_holdN)) : BALL_DEEP;
      let out = mix(from, deep + clear * (hand ? HOLD_CLEAR[0] * mix(C.lift, C.liftDown, down) : HOLD_CLEAR[1] * C.footLift), on);
      if (out < deep) out = mix(out, deep, near);
      const other = live && H.on > 0.5 ? Math.min(1, 4 * (1 - f.n.dot(_holdN))) * Math.exp(-dt * HOLD_EASE) : 0; // (from one face to the other)
      _holdN.multiplyScalar(out - from).lerp(f.push, other);
      f.push.copy(_holdN);
      _holdTo.add(_holdN);
      wallFace(ent, _holdAt, _holdN);
      f.by.copy(_holdTo).sub(_holdAt).applyQuaternion(_holdBack);
      // ...and how it's turned, flat to it
      if (live && H.on > 0.5) _holdN.lerp(f.n, Math.exp(-dt * HOLD_EASE)).normalize();
      f.n.copy(_holdN);
      if (!hand) {
        // (his toes up it and out, flat; his foot behind them, heel off it)
        _holdWay.set(side === 0 ? 0.65 : -0.65, 0.75, 0).applyQuaternion(ent.bodyQuat);
        _holdWay.addScaledVector(_holdN, -_holdWay.dot(_holdN)).normalize();
        f.toes.copy(_holdBack).multiply(faceAlong(_holdN, _holdWay, _holdQ));
        const c = Math.cos(FOOT_ON_WALL), sn = Math.sin(FOOT_ON_WALL);
        _holdFace.copy(_holdN).multiplyScalar(c).addScaledVector(_holdWay, sn);
        _holdWay.multiplyScalar(c).addScaledVector(_holdN, -sn);
        f.turn.copy(_holdBack).multiply(faceAlong(_holdFace, _holdWay, _holdQ));
      }
      f.share = share;
    } else {
      // Off it: back into the pose
      f.by.multiplyScalar(1 - ease);
      f.share *= 1 - ease;
      f.down = false;
      _holdTo.copy(f.by).applyQuaternion(ent.bodyQuat).add(_holdAt);
    }
    if (hand) {
      readBone(rig, PERSON_BONES[ARM_BONES[side][0]], _holdQ, _holdFace);
      readBone(rig, PERSON_BONES[ARM_BONES[side][1]], _holdQ, _holdWay);
      // (a pose that swings his arm down right through the wall, hauling himself along it by a web, has its hand brought a
      // long way back out of it: it goes round by his side, not squeezed past his shoulder)
      const far = crawling ? smoothstep01((f.push.length() - 0.15) / 0.2) * (1 - smoothstep01(w.perchTurn)) : 0;
      if (far > 0) {
        _handTo.set(side === 0 ? 1 : -1, 0, 0).applyQuaternion(ent.bodyQuat);
        _handOff.subVectors(_holdTo, _holdFace);
        const past = _handOff.dot(_handTo);
        _holdTo.addScaledVector(_handTo, HOLD_ROUND * far * smoothstep01(1 - Math.sqrt(Math.max(0, _handOff.lengthSq() - past * past)) / 0.5));
      }
      withinReach(_holdTo, _holdFace, _holdFace.distanceTo(_holdWay) + _holdWay.distanceTo(_holdAt), f.n, f.share);
      // (his wrist isn't quite on the line from his elbow to his palm, which is what an arm's moved by)
      for (let n = 0; n < 3; n++) moveHand(model, side, _handTo.copy(_holdTo).sub(wristOf(rig, side, _holdAt)).add(model.hands[side]));
      // (his elbow goes out to his side with it)
      if (far > 0) turnElbow(model, side, _handTo.set(side === 0 ? 0.5 : -0.5, -0.6, -0.8).applyQuaternion(ent.bodyQuat), far);
      // ...and his hand lies flat, his fingers up him with just a little of his forearm's lean to them: planted, it stays
      // pointing on while his elbow swings out and his wrist gives. (Told by where his arm is now that it's been put there:
      // by where the pose had his elbow, the hand turned with an arm that's no longer there, and flipped over as he pulled)
      if (crawling) {
        readBone(rig, PERSON_BONES[ARM_BONES[side][1]], _holdQ, _holdWay);
        _holdWay.subVectors(wristOf(rig, side, _holdAt), _holdWay);
        _holdFace.copy(_holdUp).addScaledVector(f.n, -_holdUp.dot(f.n)).normalize();
        _holdInto.crossVectors(f.n, _holdFace);
        const lean = handLean(Math.atan2(_holdWay.dot(_holdInto), _holdWay.dot(_holdFace)));
        _holdWay.copy(_holdFace).multiplyScalar(Math.cos(lean)).addScaledVector(_holdInto, Math.sin(lean));
        layHand(side, _holdInto.copy(f.n).negate(), _holdWay, _holdQ);
        f.turn.copy(_holdBack).multiply(_holdQ);
      }
      const laid = model.laid[side];
      laid.share = f.share;
      laid.turn.copy(ent.bodyQuat).multiply(f.turn);
    } else {
      // (his ankle goes where that puts the ball of his foot)
      readBone(rig, PERSON_BONES[LEG_BONES[side][2]], _holdQ, _holdFace);
      _holdAt.sub(_holdFace).applyQuaternion(_holdWayQ.copy(_holdQ).invert());
      _holdQ.slerp(_holdWayQ.copy(ent.bodyQuat).multiply(f.turn), f.share);
      _holdToes.slerp(_holdWayQ.copy(ent.bodyQuat).multiply(f.toes), f.share);
      _holdTo.sub(_holdAt.applyQuaternion(_holdQ));
      readBone(rig, PERSON_BONES[LEG_BONES[side][0]], _holdWayQ, _holdAt);
      readBone(rig, PERSON_BONES[LEG_BONES[side][1]], _holdWayQ, _holdWay);
      withinReach(_holdTo, _holdAt, _holdAt.distanceTo(_holdWay) + _holdWay.distanceTo(_holdFace), f.n, f.share);
      _holdTo.sub(_holdFace);
      moveFoot(rig, side, _holdTo, _holdQ, _holdToes, 1);
    }
  }
}
// How far from straight up him a hand on a wall points, for a forearm that far from it (rad): a little of the way with it, but an
// arm that's out to his side or down (hauling himself along by a web) takes its hand with it
function handLean(arm) {
  const a = Math.abs(arm), out = 1.25;
  return Math.sign(arm) * (HAND_LEAN * Math.tanh(a / HAND_LEAN) + Math.max(0, a - out) * (Math.PI - HAND_LEAN) / (Math.PI - out));
}
// A foot's turn: `up` through the top of it, `ahead` to its toes (unit vectors, square to each other)
function faceAlong(up, ahead, out) {
  return out.setFromRotationMatrix(_holdM.makeBasis(_holdX.crossVectors(up, ahead), up, ahead));
}
// Lifts a whole arm, shoulder and all, `by` metres along `up`
function shrug(model, i, up, by) {
  const a = model.rig.pose;
  for (const name of ARM_BONES[i]) {
    const o = PERSON_BONES[name] * 8;
    a[o + 4] += up.x * by; a[o + 5] += up.y * by; a[o + 6] += up.z * by;
  }
  model.hands[i].addScaledVector(up, by);
}
// Turns an arm about the line from its shoulder to its hand, which stay where they are, until its elbow points `out` (or
// `share` of the way there)
function turnElbow(model, i, out, share) {
  const rig = model.rig, upper = PERSON_BONES[ARM_BONES[i][0]], fore = PERSON_BONES[ARM_BONES[i][1]];
  readBone(rig, upper, _armQ[0], _armS);
  readBone(rig, fore, _armQ[1], _armE);
  _armLine.subVectors(model.hands[i], _armS).normalize();
  _armU.subVectors(_armE, _armS);
  const along = _armU.dot(_armLine);
  _armU.addScaledVector(_armLine, -along);
  _armF.copy(out).addScaledVector(_armLine, -out.dot(_armLine));
  const angle = Math.atan2(_armLine.dot(_handOff.crossVectors(_armU, _armF)), _armU.dot(_armF)) * share;
  _armTurn.setFromAxisAngle(_armLine, angle);
  _armE.copy(_armU).applyQuaternion(_armTurn).addScaledVector(_armLine, along).add(_armS);
  rig.writeBone(upper, _armQ[0].premultiply(_armTurn), _armS);
  rig.writeBone(fore, _armQ[1].premultiply(_armTurn), _armE);
}
// A pose's turn of his whole body and its lean from the hips. The lean: his pelvis and everything above it tipped forward about the hip joints, back straight,
// and his thighs turned back by as much, so his legs stay where the pose has them. (Bending him forward at the
// spine instead folds him at the waist: a little of that reads as a hunch.) It's put on for the posing only, like
// the aimed arms, and taken off again after (standFromHips)
const _qBodyKeep = new THREE.Quaternion();
const _qLean = new THREE.Quaternion();
const _leanAxis = new THREE.Vector3(1, 0, 0);
const _turnAxis = new THREE.Vector3(0, 1, 0);
let _leanBy = 0;
function leanFromHips(ent) {
  _leanBy = ent.pose.lean.x;
  const turn = ent.pose.lean.y;
  if (Math.abs(_leanBy) < 1e-4 && Math.abs(turn) < 1e-4) return false;
  _qBodyKeep.copy(ent.bodyQuat);
  // (the pose's turn of the whole of him about his own upright, to his left: where twisting the spine turns only his
  // chest, this takes his hips and legs round too. First, so that he then leans the way he's turned)
  ent.bodyQuat.multiply(_qLean.setFromAxisAngle(_turnAxis, turn));
  ent.bodyQuat.multiply(_qLean.setFromAxisAngle(_leanAxis, _leanBy));
  // (a thigh's first turn is this same one, about the line through his hips: so taking it off there is exact)
  ent.pose.hipL.x -= _leanBy;
  ent.pose.hipR.x -= _leanBy;
  return true;
}
function standFromHips(ent) {
  ent.bodyQuat.copy(_qBodyKeep);
  ent.pose.hipL.x += _leanBy;
  ent.pose.hipR.x += _leanBy;
}

// Whether a zip's strand is to be seen: from the moment his arm is on the stick point until he lets the web go. Zipping
// through the air that's a share of the zip as the moves time it (HERO_MOVES.zip.webUntil of its `time`), so a longer
// or shorter zip keeps its web for as much of it; a zip along a wall, which has no such timing, keeps it a third of a
// second
function zipWebOut(ent) {
  const zip = ent.zip;
  if (zip.anim >= 0) return zip.anim >= ZIP_AIM_TIME && zip.anim < HERO_MOVES.zip.time * HERO_MOVES.zip.webUntil;
  return zip.time >= ZIP_AIM_TIME && zip.time < 0.33;
}

function restoreArms(ent) {
  for (let i = 0; i < 2; i++) {
    const sh = ent.pose[i === 0 ? 'shL' : 'shR'], keep = _armKeep[i];
    sh.x = keep.x; sh.y = keep.y; sh.z = keep.z;
    ent.pose[i === 0 ? 'elL' : 'elR'].x = keep.el;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// What the swing does to his body. The poses say what he means to do; this is what the forces on him do to it, laid
// over the posed body each frame (never fed back into the poses, which are reached exactly once things are steady).
//
// It all comes from one thing, the load he feels (ent.body.load, in g: his real acceleration, less gravity's, as the
// controller moves him; see feelLoad): nothing, falling free; two to four times his weight, along the web, as it swings
// him round. A steady load is what the poses were drawn for. What shows is its changing:
// - before the web's tight he's loose and gathers himself, the strand still hanging in a curve (webTight < 0);
// - as it snaps tight the pull comes in at his hand and runs down him: his arm straightens and his shoulder's drawn
//   up, then his chest, his hips, his knees and his feet, each a moment after the last (`wave`), and his whole weight
//   drops on past where it'll hang and is hauled back up (`sink`, `sway`);
// - what he isn't holding still goes on the way it was going: each limb is a weight on a joint, dragged by the load as
//   his body sees it and held to its pose by muscle, which is slack till it's pulled and then braces (`tone`);
// - and let go, the load's gone at once: everything that was stretched springs back up into him.
// ---------------------------------------------------------------------------------------------------------------
const FREED = 3;                 // how many webs he has let go of are seen at once
const WEB_SLACK = 0.05;          // s: from the strand sticking to its pulling tight
const LOAD_QUICK = 45;           // 1/s: how fast he feels a change of load...
const LOAD_USED = 2.4;           // ...and gets used to it (what's left is what moves him)
const LOAD_DRAWN = 1.6;          // g: the pull the swing's poses are drawn for
const LOAD_JOLT = 4;             // m/s: the most of a sudden change of speed in one frame that's felt (a push off, a landing)
const SNAP_TIME = 0.2;           // s: how long the jerk of a web pulling tight lasts...
const SNAP_LOAD = 1.9;           // ...and how hard it is at its worst (g, on top of the swing's own)
const GIVE_RATE = 24;            // 1/s: how quickly his legs give to a landing and push back up out of it
const LEAN_RATE = 19;            // 1/s: how quickly he leans on his own weight, setting off or pulling up
const LEAN_MOST = 0.26;          // rad: the most he leans back pulling up (a little less, setting off)
const SNAP_VIEW = 0.4;           // ...and how much of it the camera takes, against his hardest landing
const WAVE_RATE = 36;            // 1/s: how fast the pull runs down him from one part to the next: he's drawn out by it, not knocked
const PULL_RATE = 24;            // 1/s: ...and how fast it comes into him at all
const GATHER_RATE = 36;          // 1/s: how fast he gathers himself for one that's coming: that's his own doing, so it's quicker
const WIND_DRAG = 0.3;           // g: how hard the air pulls at a limb, at top speed...
const WIND_GUST = 0.25;          // ...and how much more or less from one moment to the next, never two limbs alike
// Each limb as a weight on a joint: how much a g turns it (rad/s²), how quickly muscle brings it back (1/s: loose, braced), how
// much of its swinging on is damped (1: none of it's seen), and how far it goes at all (rad). His legs go with the pull from the hips, as
// one with the rest of him: knees and ankles on weights of their own flap about
const LIMBS = {
  hipL: [40, 6.5, 10, 0.62, 0.45], hipR: [38, 6.5, 10, 0.62, 0.45],
  shL: [40, 7.5, 12, 0.6, 0.6], shR: [40, 7.5, 12, 0.6, 0.6],
  spine: [24, 8, 13, 0.65, 0.25], neck: [28, 9, 14, 0.65, 0.3]
};
const HINGES = {
  knL: [17, 8.5, 13, 1, 0.4], knR: [16, 8.5, 13, 1, 0.4],
  elL: [20, 9, 14, 1, 0.5], elR: [20, 9, 14, 1, 0.5],
  ftL: [6, 11, 15, 1, 0.15], ftR: [6, 11, 15, 1, 0.15]
};
const FIRM_STIFF = 24;           // 1/s: how quickly muscle brings back a limb he's holding firmly
const LONG_WEB = [22, 50];       // m: from a web this long to one this long, he gives himself over to the swing more and more
// How firmly he's holding a limb (0 .. 1), by how far in he has it: it takes muscle to keep his knees at his chest, and none to
// trail his legs out behind him. So tucked up he's one tight block that goes round with the web, and stretched out he's all the
// pull's
function firmLeg(ent, side) {
  const bend = ent.pose[`kn${side}`].x * 0.6 + Math.max(0, -ent.pose[`hip${side}`].x) * 0.5;
  return Math.min(1, smoothstep01((bend - 0.6) / 0.8) * HERO_MOVES.body.firm);
}
function firmArm(ent, side) {
  return Math.min(1, smoothstep01((-ent.pose[`el${side}`].x - 0.5) / 0.9) * HERO_MOVES.body.firm);
}

// ---------------------------------------------------------------------------------------------------------------
// SUPPLE: what tells a body from a doll. All of the above is done to him. A doll takes it just so: its trunk one block, its
// head going wherever its chest throws it, every joint setting off and getting there with every other. Somebody alive
// is the other way about, and it shows most when he's thrown about:
// - his head's the steadiest part of him. He holds it on where he's going, near enough level, and his body turns and
//   jolts under it; and he looks round into a turn before he's in it (steadyHead);
// - his back's a chain, not a hinge: it bends all along (the skin: hero-body.js), its middle a moment behind its
//   ends (layBack), and his hips tuck under him as his knees come up and turn with his stride (workHips);
// - he moves from there outwards. A change of pose starts in his hips and trunk, his arms and thighs are drawn after them,
//   then elbows and knees, hands and feet last (passedOn).
// - and he's never quite still. Carried a long way on one web he has only the one pose to be in: a doll would stay in it. He
//   goes on into it: gathered a little as the web takes him, drawing further and further back the longer he falls, until
//   the kick lets it go; and on through that one until he's weightless and it comes back (heldOn). And all of him that's
//   free balances, each part in its own time (balance).
// None of it changes a pose: held still, his chest, arms and legs are just where it has them. Only flying and on a web:
// on his feet and on walls his stride has its own way of doing all this
// ---------------------------------------------------------------------------------------------------------------
const CORE_FIRST = { spine: 0.3, hipL: 0.12, hipR: 0.12 }; // how much quicker than the rest of him these set off
const PASSED_ON = { shL: 0.02, shR: 0.02, knL: 0.045, knR: 0.045, elL: 0.06, elR: 0.06, ftL: 0.085, ftR: 0.085 }; // s: how long a change takes to get out to each
const PASSED_LATER = 0.025;      // s: ...and longer, on the side away from the web: two limbs never move as one
const FAR_JOINT = /^(el|kn|ft)/;
const HEAD_QUICK = 11;           // 1/s: how quickly his head comes round to where he wants it
const HEAD_LOOKS = 0.5;          // of the way from where the pose has him look to where he's going, how far he does...
const HEAD_LEVEL = 0.35;         // ...and of its tilt, how much he takes off
const HEAD_FAR = 0.65;           // rad: the furthest it's ever from where the pose, on his chest, has it
const HIPS_QUICK = 9;            // 1/s: how quickly his hips go to work
const BACK_QUICK = 13;           // 1/s: how quickly the middle of his back follows its ends
function createAlive() {
  return {
    on: 0, steady: 0, time: 0,               // (how much of it there is: flying or not, and what he's doing)
    want: {},                                // each joint's pose as it has got out to it by now
    hips: new THREE.Vector3(), hipSpeed: new THREE.Vector3(),
    head: new THREE.Quaternion(), headSpin: new THREE.Vector3(), headSet: false,
    back: new THREE.Quaternion(), backSpin: new THREE.Vector3()
  };
}
// How far from the one pose of a swing to the other he is, `k` (0 .. 1) by the arc alone: at each end he goes on moving
const HELD_ON = [0.17, -0.15, 0.13]; // as he's caught, at his furthest back before the kick, and at his furthest through after it
const HELD_TIME = 1.7;           // s: how long he takes to draw back, on the longest way down
function heldOn(ent, k) {
  const web = ent.web, on = ent.alive.on * Math.min(1, HERO_MOVES.body.supple) * (1 - web.surgeShare);
  if (on <= 0 || web.phase !== 'attached') return k;
  const back = smoothstep01(Math.max(web.swingTime / HELD_TIME, web.arc + 1));
  // (the way up: on through it while he's rising fast, and out of it as he slows)
  const through = smoothstep01(web.arc * 1.4) * smoothstep01((ent.velocity.y - 2) / 16);
  return k + on * ((1 - k) * mix(HELD_ON[0], HELD_ON[1], back) + k * HELD_ON[2] * through);
}
// [how far (rad), how often (1/s)] each part of him goes about its place, his weight never quite even
const BALANCE = {
  spine: [0.035, 0.42], hipL: [0.055, 0.53], hipR: [0.055, 0.47], knL: [0.08, 0.61], knR: [0.08, 0.55],
  shL: [0.085, 0.58], shR: [0.085, 0.51], elL: [0.1, 0.66], elR: [0.1, 0.71], ftL: [0.07, 0.8], ftR: [0.07, 0.74]
};
function balance(t, ent) {
  const A = ent.alive, web = ent.web, on = A.on * Math.min(1, HERO_MOVES.body.supple) * (ent.flip < 1 ? 0 : 1) * (1 - 0.7 * web.surgeShare);
  if (on <= 0) return;
  let own = 0;
  for (const name in BALANCE) {
    own += 1.9;
    // (not the arm that's on the web)
    if (/^(sh|el)/.test(name) && web.phase !== 'none' && (web.double || web.style === SWING_BOTH_HANDS || (web.side > 0) === name.endsWith('L'))) continue;
    const [far, often] = BALANCE[name], at = A.time * often * Math.PI * 2 + own, by = far * on;
    const x = Math.sin(at) + 0.4 * Math.sin(at * 1.73 + own);
    if (/^(kn|el)/.test(name)) t[name].x += by * (name.startsWith('kn') ? 1 : -1) * (0.5 + 0.5 * x);
    else { t[name].x += by * x; if (!name.startsWith('ft')) t[name].z += by * 0.6 * Math.sin(at * 0.81 + own * 2.3); }
  }
}
function supple(ent, dt) {
  const A = ent.alive, flying = ent.body.idle <= 0.25 && (ent.state === 'swing' || ent.state === 'air' || ent.state === 'whip');
  // (in a trick his head goes round with him, and he's as quick as the trick is)
  const all = !flying ? 0 : ent.gliding || ent.diving ? 0.6 : 1;
  A.time += dt;
  A.on += (all - A.on) * (1 - Math.exp(-dt * 7));
  A.steady += (all * (ent.flip < 1 || whirled(ent.second) ? 0.15 : 1) * Math.min(1, HERO_MOVES.body.steady) - A.steady) * (1 - Math.exp(-dt * 7));
  if (A.on < 1e-3) A.on = 0;
  if (A.steady < 1e-3) A.steady = 0;
  return A.on * (ent.flip < 1 ? 0.5 : 1) * Math.min(1.5, HERO_MOVES.body.supple);
}
function passedOn(ent, name, want, share, h) {
  const A = ent.alive, late = PASSED_ON[name];
  if (!late) return want;
  const w = A.want[name] ||= { x: want.x, y: want.y, z: want.z };
  const far = ent.web.phase !== 'none' && (ent.web.side > 0) === name.endsWith('R') ? PASSED_LATER : 0;
  const k = share > 1e-3 ? 1 - Math.exp(-h / ((late + far) * share)) : 1;
  w.x += (want.x - w.x) * k; w.y += (want.y - w.y) * k; w.z += (want.z - w.z) * k;
  return w;
}
const _hipsTurn = new THREE.Quaternion();
const _hipsBack = new THREE.Quaternion();
const _hipsE = { x: 0, y: 0, z: 0 };
const _hipsAt = new THREE.Vector3();
const _aliveQ = new THREE.Quaternion();
// His pelvis goes with his thighs, his chest and legs staying where they are: knees up, it tucks under; a leg out behind, it
// tips the other way; one leg forward or to the side, it turns and rises after that one. By the pose he's going to: it leads
function workHips(ent, pelvis, dt) {
  const A = ent.alive, T = _target, pose = ent.pose;
  if (A.on <= 0) { A.hips.set(0, 0, 0); A.hipSpeed.set(0, 0, 0); return; }
  const l = -T.hipL.x, r = -T.hipR.x, up = (l + r) / 2, within = (v, a, b) => Math.max(a, Math.min(b, v));
  _hipsAt.set(within(up > 0 ? -0.26 * Math.max(0, up - 0.3) : -0.35 * up, -0.42, 0.26), within(-0.15 * (l - r), -0.3, 0.3), within(0.07 * (l - r) + 0.16 * (T.hipL.z + T.hipR.z), -0.24, 0.24));
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    for (const axis of ['x', 'y', 'z']) {
      A.hipSpeed[axis] = (A.hipSpeed[axis] + (_hipsAt[axis] - A.hips[axis]) * HIPS_QUICK * HIPS_QUICK * h) / (1 + 2 * 0.85 * HIPS_QUICK * h);
      A.hips[axis] += A.hipSpeed[axis] * h;
    }
  }
  if (!_forced) return; // (it's taken off again with the forces)
  const w = A.on * HERO_MOVES.body.supple * (1 - smoothstep01(ent.edge.sure));
  _hipsE.x = A.hips.x * w; _hipsE.y = A.hips.y * w; _hipsE.z = A.hips.z * w;
  quatOfAngles(_hipsTurn, _hipsE);
  _hipsBack.copy(_hipsTurn).invert();
  _hipsAt.copy(ent.model.rig.bind[PERSON_BONES.CHEST]).sub(ent.model.rig.bind[PERSON_BONES.PELVIS]);
  pelvis.add(_limbDir.copy(_hipsAt).applyQuaternion(ent.bodyQuat));
  ent.bodyQuat.multiply(_hipsTurn);
  pelvis.sub(_limbDir.copy(_hipsAt).applyQuaternion(ent.bodyQuat));
  for (const name of ['spine', 'hipL', 'hipR']) anglesOfQuat(pose[name], quatOfAngles(_aliveQ, pose[name]).premultiply(_hipsBack));
}
// Where he's looking: on the way he's going, and round into a turn before it comes; for a moment at what he's throwing a web at
const _lookAt = new THREE.Vector3();
const _headWant = new THREE.Quaternion();
const _headPosed = new THREE.Quaternion();
const _headChest = new THREE.Quaternion();
function lookWay(ent, out) {
  const v = ent.velocity, h = Math.hypot(v.x, v.z), T = ent.turn, web = ent.web;
  let yaw = h > 2 ? Math.atan2(v.x, v.z) : ent.heading;
  if (ent.second.turning) yaw += angleDiff(ent.second.to, yaw) * 0.75;
  else if (T.on || ent.state === 'whip') yaw += angleDiff(T.to, yaw) * (T.on ? 0.7 * (1 - smoothstep01((T.line - 15) / 35)) : web.whip && T.radius ? 0.6 : 0);
  const pitch = Math.max(-0.6, Math.min(0.35, Math.atan2(v.y, Math.max(h, 4)) * 0.5));
  out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const glance = web.phase === 'none' ? 0 : 0.6 * (1 - smoothstep01((web.shotTime - 0.12) / 0.25));
  if (glance > 0) out.addScaledVector(_limbDir.set(web.aim.x - ent.position.x, web.aim.y - ent.position.y - 1.5, web.aim.z - ent.position.z).normalize(), glance);
  return out.normalize();
}
function steadyHead(ent, dt) {
  const A = ent.alive;
  if (A.steady <= 0 || !_forced) { A.headSet = false; return; }
  const neck = ent.pose.neck;
  _headChest.copy(ent.bodyQuat).multiply(quatOfAngles(_aliveQ, ent.pose.spine));
  _headPosed.copy(_headChest).multiply(quatOfAngles(_aliveQ, neck));
  // From where the pose has it, on round to where he's looking, and nearer level
  const calm = ent.flip < 1 || whirled(ent.second) ? 0 : 1;
  _headWant.copy(_headPosed);
  if (calm) {
    lookWay(ent, _lookAt);
    _limbTorque.set(0, 0, 1).applyQuaternion(_headPosed);
    const off = _limbTorque.angleTo(_lookAt);
    _limbTorque.cross(_lookAt);
    if (_limbTorque.lengthSq() > 1e-6) _headWant.premultiply(_aliveQ.setFromAxisAngle(_limbTorque.normalize(), Math.min(HEAD_FAR, off * HEAD_LOOKS)));
    _limbDir.set(0, 0, 1).applyQuaternion(_headWant);
    const flat = 1 - _limbDir.y * _limbDir.y;
    if (flat > 0.15) {
      _limbTorque.set(1, 0, 0).applyQuaternion(_headWant);
      const above = _loadPart.set(0, 1, 0).applyQuaternion(_headWant).y;
      const tilt = Math.atan2(_limbTorque.y, above);
      _headWant.premultiply(_aliveQ.setFromAxisAngle(_limbDir, -Math.max(-0.8, Math.min(0.8, tilt)) * HEAD_LEVEL * Math.min(1, flat * 1.5)));
    }
  }
  if (!A.headSet) { A.head.copy(_headWant); A.headSpin.set(0, 0, 0); A.headSet = true; }
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) springTurn(A.head, A.headSpin, _headWant, calm ? HEAD_QUICK : 24, 1, Math.min(left, 1 / 60));
  // (only as far from where his chest and the pose have it as a neck goes)
  turnBetween(_limbTorque, _headPosed, A.head);
  const far = _limbTorque.length();
  const by = HEAD_FAR * Math.tanh(far / HEAD_FAR) * A.steady * (1 - smoothstep01(ent.edge.sure));
  if (far > 1e-5) _headPosed.premultiply(_aliveQ.setFromAxisAngle(_limbTorque.multiplyScalar(1 / far), by));
  anglesOfQuat(neck, _headPosed.premultiply(_headChest.invert()));
}
// The middle of his back, half way from his hips to his chest, and a moment behind them both
function layBack(ent, model, dt) {
  const A = ent.alive;
  readBone(model.rig, PERSON_BONES.PELVIS, _aliveQ, _limbDir);
  readBone(model.rig, PERSON_BONES.CHEST, _headChest, _limbDir);
  _headWant.set(0, 0, 0, 1).slerp(_aliveQ.invert().multiply(_headChest), 0.5);
  if (A.on <= 0) { A.back.copy(_headWant); A.backSpin.set(0, 0, 0); } else {
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) springTurn(A.back, A.backSpin, _headWant, mix(40, BACK_QUICK, A.on), 0.8, Math.min(left, 1 / 60));
  }
  model.waist.copy(A.back);
}
const HELD_SHOULDER = [0.19, 0.48]; // m: a shoulder, out from his middle and up from his hips

function createBodyForces() {
  const vector = () => new THREE.Vector3();
  return {
    pushed: vector(), time: 0, idle: 1,      // (what the controller has done to his speed since the last frame)
    share: 0,                                // how much of it all shows, by what he's doing
    load: vector(), used: vector(),          // g, in the world: what he feels, and what he's got used to
    tight: -1, snap: 0, line: vector(),      // s since the web pulled tight (-1: it hasn't), how hard, and which way
    tone: 0.2, gust: 0, firm: {},             // (firm: how firmly he holds each limb, see firmLeg)
    give: 0, giveSpeed: 0,                   // how far his legs have given to a landing (see given)
    lean: 0, leanSpeed: 0,                   // rad: on foot, how far he's leaning forward against his own weight
    pull: 0, pullSpeed: 0, wave: [0, 0, 0, 0], waveSpeed: [0, 0, 0, 0], // stretched out (+) or gathered in (-): shoulder, hips, knees, feet
    sink: 0, sinkSpeed: 0,                   // m, away along the web
    sway: vector(), swaySpeed: vector(),
    limbs: Object.fromEntries(Object.keys(LIMBS).map((name) => [name, { off: vector(), speed: vector() }])),
    hinges: Object.fromEntries(Object.keys(HINGES).map((name) => [name, { off: 0, speed: 0 }])),
    // The webs stuck to something, the first strand's and the second's, as they were last seen, with what hangs loose from his hand...
    webs: [0, 1].map(() => ({ stuck: false, from: vector(), to: vector(), normal: vector(), rope: createLoose(), grip: 0, side: 0, gap: 0 })),
    // ...and those he has let go of, springing back
    freed: Array.from({ length: FREED }, () => ({ time: 1, length: 0, from: vector(), to: vector(), normal: vector(), speed: vector(), rope: createLoose() }))
  };
}
function stillBody(B) {
  B.give = B.giveSpeed = B.lean = B.leanSpeed = 0;
  B.giveLegs = 1;
  B.time = B.share = B.pull = B.pullSpeed = B.sink = B.sinkSpeed = B.snap = 0;
  B.tight = -1; B.idle = 1;
  for (const H of B.webs) { H.stuck = false; clearLoose(H.rope); }
  for (const F of B.freed) F.time = 1;
  B.wave.fill(0); B.waveSpeed.fill(0);
  for (const v of [B.pushed, B.sway, B.swaySpeed]) v.set(0, 0, 0);
  B.load.set(0, 1, 0); B.used.set(0, 1, 0);
  for (const name in B.limbs) { B.limbs[name].off.set(0, 0, 0); B.limbs[name].speed.set(0, 0, 0); }
  for (const name in B.hinges) B.hinges[name].off = B.hinges[name].speed = 0;
}
// Tells his body that his speed changed by (x, y, z) m/s in `dt` seconds. (Only the game does: the poses in the editor
// are seen just as they are, but for its whole swing, which says what the swing would do)
function feelLoad(ent, x, y, z, dt) {
  const B = ent.body;
  B.pushed.x += x; B.pushed.y += y; B.pushed.z += z;
  B.time += dt;
}

// Whether the web he's thrown has pulled tight yet, and the load on him this frame
const _loadNow = new THREE.Vector3();
const _loadBody = new THREE.Vector3();
const _loadPart = new THREE.Vector3();
const _limbDir = new THREE.Vector3();
const _limbTorque = new THREE.Vector3();
const _swayKeep = new THREE.Quaternion();
const _qLimb = new THREE.Quaternion();
const _qLimbTurn = new THREE.Quaternion();
const _qBodyBack = new THREE.Quaternion();
const _qChestIn = new THREE.Quaternion();
function feelWeb(ent, dt) {
  const B = ent.body, web = ent.web;
  B.idle = B.time > 0 ? 0 : B.idle + dt;
  if (B.idle > 0.25) { if (B.share > 0 || B.tight >= 0) stillBody(B); return; }
  const F = HERO_MOVES.body;
  // What he feels: the change of his speed, less what gravity did of it
  const fresh = B.time > 0;
  if (fresh) {
    _loadNow.copy(B.pushed);
    _loadNow.y += GRAVITY * B.time;
    const most = LOAD_JOLT + 5 * GRAVITY * B.time, size = _loadNow.length();
    if (size > most) _loadNow.multiplyScalar(most / size);
    _loadNow.multiplyScalar(1 / (GRAVITY * B.time));
    B.pushed.set(0, 0, 0);
    B.time = 0;
  }
  const held = web.phase === 'attached' && web.shotTime > web.aimTime + webFlight(web) + WEB_SLACK;
  if (web.phase === 'none') B.tight = -1;
  else if (!held && B.tight < 0) { if (fresh && web.phase === 'attached') _loadNow.multiplyScalar(0.25); } // (not till it's seen to be tight)
  else if (B.tight >= 0) B.tight += dt;
  else {
    B.tight = 0;
    B.line.set(web.aim.x - ent.position.x, web.aim.y - ent.position.y - 1, web.aim.z - ent.position.z).normalize();
    // (how hard: by how hard the swing's turning him already)
    B.snap = 0.35 + 0.65 * smoothstep01((_loadNow.dot(B.line) - 0.8) / 2.6);
    B.sinkSpeed += 2.6 * B.snap * F.snap;
    ent.impact = Math.max(ent.impact, SNAP_VIEW * B.snap * F.snap); // (and the view gives a little with him)
  }
  const flying = ent.state === 'swing' || ent.state === 'air' || ent.state === 'whip';
  const posing = ent.perch.on || edging(ent) || dashing(ent) || ent.landing >= 0 || ent.brake.time >= 0;
  const want = flying ? (ent.gliding || ent.diving ? 0.35 : ent.flip < 1 ? 0.5 : 1) * (1 - 0.6 * web.surgeShare) : ent.state === 'ground' ? (posing ? (ent.landing >= 0 ? 0.5 : 0) : 0.75) * Math.min(1, F.weight) : ent.state === 'wallrun' ? 0.45 * Math.min(1, F.weight) : 0;
  B.share += (want - B.share) * (1 - Math.exp(-dt * 9));
}
function webFlight(web) {
  return Math.max(WEB_FLIGHT_MIN, (web.double ? Math.max(web.distance, web.distance2) : web.distance) / WEB.speed);
}
// How much he's still waiting for his web to pull tight (1: it's on its way; 0: it has him)
function webLoose(ent) {
  const B = ent.body;
  if (B.idle > 0.25 || ent.web.phase === 'none') return 0;
  return B.tight < 0 ? 1 : Math.max(0, 1 - B.tight / 0.07);
}

// How much of him is still in his flying pose, on a web that hasn't pulled tight. (Not as he zips up it: he's the one pulling, and what
// was left of flying in him took most of the tuck and the turn out of its first poses, over before the web was tight)
function stillFlying(ent) {
  return 0.7 * webLoose(ent) * (1 - (ent.web.phase === 'attached' ? smoothstep01(ent.web.surgeShare) : 0));
}

// (the air's unevenness, -1 .. 1, `own` setting one limb apart from another)
function gust(t, own) {
  return 0.7 * Math.sin(t * 3.7 + own * 5.3) + 0.3 * Math.sin(t * 6.1 + own * 9.7);
}
// A weight on a joint, pushed by `push` (rad/s²): a damped spring that stiffens the further it's taken
function swingOn(off, speed, push, stiff, damping, far, h) {
  const reach = off / far;
  return (speed + (push - off * stiff * stiff * (1 + 1.5 * reach * reach)) * h) / (1 + 2 * damping * stiff * h);
}
function moveBody(ent, dt) {
  const B = ent.body, web = ent.web;
  if (B.idle > 0.25 || dt <= 0) return;
  const F = HERO_MOVES.body, legs = ent.state !== 'ground';
  const hold = web.phase === 'attached' && B.tight >= 0;
  _qBodyBack.copy(ent.bodyQuat).invert();
  quatOfAngles(_qChestIn, ent.pose.spine).invert();
  const flying = legs && ent.state !== 'wall' && ent.state !== 'wallrun' && ent.state !== 'sling';
  const v = ent.velocity, pace = v.length();
  const afoot = ent.state === 'ground' && !edging(ent) && !ent.perch.on && ent.landing < 0 && ent.brake.time < 0;
  const firm = B.firm;
  firm.hipL = firm.knL = firm.ftL = firmLeg(ent, 'L'); firm.hipR = firm.knR = firm.ftR = firmLeg(ent, 'R');
  firm.shL = firm.elL = firmArm(ent, 'L'); firm.shR = firm.elR = firmArm(ent, 'R');
  firm.spine = firm.neck = (firm.hipL + firm.hipR) * 0.35;
  const block = (firm.hipL + firm.hipR) * 0.5;
  // (a long web, and he lets it take him: further out along the pull, and slower about it)
  const long = hold ? smoothstep01((web.length - LONG_WEB[0]) / (LONG_WEB[1] - LONG_WEB[0])) : 0;
  let since = hold ? B.tight - dt : 1;
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    since += h;
    const jerk = since < SNAP_TIME ? Math.sin(Math.PI * Math.max(0, since) / SNAP_TIME) * SNAP_LOAD * B.snap * F.snap : 0;
    B.load.lerp(_loadNow, 1 - Math.exp(-h * LOAD_QUICK));
    // (on a web never quite, and see `want` below: the poses are drawn for an ordinary pull, so through the fast bottom of an arc he's drawn out a
    // little heavier all along, and near the top, hardly pulled at all, he's lighter)
    const heavy = hold ? Math.max(0.85, Math.min(1.25, 0.75 + 0.25 * LOAD_DRAWN / Math.max(0.2, B.load.length()))) : 1;
    _loadPart.copy(B.load).multiplyScalar(heavy);
    B.used.lerp(_loadPart, 1 - Math.exp(-h * (legs ? LOAD_USED : 8)));
    const strain = B.load.length() + jerk, usual = B.used.length();
    B.tone += ((hold ? 0.45 + 0.55 * Math.min(1, strain / 2.5) : legs ? 0.2 : 0.8) - B.tone) * (1 - Math.exp(-h * 7));
    // Stretched out as he's pulled harder than he's used to, gathered in as his weight goes off him, or getting
    // ready for the pull that's coming
    const loose = webLoose(ent);
    const want = !flying ? 0 : loose > 0 ? -0.55 * loose : Math.max(-0.7, Math.min(1.1, (strain - usual) * 0.42 + (hold ? Math.max(-0.3, Math.min(0.4, (B.load.length() - LOAD_DRAWN) * 0.45)) + 0.45 * long * Math.min(1, B.load.length()) : 0))) * (1 - 0.8 * (hold ? web.surgeShare : 0)); // (climbing it, his arms are busy)
    const comes = loose > 0 ? GATHER_RATE : PULL_RATE, runs = loose > 0 ? GATHER_RATE : WAVE_RATE;
    B.pullSpeed = (B.pullSpeed + (want - B.pull) * comes * comes * h) / (1 + 2 * 0.95 * comes * h);
    B.pull += B.pullSpeed * h;
    let before = B.pull;
    for (let i = 0; i < B.wave.length; i++) {
      B.waveSpeed[i] = (B.waveSpeed[i] + (before - B.wave[i]) * runs * runs * h) / (1 + 2 * 0.95 * runs * h);
      B.wave[i] += B.waveSpeed[i] * h;
      before = B.wave[i];
    }
    B.sinkSpeed = (B.sinkSpeed - B.sink * 12 * 12 * h) / (1 + 2 * 0.6 * 12 * h);
    B.sink += B.sinkSpeed * h;
    // His legs giving to a landing; and his lean, on foot, by how hard he's speeding up (forward) or pulling up (back)
    B.giveSpeed = (B.giveSpeed + (ent.crouch - B.give) * GIVE_RATE * GIVE_RATE * h) / (1 + 2 * 0.62 * GIVE_RATE * h);
    B.give += B.giveSpeed * h;
    B.giveLegs = (B.giveLegs ?? 1) + ((givesChest(ent) ? 0 : 1) - (B.giveLegs ?? 1)) * (1 - Math.exp(-h * 10));
    const speeding = afoot ? (ent.settle.time >= 0 ? 0.35 : 1) * (B.load.x * Math.sin(ent.heading) + B.load.z * Math.cos(ent.heading)) * F.weight : 0;
    const leaning = Math.max(-LEAN_MOST, Math.min(LEAN_MOST * 0.8, speeding * 0.3));
    B.leanSpeed = (B.leanSpeed + (leaning - B.lean) * LEAN_RATE * LEAN_RATE * h) / (1 + 2 * 0.6 * LEAN_RATE * h);
    B.lean += B.leanSpeed * h;
    // The load's change, as a pull on every part of him the other way, and the air's
    _loadBody.subVectors(B.used, B.load).addScaledVector(B.line, -jerk);
    if (flying) _loadBody.addScaledVector(v, -WIND_DRAG * pace / (MAX_SPEED * MAX_SPEED));
    _loadBody.applyQuaternion(_qBodyBack);
    // His whole figure turns about the shoulder he hangs from, to hang in line with the pull
    B.gust += h * (0.35 + 0.65 * pace / MAX_SPEED);
    const windy = flying ? WIND_GUST * Math.min(1, (pace / MAX_SPEED) ** 2) * F.trail : 0;
    const S = B.sway, out = hold && !web.double && web.style !== SWING_BOTH_HANDS ? web.side * HELD_SHOULDER[0] : 0;
    if (hold) _limbTorque.set(out, HELD_SHOULDER[1], 0).cross(_loadPart.copy(_loadBody).negate());
    else _limbTorque.set(0, 0, 0);
    for (const axis of ['x', 'y', 'z']) {
      B.swaySpeed[axis] = swingOn(S[axis], B.swaySpeed[axis], _limbTorque[axis] * 24 * (1 - 0.35 * block) * F.sway * (axis === 'y' ? 0.5 : 1), mix(6.5 - long, 9.5, Math.max(B.tone, block)), 0.6, 0.28, h);
      S[axis] += B.swaySpeed[axis] * h;
    }
    for (const name in LIMBS) {
      const [gain, slack, braced, damping, far] = LIMBS[name], limb = B.limbs[name];
      const arm = name.startsWith('sh'), leg = name.startsWith('hip');
      const mine = leg || name === 'spine' ? _loadBody : _loadPart.copy(_loadBody).applyQuaternion(_qChestIn);
      if (name === 'spine') {
        // (his chest's drawn up by the shoulder that's held, or just drags on his hips)
        if (hold) _limbDir.set(out, 0.3, 0).negate(); else _limbDir.set(0, 0.45, 0);
      } else if (name === 'neck') _limbDir.set(0, 0.8, 0.35);
      else _limbDir.set(0, -1, 0).applyQuaternion(quatOfAngles(_qLimb, ent.pose[name]));
      _limbTorque.crossVectors(_limbDir, mine);
      const pull = arm && B.held?.[name] ? 0 : leg && !legs ? 0 : gain * F.trail;
      const f = firm[name], stiff = mix(mix(slack * (1 - 0.15 * long), braced, B.tone), FIRM_STIFF, f) * (pull ? 1 : 1.6), damped = mix(damping, 1, f);
      const blown = pull ? gain * windy * (1 - f) * (leg ? 1 : arm ? 0.9 : 0.4) : 0, own = gain + (name.endsWith('R') ? 2.6 : 0);
      for (const axis of ['x', 'y', 'z']) {
        const push = _limbTorque[axis] * pull * (1 - 0.6 * f) + (blown && axis !== 'y' ? blown * gust(B.gust, own + (axis === 'x' ? 0 : 1.7)) * (axis === 'x' ? 1 : 0.6) : 0);
        limb.speed[axis] = swingOn(limb.off[axis], limb.speed[axis], push, stiff, pull ? damped : 1, far, h);
        limb.off[axis] += limb.speed[axis] * h;
      }
    }
    for (const name in HINGES) {
      const [gain, slack, braced, damping, far] = HINGES[name], hinge = B.hinges[name], side = name.slice(-1);
      const arm = name.startsWith('el'), root = ent.pose[(arm ? 'sh' : 'hip') + side];
      _loadPart.copy(_loadBody);
      if (arm) _loadPart.applyQuaternion(_qChestIn);
      _loadPart.applyQuaternion(quatOfAngles(_qLimb, root).invert());
      const foot = name.startsWith('ft');
      const bent = foot ? ent.pose[`kn${side}`].x + ent.pose[name].x - 1.1 : ent.pose[name].x;
      const push = -Math.cos(bent) * _loadPart.z + Math.sin(bent) * _loadPart.y;
      const pull = arm && B.held?.[`sh${side}`] ? 0 : !arm && !legs ? 0 : gain * F.trail;
      const f = firm[name];
      hinge.speed = swingOn(hinge.off, hinge.speed, push * pull * (1 - 0.6 * f), mix(mix(slack, braced, B.tone), FIRM_STIFF, f) * (pull ? 1 : 1.6), pull ? mix(damping, 1, f) : 1, far, h);
      hinge.off += hinge.speed * h;
    }
  }
}
// Lays it on, before the body is posed: his whole figure's sway and drop (`pelvis` moved with it), and his trunk and
// legs. (His arms after they've been put on their webs: see trailArms.) takeOffForces undoes it once he's posed
const _forceKeep = {};
for (const name of JOINTS) _forceKeep[name] = { x: 0, y: 0, z: 0 };
let _forced = false;
let _lagged = 0;                 // m: how far below where he is he's drawn, pushing off (see jumpLag)
function givesChest(ent) {
  return ent.state === 'ground' && (ent.landing >= 0 || ent.brake.time >= 0 || ent.perch.on);
}
function layForces(ent, pelvis) {
  const B = ent.body, w = B.share, free = 1 - smoothstep01(ent.edge.sure);
  _forced = B.idle <= 0.25 && w > 1e-3;
  _lagged = 0;
  if (!_forced) return;
  const F = HERO_MOVES.body, pose = ent.pose;
  for (const name of JOINTS) { const k = _forceKeep[name], j = pose[name]; k.x = j.x; k.y = j.y; k.z = j.z; }
  _swayKeep.copy(ent.bodyQuat);
  if (ent.state === 'swing' || ent.state === 'air' || ent.state === 'whip') {
    pelvis.addScaledVector(B.line, -B.sink * w);
    const size = B.sway.length() * w * free;
    if (size > 1e-5) {
      _limbDir.set(0, HELD_SHOULDER[1], 0).applyQuaternion(ent.bodyQuat);
      ent.bodyQuat.multiply(_qLimbTurn.setFromAxisAngle(_limbTorque.copy(B.sway).normalize(), size));
      pelvis.add(_limbDir).sub(_limbDir.set(0, HELD_SHOULDER[1], 0).applyQuaternion(ent.bodyQuat));
    }
  }
  // Landing, his legs give under him and push back up; down on a knee, or held by his webs, only his chest's carried on down
  // (and jumping straight up out of it, he comes up out of it as he goes)
  if ((ent.state === 'ground' || (ent.state === 'air' && ent.pushed < 0.5)) && Math.abs(B.give) > 1e-3) {
    const c = given(ent);
    // (from the one to the other over a moment: jumping or running on out of a skid, his legs were not bent a frame ago)
    const legs = c * (B.giveLegs ?? 1), chest = c - legs;
    pose.spine.x += 0.3 * chest; pose.neck.x += 0.15 * chest;
    for (const side of ['L', 'R']) { pose[`hip${side}`].x -= 1.1 * legs; pose[`kn${side}`].x += 1.9 * legs; pose[`ft${side}`].x -= 0.5 * Math.max(0, legs); }
    pelvis.y -= 0.3 * legs;
  }
  // On foot he leans on his own weight: into setting off, and back against pulling up, feet out ahead of him
  // (jumping, he straightens out of it as he goes)
  if ((ent.state === 'ground' || ent.state === 'air') && Math.abs(B.lean) > 1e-4) ent.bodyQuat.multiply(_qLimbTurn.setFromAxisAngle(_limbDir.set(1, 0, 0), B.lean * free));
  for (const name of ['spine', 'neck', 'hipL', 'hipR']) turnJoint(pose[name], B.limbs[name].off, name === 'neck' ? w * (1 - ent.alive.steady) * free : name === 'spine' ? w * free : w);
  // Jumping he's off the ground at once, as the button asks, but he's seen to bend and push first: for a moment his feet stay
  // where they were as his knees bend and straighten under him, then he's caught up with where he is
  _lagged = ent.pushBelow;
  pelvis.y -= _lagged;
  if (ent.state === 'air' && ent.pushed < PUSH_DIP) {
    const bend = Math.sin(Math.PI * ent.pushed / PUSH_DIP) ** 2 * ent.pushDip * Math.min(1, F.weight);
    for (const side of ['L', 'R']) { pose[`hip${side}`].x -= 0.62 * bend; pose[`kn${side}`].x += 1.1 * bend; pose[`ft${side}`].x -= 0.4 * bend; }
    pose.spine.x += 0.3 * bend;
    pelvis.y -= 0.15 * bend;
  }
  // The pull running down him: drawn out long, or gathered in
  const s = w * F.stretch, [chest, hips, knees, feet] = B.wave;
  const out = (x) => Math.max(0, x) * s, inward = (x) => Math.max(0, -x) * s;
  pose.spine.x = pose.spine.x * (1 - 0.45 * Math.min(1, out(chest))) - 0.1 * out(chest) + 0.2 * inward(chest);
  pose.neck.x += 0.16 * out(chest) - 0.1 * inward(chest);
  for (const side of ['L', 'R']) {
    const hip = pose[`hip${side}`], kn = pose[`kn${side}`], ft = pose[`ft${side}`], give = 1 - 0.85 * (B.firm[`hip${side}`] ?? 0);
    if (hip.x < 0) hip.x *= 1 - 0.3 * give * Math.min(1, out(hips));
    hip.x -= (side === 'L' ? 0.42 : 0.3) * give * inward(hips);
    kn.x = kn.x * (1 - 0.5 * give * Math.min(1, out(knees))) + (side === 'L' ? 0.4 : 0.48) * give * inward(knees) + B.hinges[`kn${side}`].off * w;
    ft.x += 0.2 * give * out(feet) + B.hinges[`ft${side}`].off * w;
    // (a knee only bends the one way, and only so far; an ankle not much)
    kn.x = Math.max(Math.min(0.04, _forceKeep[`kn${side}`].x), Math.min(Math.max(2.5, _forceKeep[`kn${side}`].x), kn.x));
    ft.x = Math.max(Math.min(-0.5, _forceKeep[`ft${side}`].x), Math.min(Math.max(1, _forceKeep[`ft${side}`].x), ft.x));
  }
}
// ...his arms: the free one trailing as its weight has it, the one on the web given a little till it's pulled straight.
// (webArms puts back their own angles, see restoreArms)
function trailArms(ent) {
  if (!_forced) return;
  const B = ent.body, w = B.share, s = w * HERO_MOVES.body.stretch;
  B.held ||= {};
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 'L' : 'R', arm = ent.armAim.each[i], el = ent.pose[`el${side}`];
    // (nor does an arm on its way to join the other on the web: it's reaching)
    const web = ent.web, reaching = web.phase !== 'none' && web.style === SWING_BOTH_HANDS;
    // (nor the fist he's come down on)
    B.held[`sh${side}`] = arm.held || reaching || (side === 'R' && ent.state === 'ground' && ent.landing >= 0);
    turnJoint(ent.pose[`sh${side}`], B.limbs[`sh${side}`].off, w * (1 - ent.armAim.second));
    if (B.held[`sh${side}`]) continue;
    const was = el.x;
    el.x = Math.max(Math.min(-2.4, was), Math.min(Math.max(-0.03, was), was * (1 - 0.35 * Math.min(1, Math.max(0, B.wave[1]) * s)) - 0.4 * Math.max(0, -B.wave[1]) * s + B.hinges[`el${side}`].off * w));
  }
}
function takeOffForces(ent) {
  if (!_forced) return;
  ent.bodyQuat.copy(_swayKeep);
  for (const name of JOINTS) { const k = _forceKeep[name], j = ent.pose[name]; if (!isArmJoint(name)) { j.x = k.x; j.y = k.y; j.z = k.z; } }
}
function isArmJoint(name) {
  return name.startsWith('sh') || name.startsWith('el');
}
// Turns a joint by `by` (its axis, as long as its angle, in the frame it hangs from), the share w of it
function turnJoint(j, by, w) {
  const angle = by.length() * w;
  if (angle < 1e-5) return;
  _qLimbTurn.setFromAxisAngle(_limbTorque.copy(by).normalize(), angle);
  anglesOfQuat(j, _qLimbTurn.multiply(quatOfAngles(_qLimb, j)));
}
// His shoulder drawn up towards the web he hangs from, by how hard it's pulling
function pullShoulder(ent, model) {
  const B = ent.body, web = ent.web;
  if (!_forced || web.phase !== 'attached' || B.tight < 0) return;
  const by = 0.055 * Math.max(0, Math.min(1.2, B.wave[0])) * B.share * HERO_MOVES.body.stretch;
  if (by < 1e-4) return;
  for (let i = 0; i < 2; i++) if (ent.armAim.each[i].held) shrug(model, i, B.line, by * Math.max(0, Math.min(1, ent.armAim.each[i].weight)));
}
// How the strand hangs: down in a curve till it's pulled tight and whenever there's no weight on it (m, at its middle), and
// shaking just after
function webHang(ent, len) {
  const B = ent.body;
  if (B.idle > 0.25) return 0;
  const most = Math.min(1.7, len * 0.035) * HERO_MOVES.body.stretch;
  return WEB.sag * Math.min(1.7, most * (webLoose(ent) + 0.35 * Math.max(0, 1 - B.load.length()) * (B.tight >= 0 ? 1 : 0)));
}
function webShake(ent) {
  const B = ent.body, since = ent.plucked;
  // (and again, less, at each pull he gives it)
  const plucked = B.idle > 0.25 || since * WEB.wiggleFade > 4.8 ? 0 : 0.56 * WEB.wiggle * HERO_MOVES.body.snap * Math.exp(-since * WEB.wiggleFade * 0.83) * Math.sin(since * WEB.wiggleSpeed);
  if (B.idle > 0.25 || B.tight < 0 || B.tight * WEB.wiggleFade > 4.8) return plucked;
  return plucked + WEB.wiggle * B.snap * HERO_MOVES.body.snap * Math.exp(-B.tight * WEB.wiggleFade) * Math.cos(B.tight * WEB.wiggleSpeed);
}

// What hangs loose from his hand. His fist has one place on the web and keeps it, all the way through a pull: the web's elastic, and springs
// shorter above him as he throws himself up it. (It ran down through his fist before, and by the end of a zip there were metres of it
// loose under him.) So under his fist there's only the end he left there, a rope with its own weight (js/loose-web.js); and as his other
// hand takes it further up, for a moment, what was between the two (`gap`), which draws up again (LOOSE_BACK)
const LOOSE_BACK = 6;            // 1/s
const _bodyAt = Array.from({ length: 6 }, () => new THREE.Vector3());
const _looseBody = [[_bodyAt[0], _bodyAt[1], 0.17], [_bodyAt[2], _bodyAt[3], 0.1], [_bodyAt[4], _bodyAt[5], 0.1]];
const _webWay = new THREE.Vector3();
function looseBody(ent) { // (his trunk and his legs, that it goes round)
  const at = (i, bone, x, y) => _bodyAt[i].set(x, y, 0).applyMatrix4(ent.model.matrices[PERSON_BONES[bone]]);
  at(0, 'CHEST', 0, 1.35); at(1, 'PELVIS', 0, 0.95);
  at(2, 'THIGH_L', 0.09, 0.9); at(3, 'SHIN_L', 0.09, 0.1); at(4, 'THIGH_R', -0.09, 0.9); at(5, 'SHIN_R', -0.09, 0.1);
  return _looseBody;
}
function hangLoose(ent, rope, low, anchor, dt, side = 0, gap = 0) {
  // (he never has it by its very end: a little hangs below his fist from the moment it's tight, however he holds it)
  rope.tail = Math.min(1, rope.tail + dt * 6);
  rope.more *= Math.exp(-dt * LOOSE_BACK);
  if (rope.side && side !== rope.side) { rope.more += rope.gap; gap = 0; } // (by now it's the other hand that has it)
  rope.side = side; rope.gap = gap;
  moveLoose(rope, low, _webWay.subVectors(anchor, low).normalize(), rope.more + gap + WEB.tail * smoothstep01(rope.tail), looseBody(ent), ent.position.y - ent.altitude, dt);
}
// Where on the web his fist has it (metres from the wall, as long as it was when he took hold)
function gripOf(H, from, to) {
  if (!H.stuck || H.to.distanceToSquared(to) > 0.25) H.grip = from.distanceTo(to);
  return H.grip;
}
// He lets go of one: it springs back to what it's stuck to, and what hung from his hand is drawn up after it
function freeWeb(ent, H) {
  const F = ent.body.freed.reduce((a, b) => (b.time > a.time ? b : a));
  F.time = 0; F.from.copy(H.from); F.to.copy(H.to); F.normal.copy(H.normal); F.speed.copy(ent.velocity).multiplyScalar(0.6); F.grip = H.grip;
  const rope = F.rope; F.rope = H.rope; H.rope = rope; clearLoose(rope);
  F.length = F.rope.length;
}
const _strandTop = new THREE.Vector3();
const _strandLow = new THREE.Vector3();
function updateSpiderManVisuals(ent, dt, active) {
  const { model, webs, web, zip } = ent;
  // Taking off, he picks how he'll carry himself through this flight (not the same way twice running)
  if (ent.state === 'air' && ent.animState !== 'air') {
    const others = AIR_STYLES.filter((style) => style !== ent.airStyle);
    ent.airStyle = others[Math.floor(Math.random() * others.length)];
  }
  ent.animState = ent.state;
  changeGait(ent, dt);
  // How hard he's turning, for the lean into it
  const turning = dt > 0 ? angleDiff(ent.heading, ent.animHeading) / dt : 0;
  ent.animHeading = ent.heading;
  const flying = ent.state === 'air' || ent.state === 'swing';
  const bankWant = flying ? Math.max(-0.45, Math.min(0.45, turning * HERO_MOVES.feel.bank))
    : ent.state === 'ground' && !ent.perch.on && ent.brake.time < 0 ? Math.max(-0.3, Math.min(0.3, turning * 0.055 * Math.min(1, ent.speed / RUN_SPEED))) : 0;
  ent.bank += (bankWant - ent.bank) * (1 - Math.exp(-dt * 5));

  feelWeb(ent, dt);
  stepIdle(ent.still, dt, standsAbout(ent));
  targetPose(ent, _target);
  // Each joint follows its target like a damped spring: quick, with a little overshoot and settle (follow-through),
  // rather than easing in ever more slowly. Gentler on a web, where he flows from one attitude to the next
  if (!ent.poseSpeed) {
    ent.poseSpeed = {};
    for (const name of JOINTS) ent.poseSpeed[name] = { x: 0, y: 0, z: 0 };
  }
  const F = HERO_MOVES.feel;
  const swinging = ent.state === 'swing';
  // (jerked into the swing's pose as the web pulls tight, and at the poses' own pace from there)
  const flowing = supple(ent, dt);
  const jerked = swinging && ent.body.tight >= 0 ? 1 + (0.7 - 0.4 * flowing) * ent.body.snap * HERO_MOVES.body.snap * Math.exp(-ent.body.tight / 0.16) : 1;
  // (the walk and run are a cycle, not a change of pose: a spring soft enough to flow from one pose to the next would
  // smooth a fast cycle away, the legs barely moving at a full run. So the cycle is followed at its own fixed
  // quickness, whatever the feel is set to)
  const gait = ent.gaitShare || 0;
  const zipSnap = zipping(ent) ? HERO_MOVES.zip.snap : 0;
  // (and so are his zips up a web, two a second: thrown out as far and as fast as the rest of him, his elbows and knees too)
  const surgeSnap = swinging && web.phase === 'attached' ? HERO_MOVES.surge.snap * web.surgeShare : 0;
  // (and what has to be there in time to be seen: the shock of a landing taken in his legs, the tuck of a somersault)
  const sharp = ent.state === 'ground' && (ent.landing >= 0 || ent.brake.time >= 0 || (ent.groundTime < LANDING_SHOCK && ent.settle.time < 0)) ? LANDING_SNAP
    : ent.settle.time >= 0 ? mix(SETTLE_SNAP, 11, smoothstep01((ent.settle.time - SETTLE_DOWN) / 0.2))
    : ent.hop.on ? HOP_SNAP
    : ent.state === 'air' && ent.flip >= 1 && Math.max(pushing(ent), readyToLand(ent), readyForWall(ent)) > 0 ? mix(F.stiffness, LANDING_SNAP, Math.max(pushing(ent), readyToLand(ent), readyForWall(ent)))
    : ent.state === 'air' && ent.flip < 1 ? mix(TRICK_EASE, TRICK_SNAP, smoothstep01(ent.flip * ent.trickTime / 0.2)) : 0;
  // (and a crawl: a stride or two a second, followed at the crawl's own quickness and damping)
  const crawling = ent.state === 'wall';
  // (his stride itself he doesn't follow at all, a beat behind and evened out, but goes along with: what's eased is only how
  // far he still is from being in it)
  const last = ent.stride.last ||= Object.fromEntries(JOINTS.map((name) => [name, { x: 0, y: 0, z: 0 }]));
  const along = Math.min(gait, ent.stride.lastShare || 0);
  for (const name of JOINTS) {
    const cur = ent.pose[name], want = _target[name], was = last[name];
    if (along > 0) {
      if (name === 'shL' || name === 'shR') anglesOfQuat(cur, quatOfAngles(_qArmAim, was).invert().premultiply(quatOfAngles(_qArmPose, want)).multiply(quatOfAngles(_qArmNow, cur)));
      else { cur.x += (want.x - was.x) * along; cur.y += (want.y - was.y) * along; cur.z += (want.z - was.z) * along; }
    }
    was.x = want.x; was.y = want.y; was.z = want.z;
  }
  ent.stride.lastShare = gait;
  goAlongIdle(ent, along);
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    for (const name of JOINTS) {
      const cur = ent.pose[name], want = passedOn(ent, name, _target[name], (sharp || surgeSnap ? 0 : zipSnap ? 0.4 : 1) * flowing, h), speed = ent.poseSpeed[name];
      const stiff = (1 + (CORE_FIRST[name] ?? 0) * flowing) * (swinging ? Math.max((isLegJoint(name) ? F.swingLegStiffness : F.swingStiffness) * jerked, surgeSnap)
        : crawling ? mix(Math.max(F.stiffness, HERO_MOVES.crawl.snap), CLING_SNAP, ent.wall.slide)
        : zipSnap ? Math.max(F.stiffness, zipSnap) : Math.max(sharp, mix(F.stiffness, Math.max(F.stiffness, GAIT_SNAP), gait)));
      const damp = 2 * (swinging ? (surgeSnap ? mix(F.damping, Math.max(F.damping, SURGE_SETTLE), web.surgeShare) : F.damping) : crawling ? HERO_MOVES.crawl.settle : mix(sharp ? Math.max(F.damping, SHARP_SETTLE) : F.damping, GAIT_SETTLE, gait)) * stiff * (FAR_JOINT.test(name) ? 1 + 0.7 * flowing * (surgeSnap ? 1 - web.surgeShare : 1) : 1);
      if (name === 'shL' || name === 'shR') {
        const i = name === 'shL' ? 0 : 1;
        turnArm(ent.armAim.each[i], quatOfAngles(_qArmNow, cur), quatOfAngles(_qArmPose, want), ent.armAim.spin[i], ent.pose[i === 0 ? 'elL' : 'elR'].x, i === 0 ? 1 : -1, stiff, damp / (2 * stiff), h, inFlight(ent));
        anglesOfQuat(cur, _qArmNow);
        continue;
      }
      speed.x += ((want.x - cur.x) * stiff * stiff - speed.x * damp) * h;
      speed.y += ((want.y - cur.y) * stiff * stiff - speed.y * damp) * h;
      speed.z += ((want.z - cur.z) * stiff * stiff - speed.z * damp) * h;
      cur.x += speed.x * h; cur.y += speed.y * h; cur.z += speed.z * h;
      // (straightening again after the pull of a zip, an elbow stops at straight: it doesn't swing on through and bend backwards)
      if (zipSnap && (name === 'elL' || name === 'elR') && cur.x > 0) { cur.x = 0; speed.x = Math.min(0, speed.x); }
    }
  }

  bodyOrientation(ent, _qWant);
  // (gentler in the air and on the web, where the body flows from one attitude to the next)
  const turnRate = ent.state === 'whip' || ent.state === 'sling' ? 14 : ent.state === 'swing' ? 8 : ent.state === 'air' ? mix(6, 12, Math.max(readyToLand(ent), readyForWall(ent)))
    : ent.state === 'wall' ? mix(10, CLING_TURN, ent.wall.slide) : 10;
  const edged = ent.state === 'swing' || ent.edge.run ? edgeLegs(ent) : 0;
  if (edged > 0) _qWant.slerp(edgeTurn(ent.edge, ent.edge.time, _edgeQ), edged);
  turnBody(ent, _qWant, mix(turnRate, 14, edged), dt);
  // For the swing camera: his up along the web (only while swinging; it settles back to level otherwise)
  if (ent.state === 'swing' && web.phase === 'attached') {
    _axis.set(web.aim.x - ent.position.x, web.aim.y - ent.position.y - 1, web.aim.z - ent.position.z).normalize();
  } else {
    _axis.set(0, 1, 0);
  }
  ent.swingUp.lerp(_axis, 1 - Math.exp(-dt * 2.5)).normalize();
  pelvisOffset(ent, _pelvisWant);
  // (zipping up his web, he sinks on it a little as he takes hold, and is thrown up ahead of its coming in)
  if (surgeSnap > 0) _pelvisWant.addScaledVector(webLine(ent, _axis, 1), HERO_MOVES.surge.heave * surgeAt(web).heave * web.surgeShare);
  ent.pelvisOffset.lerp(_pelvisWant, 1 - Math.exp(-dt * 12));
  edgeBody(ent, dt);
  _pelvis.copy(ent.position).add(ent.pelvisOffset);
  // (crawling, he shifts his weight over towards the hand that's reaching)
  if (ent.state === 'wall' && ent.hold.along > 0) _pelvis.addScaledVector(_axis.set(1, 0, 0).applyQuaternion(ent.bodyQuat), smoothstep01(ent.hold.along) * holdSway(holdPhase(ent)));
  if (tumbling(ent.tumble)) {
    _pelvis.add(_axis.set(0, TUMBLE_MIDDLE, 0).applyQuaternion(ent.carryQuat)).sub(_axis.set(0, TUMBLE_MIDDLE, 0).applyQuaternion(ent.bodyQuat));
  }

  // The skinned body, posed in world space; the hands come back for the webs
  moveBody(ent, dt);
  layForces(ent, _pelvis);
  const leaned = leanFromHips(ent);
  workHips(ent, _pelvis, dt);
  steadyHead(ent, dt);
  webArms(ent, dt, _pelvis);
  trailArms(ent);
  takeStride(ent, dt);
  const swayed = strideHips(ent, _pelvis);
  model.rig.poseFK(ent.bodyQuat, _pelvis, ent.pose, model.hands);
  if (swayed) restoreHips(ent);
  restoreArms(ent);
  const planted = ent.state === 'ground' || ent.state === 'wallrun' || ent.state === 'sling';
  ent.footing = planted ? ent.footing + (1 - ent.footing) * (1 - Math.exp(-dt * 14)) : 0;
  if (planted && !edging(ent)) plantFeet(ent, model, ent.footing, dt);
  easeHips(ent, model, dt);
  // (pushing off, he goes up on his toes: they push him up, not through the floor)
  if (ent.hop.on && ent.pushed < PUSH_OFF + PUSH_CATCH) { const under = ent.pushFrom - lowestSole(model.rig, 0, 1, 0); if (under > 0) liftBody(model, 0, under, 0); }
  pullShoulder(ent, model);
  handsOnWeb(ent, model, dt);
  edgeFeet(ent, model, dt);
  if (!edging(ent)) stepFeet(ent, model, dt);
  if (ent.stride.on > 0 && !ent.feet.still) placeStride(ent, model, dt); else ent.stride.was = false;
  for (let i = 0; i < 2; i++) { const f = ent.stride.feet[i]; readBone(model.rig, PERSON_BONES[LEG_BONES[i][2]], _legQ[0], f.at); f.set = true; }
  holdWall(ent, model, dt);
  keepElbows(ent, model, dt);
  armsToWebs(ent, model, dt);
  layBack(ent, model, dt);
  shapeHands(ent, model, dt);
  writeHeroBones(model.rig, model.waist, model.grips, model.matrices, model.laid);
  if (leaned) standFromHips(ent);
  takeOffForces(ent);

  // The web wings open (and fold) over a quarter second
  ent.glide += ((ent.gliding ? 1 : 0) - ent.glide) * Math.min(1, dt * 8);
  if (active && ent.glide > 0.02) {
    webs.wings.position.set(0, 0, 0);
    webs.wings.material.opacity = 0.85 * Math.min(1, ent.glide * 1.5);
    layWings(model, webs.wings, ent.glide);
  } else {
    webs.wings.position.set(0, -500, 0);
  }

  ent.plucked += dt;
  _webEye.set(-Math.sin(ent.heading) * 5, 1.2, -Math.cos(ent.heading) * 5);
  const strand = webs.strand, held = ent.body.webs;
  // (each web that's stuck, as it's laid: `k` 0 the first strand's, 1 the second's)
  const stuck = [false, false];
  const hold = (k, from, to, normal) => { stuck[k] = true; const H = held[k]; H.from.copy(from); H.to.copy(to); H.normal.copy(normal); };
  const sling = ent.sling;
  const brake = ent.brake;
  const twin = active && (sling.phase !== 'none' || brake.time >= 0); // a web from each hand, laid here
  let from = null, to = null, fan = FLYING, normal = web.normal, surging = 0, gap = 0;
  if (active && brake.time >= 0 && sling.phase === 'none') {
    // Braking a landing: a web from each hand to the floor behind him, out in a blink, then stuck
    const out = Math.min(1, brake.time / 0.05);
    for (let i = 0; i < 2; i++) {
      if (brake.hand === (i === 0 ? -1 : 1)) { (i === 0 ? strand : webs.strand2).position.set(0, -500, 0); continue; }
      const hand = model.hands[i];
      brake.tips[i].lerpVectors(hand, brake.anchors[i], out);
      layStrand(i === 0 ? strand : webs.strand2, hand, brake.tips[i], out >= 1 ? STUCK : FLYING, UP, 0, 0, 0, out >= 1 ? gripOf(held[i], hand, brake.tips[i]) : undefined);
      if (out >= 1) { hold(i, hand, brake.tips[i], UP); hangLoose(ent, held[i].rope, hand, brake.tips[i], dt); }
    }
  } else if (active && sling.phase !== 'none') {
    // The slingshot: a web from each hand to its anchor, flying out, then stuck
    for (let i = 0; i < 2; i++) {
      const hand = model.hands[i], set = !sling.flying[i];
      if (set) sling.tips[i].copy(sling.anchors[i]);
      else sling.tips[i].lerpVectors(hand, sling.anchors[i], Math.max(0, Math.min(1, sling.travelled[i] / Math.max(1, hand.distanceTo(sling.anchors[i])))));
      layStrand(i === 0 ? strand : webs.strand2, hand, sling.tips[i], set ? STUCK : FLYING, sling.normals[i], 0, 0, 0, set ? gripOf(held[i], hand, sling.tips[i]) : undefined);
      if (set) { hold(i, hand, sling.tips[i], sling.normals[i]); hangLoose(ent, held[i].rope, hand, sling.tips[i], dt); }
    }
  } else if (active && web.phase !== 'none') {
    from = model.hands[web.side > 0 ? 0 : 1];
    // Zipping up it, the web runs down to the hand whose turn it is, and past his hip in it as he flies; as the other catches it
    // further up, it runs down through that one first, and then only to that one
    surging = web.phase === 'attached' && !web.double ? web.surgeShare : 0;
    if (surging > 0) {
      const at = surgeAt(web), hand = (side) => model.hands[side > 0 ? 0 : 1];
      _strandTop.lerpVectors(hand(at.side), hand(-at.side), at.caught);
      _strandLow.lerpVectors(hand(-at.side), hand(at.side), at.grip);
      from = _strandTop.lerp(from, 1 - surging);
      _strandLow.lerp(from, 1 - surging);
      if (web.surge >= 0) gap = hand(at.side).distanceTo(_strandLow); // (what his other hand has gone up past, once that's the one that has it)
    }
    const t = webShown(web, web.distance);
    if (t >= 1) {
      web.tip.copy(web.anchor);
      fan = STUCK;
    } else {
      // Flying out: the tip races to the anchor along a slight arc
      web.tip.lerpVectors(from, web.anchor, t);
      web.tip.y += Math.sin(t * Math.PI) * 1.2;
    }
    // (nothing to see while he's still pointing)
    to = t > 0 ? web.tip : null;
  } else if (active && zipWebOut(ent)) {
    const since = zip.anim >= 0 ? zip.anim : zip.time;
    from = model.hands[zip.side > 0 ? 0 : 1];
    zip.tip.lerpVectors(from, zip.anchor, Math.min(1, (since - ZIP_AIM_TIME) / 0.07));
    to = zip.tip;
    fan = since >= ZIP_AIM_TIME + 0.07 ? STUCK : FLYING;
    normal = zip.normal;
  }
  if (to) {
    const swung = web.phase !== 'none', since = zip.anim >= 0 ? zip.anim : zip.time, k = since - ZIP_AIM_TIME - 0.07;
    // (a zip's shakes as he yanks on it, as a swing's does as it catches him)
    // (`on`: which hand has it. As it passes to the other, further up, that one has another place on it)
    const H = held[0], on = swung ? web.side : zip.side, sides = H.stuck && H.side && H.side !== on;
    let grip;
    if (fan === STUCK) {
      gripOf(H, from, to);
      if (sides) H.grip -= H.gap;
      const up = surging > 0 && web.surge >= 0 ? model.hands[on > 0 ? 0 : 1].distanceTo(from) : 0;
      H.side = on; H.gap = up; grip = H.grip - up;
    }
    layStrand(strand, from, to, fan, normal, swung && surging <= 0 ? webHang(ent, from.distanceTo(to)) : 0,
      swung ? webShake(ent) : k > 0 ? 0.75 * WEB.wiggle * HERO_MOVES.body.snap * Math.exp(-k * WEB.wiggleFade) * Math.cos(k * WEB.wiggleSpeed) : 0, 0, grip);
    if (fan === STUCK) {
      hold(0, from, to, normal);
      if (!swung) hangLoose(ent, held[0].rope, from, to, dt);
      else if (web.phase === 'attached') hangLoose(ent, held[0].rope, surging > 0 ? _strandLow : ent.armAim.second >= 1 && !web.double ? model.hands[web.side > 0 ? 1 : 0] : from, to, dt, web.side, gap);
    }
  } else if (!twin) {
    strand.position.set(0, -500, 0);
  }
  // A double web's second strand, from the other hand
  webs.strand3.position.set(0, -500, 0);
  if (twin) {
    // (the slingshot's or the brake's, laid above)
  } else if (active && secondStrand(ent, model.hands, _strandLow, _strandTop)) {
    const S = ent.second, k = S.time - REDIRECT_TIGHT;
    const rope = held[1].rope;
    if (S.gone > 0) {
      layStrand(webs.strand2, _strandLow, _strandTop, STUCK, S.firstNormal, WEB.backSag * Math.sin(Math.PI * Math.min(1, S.gone * 1.2)), 0, smoothstep01(S.gone * 1.3));
      // (what hung from the one he let go of is drawn up after it: his first, if he goes on by the second)
      if (S.swapped && held[0].rope.count && !rope.count) { held[1].rope = held[0].rope; held[0].rope = rope; }
      const R = held[1].rope;
      if (R.count) { R.freed ||= R.length; moveLoose(R, _strandLow, _webWay.subVectors(_strandTop, _strandLow).normalize(), R.freed * (1 - smoothstep01(S.gone / 0.35)), [], -Infinity, dt); }
    } else {
      S.grip = k > 0 ? S.grip || _strandLow.distanceTo(_strandTop) : 0;
      layStrand(webs.strand2, _strandLow, _strandTop, k > 0 ? (S.bent ? 0 : STUCK) : FLYING, S.normal, 0, k > 0 ? WEB.wiggle * Math.exp(-k * WEB.wiggleFade) * Math.cos(k * WEB.wiggleSpeed) : 0, 0, S.grip || undefined);
      if (k > 0) hangLoose(ent, rope, _strandLow, _strandTop, dt);
    }
    if (S.bent) layStrand(webs.strand3, _strandTop, S.anchor, STUCK, S.normal);
  } else if (surging > 0 && to) {
    layStrand(webs.strand2, _strandLow, _strandTop, 0, web.normal, 0, 0, 0, held[0].grip - gap);
  } else if (to && web.phase !== 'none' && ent.armAim.second >= 1) {
    // (held in both hands, it runs down through the first to the second)
    layStrand(webs.strand2, model.hands[web.side > 0 ? 1 : 0], from, 0, web.normal);
  } else if (active && web.double && web.phase !== 'none' && webShown(web, web.distance2) > 0) {
    const from2 = model.hands[web.side > 0 ? 1 : 0];
    const t = webShown(web, web.distance2);
    web.headTip.lerpVectors(from2, web.anchor2, t);
    if (t < 1) web.headTip.y += Math.sin(t * Math.PI) * 1.2;
    layStrand(webs.strand2, from2, web.headTip, t >= 1 ? STUCK : FLYING, web.normal2, webHang(ent, from2.distanceTo(web.headTip)), -webShake(ent), 0, t >= 1 ? gripOf(held[1], from2, web.headTip) : undefined);
    if (t >= 1) { hold(1, from2, web.headTip, web.normal2); hangLoose(ent, held[1].rope, from2, web.headTip, dt); }
  } else {
    webs.strand2.position.set(0, -500, 0);
  }

  // Those he has let go of since he was last seen spring back to the wall, hanging as they go; and so does what hung from his hand. (A
  // second web's own letting go is above)
  const second = active && ent.second.live, seen = active && ent.body.idle <= 0.25;
  for (let k = 0; k < 2; k++) {
    const H = held[k];
    if (H.stuck && !stuck[k]) { if (seen && !(second && ent.second.gone > 0)) freeWeb(ent, H); else if (!second) clearLoose(H.rope); }
    else if (!stuck[k] && !(k === 1 && second)) clearLoose(H.rope);
    H.stuck = stuck[k];
    layLoose(webs.loose[k], H.rope);
  }
  ent.body.freed.forEach((F, i) => {
    const { line, loose } = webs.freed[i];
    if (!seen || F.time >= Math.min(0.95, WEB.backTime)) { F.time = 1; line.position.set(0, -500, 0); loose.position.set(0, -500, 0); return; }
    F.time += dt;
    const u = Math.min(1, F.time / WEB.backTime);
    F.from.addScaledVector(F.speed, dt * (1 - u));
    // (back to where its fan opens, as that sinks to the wall)
    const kept = heldAt(F.to);
    _strandTop.lerpVectors(F.from, kept ? fallenApex(kept, F.normal, _strandLow) : F.to, 0.97 * u * u);
    const long = Math.min(1, F.from.distanceTo(F.to) / 22); // (a short one, to the floor behind him, hangs less)
    layStrand(line, _strandTop, F.to, STUCK, F.normal, WEB.backSag * long * Math.sin(Math.PI * Math.min(1, u * 0.9)), 0.25 * long * (1 - u) * Math.cos(F.time * 40), smoothstep01(u * 1.3), F.grip);
    if (F.rope.count) moveLoose(F.rope, _strandTop, _webWay.subVectors(F.to, _strandTop).normalize(), F.length * (1 - smoothstep01(u * 1.1)), [], -Infinity, dt);
    layLoose(loose, F.rope);
  });

  const lines = webs.lines;
  for (const splat of webs.splats) {
    if (!splat.held && splat.life > 0) splat.life = Math.max(0, splat.life - dt / Math.max(0.1, WEB.stays));
    // (nothing till its strand has got there; and while one ends there, the fan is that one's)
    const drawn = lines.some((line) => line.position.y > -400 && line.userData.at?.distanceToSquared(splat.at) < 0.04);
    splat.struck ||= drawn;
    if (!splat.struck || splat.life <= 0) { splat.mesh.position.y = -500; splat.laid = ''; continue; }
    const want = drawn || splat.held ? 'round' : 'left';
    if (splat.laid !== want && layWall(splat.mesh, splat.at, splat.normal, want === 'left')) splat.laid = want;
    splat.mesh.material.opacity = Math.min(1, splat.life * 1.5);
  }
  webs.group.updateMatrixWorld(true);
}

export {
  softReach, holdPath, holdSway, holdSpan, handLean,
  wallFace,
  cadence, angleDiff, elbowRoll, handLine, turnArm, keepElbows, hardTurn, turnBend, surgeAt, surgeIn, surgePose, surgeWhen, SURGE_POSES, SURGE_WIND, SURGE_LATE, bendZipArm, stillFlying,
  HERO_MOVES, HERO_MOVES_DEFAULT, setHeroMoves, JOINTS as HERO_JOINTS, GROUND_JUMP, SETTLE_DOWN, changeGait, wallHitSpeed, wallRunSpeedAfter, WALL_RUN_DRAG, wallZipLift, SLING_DRAW, TRICKS, FLAIL_POSES, FLAIL_SHOWN, flailPose, gaitPose, feelLoad, feelWeb, moveBody, supple, passedOn, heldOn, tugRate,
  createSpiderManEntity, createSpiderManState, changeSpiderMan, updateSpiderMan, updateSpiderManVisuals, resetSpiderMan,
  EDGE, edging, viewOverEdge, perchOnRooftop, clipCameraToBuildings, findAnchor, rayBox, footprintContains
};
