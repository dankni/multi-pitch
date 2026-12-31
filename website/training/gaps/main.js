/* Tindeq Arcade: run, and hold a pull to climb the walls - on a Tindeq Progressor
   (progressor.js), or holding the screen or the space bar. A pull close to a
   wall leaps the runner onto it, and holding it climbs; further out, a pull
   just jumps - on a Progressor, one of coinKg or more. Reach a wall without a
   pull and the runner gets on and climbs for wallGrace anyway. On it, a pull from the wall's kg to tooMuch over it climbs;
   more than that, or up to hangBelow under it, hangs off one arm; any less
   hangs until dipGrace is up, then falls. The first wallGrace on a wall climbs
   whatever the pull. Without a Progressor, holding the
   screen stands in for one, its pull rising fakeRate a second while held and
   falling as fast when not. Now and then a wasp, or a pair, flies round a spot on a wall - two spots on a long one:
   touching it costs half a heart, so hang below it until it is out of the way. None comes down into a wall's first waspClear. A wall is its seconds of climbing high,
   so it wants that long a pull - and, on a Progressor, its own kg, which leans
   it: a slab for the lightest, overhanging at the max pull. The first
   warmUpWalls ask no more than warmUpShare of the max pull, and so do the
   first after a fall, for the other arm. At the top the
   runner runs on, a wall higher. On a Progressor a coinKg pull starts a run as
   well as the button. After the first fall the runner walks back from the wall
   and waits for a coinKg pull on the other arm - or a hold of the screen - to go
   again; the second is game over. The score
   is the metres climbed times each wall's kg, as they are climbed, and
   coinPoints a coin jumped for. On a Progressor only its pull counts, not the
   screen. No voice, only beeps: what to do is written over the runner.
   Distances are in metres and times in seconds; the course scrolls past a
   runner who stays put on screen.
   After levelUpWalls the runner stops to pick a level, from chooseWait in: on a Progressor, a pull
   held in one of levelBands for chooseHold, or a button, or a tap of the screen
   for level 1. Level 2's rock is grey and its walls about half as high but
   worth double, with far longer flats between them that have gaps in to jump.
   Falling in a gap costs half a heart: the runner catches its far side, climbs
   out and waits there for a pull to run on. No wasps or mushrooms there, but
   still coins.
   Under the cog, the game can be swapped for a max hang routine (routine). */

const app = { "logKey" : "gapsLog" };
const progressor = makeProgressor();
const maxPullKey = "gapsMaxPull";
const climberKey = "gapsClimber";
const previewSize = [48, 64];   // px, as .climber-preview in style.css
const defaultMaxPull = 20;
const leastKg = 2;           // the lightest pull a wall asks for

const runSpeed = 3;          // m/s
const climbSpeed = 2.4;      // m/s up a wall, so a wall is climbSpeed metres high a second of its pull
const oldClimbSpeed = 3;     // what it was before scores were kept, for those runs
const shortestPull = 3;
const longestPull = 10;
// The ground is set out in seconds of running, so the speed changes the metres, not the timing
const firstRunIn = 5 * runSpeed;     // before the first wall
const longestRest = 8 * runSpeed;    // between walls,
const shortestRest = 3 * runSpeed;   // shrinking by restStep a wall topped
const restStep = 0.5 * runSpeed;
const leapReach = 0.6;       // how near a wall a pull leaps onto it
const coinKg = 5;            // on a Progressor, the least pull that jumps - high enough for a coin
const coinHeight = 2.1;      // metres up from the ground, over the runner's head
const coinSize = 0.6;
const coinReach = 0.45;      // how near the runner's middle, along, a coin is taken
const jumpSpeed = 4.5;       // m/s up, off the ground
const jumpFall = 14;         // m/s², bringing a jump back down
const handRise = 1;          // how far above the feet the hands hold the wall
const mostSlant = 0.15 * 90; // degrees off vertical: a slab for the lightest pull, overhanging for the max
const dipGrace = 0.5;        // seconds out of a wall's kg band, hanging, before it counts as letting go
const wallGrace = 0.5;       // seconds onto a wall that climb whatever the pull
const hangBelow = 2;         // kg under a wall's that hangs rather than climbs - no lower than half its kg
const tooMuch = 5;           // kg over a wall's that is too hard a pull
const fakeRate = 10;         // kg a second, 1 every tenth
// The gauge's top: room over a max pull wall for its band and for pulling too hard
const gaugeKg = () => game.maxPull + 2 * tooMuch;
const waspChance = 0.35;     // of a spot on a wall past the warm up having one
const twoSpotRoom = 4;       // metres above waspClear that make room for two spots
const pairChance = 0.2;      // of a spot's wasp having another with it
const pairGap = 0.7;         // metres the second of a pair flies above the first
const waspClear = 5;         // metres at the foot of a wall no wasp comes down into
const pairLag = 0.04;        // of a turn it trails by
const waspReach = 2;         // metres either way of its middle, along
const waspOut = 2.2;         // its middle, out from the face: at its nearest it all but touches it
const waspBob = 0.4;         // metres up and down as it goes round
const waspPeriod = 4;        // seconds round
const waspSize = 1;
const stingSafe = 1.5;       // seconds after a sting before another
const warmUpWalls = 3;
const warmUpShare = 0.6;
const warnAhead = 2 * runSpeed;      // before a wall to say pull, if not yet
const fallAccel = 20;        // m/s², a quicker fall than gravity's
const fallSeconds = 1;       // at the least, from letting go to it being over
const lieSeconds = 0.4;      // on the ground after a long fall
const stepMs = 20;           // the most time one update covers
const pointsPerKgMetre = 10 * oldClimbSpeed / climbSpeed;   // a second of pull scoring as it did at 3 m/s
const coinPoints = 100;      // about a metre of a middling wall
const lives = 2;             // one an arm
const walkSpeed = 2;         // m/s, walking back from a wall fallen from
const walkStride = 0.8;
const restartBack = 2 * runSpeed;    // before the wall fallen from, to run at it again
const forceStep = 0.1;       // seconds between the Progressor readings kept for the graph

// Level 2
const startLevelKey = "gapsStartLevel";
const levelUpWalls = 10;
const levelBands = { 1 : [5, 8], 2 : [10, 13] };   // kg, on a Progressor
const chooseWait = 3;        // seconds before either level can be picked, so nothing picks one by default
const chooseHold = 2;        // seconds a band's pull is held to pick its level
const shortestPull2 = 2;
const longestPull2 = 5;
const shortestFlat2 = 18 * runSpeed;
const longestFlat2 = 24 * runSpeed;
const worth2 = 2;            // times a level 1 wall's points
const gapClear = 6;          // metres clear of a wall's top before the first gap, and at the least between gaps
const gapBefore = 8;         // clear of the next wall's foot, past the walk back after a fall
const narrowestGap = 0.8;
const widestGap = 1.2;
const gapLip = 0.15;         // how far over its edge the feet go before falling in
const gapDepth = 3.5;        // how far down the runner catches its far side
const gapClimbSpeed = 3;     // m/s, climbing out
let startLevel = 1;

/* What's on screen, in metres: the course fills the space between the navs.
   18 across, or more on a wide screen so the runner never gets huge - but no
   more than 20 high, so on a tall phone it zooms in instead */
const leastView = 18;
const mostScale = 60;        // px a metre
const mostHigh = 20;
let viewWidth = leastView;
const runnerShare = 0.3;     // of the way across, the runner's hands
let runnerAt = runnerShare * viewWidth;
const feetLine = 0.72;       // the runner's feet, down the canvas
const runnerHeight = 1.6;
const handsAhead = 0.5;      // from the runner's middle, so on a wall it hangs off its hands
const wallHug = 0.32;        // from the runner's middle to the face climbing, so the feet touch it
const runStride = 1.2;       // metres a running cycle
const climbStride = 0.8;
const topOutRun = 0.3;       // stepping up onto the top, past its edge

/* The max hang routine, Eva López style: each hang a wall on one arm, then one
   on the other, then a rest. Its kg are shares of the max pull, taken as the
   most held for 10 s - a 70 kg climber who holds +30 kg pulls 100 kg in all, so
   -20 kg is half. A general warm-up is ticked off first. No coins, no wasps and
   no falls: a wall waits for its pull, and a dip just hangs. */
const maxHangKey = "gapsMaxHang";
const routine = [
    { "name" : "Warm-up 1", "share" : 0.5,   "seconds" : 10, "reps" : 2, "rest" : 60 },
    { "name" : "Warm-up 2", "share" : 0.7,   "seconds" : 10, "reps" : 1, "rest" : 120 },
    { "name" : "Warm-up 3", "share" : 0.8,   "seconds" : 7,  "reps" : 1, "rest" : 120 },
    { "name" : "Warm-up 4", "share" : 0.85,  "seconds" : 5,  "reps" : 1, "rest" : 180 },
    { "name" : "Max hang",  "share" : 0.875, "seconds" : 10, "reps" : 5, "rest" : 180 }
];
const hangGap = 2 * runSpeed;   // between the routine's walls: the runner rests at the foot of the next
let maxHang = false;
let warmedUp = false;

// A wall an arm a hang, the rest after the second arm's
function routineHangs(){
    return routine.flatMap(step => Array.from({ "length" : step.reps * 2 }, (_, n) => ({
        "name" : step.name, "rep" : Math.floor(n / 2) + 1, "reps" : step.reps, "arm" : n % 2, "seconds" : step.seconds,
        "kg" : Math.max(leastKg, Math.round(maxPull * step.share)), "rest" : n % 2 ? step.rest : 0
    })));
}

// Seconds before a hang's pull: the run to its wall, or the rest before it, which the run is part of
function leadIn(n){
    return n === 0 ? firstRunIn / runSpeed : Math.max(hangGap / runSpeed, game.hangs[n - 1].rest);
}

// Seconds of the routine still to go, were each wall pulled on the moment it is reached
function routineLeft(){
    if(game.state === "over"){ return 0; }
    let wall = game.walls[game.next];
    let now = game.state === "climbing" ? (wall.top - game.y) / climbSpeed
        : Math.max(game.restLeft, (wall.edge - game.x) / runSpeed) + wall.seconds;
    return game.hangs.slice(game.next + 1).reduce((left, hang, n) => left + leadIn(game.next + 1 + n) + hang.seconds, now);
}

let game = null;
let holding = false;         // the screen or the space bar
let fakeKg = 0;              // the pull holding stands in for, without a Progressor
let maxPull = defaultMaxPull;
let lastFrame = Date.now();

// Runs on a Progressor and runs on the screen, each logged and scored apart
let logKind = "tindeq";
const isKind = (entry, kind) => (entry.input === "tindeq") === (kind === "tindeq");

app.logView = {
    "key" : app.logKey,
    "describe" : entry => ({ "title" : entry.routine ? "Max hangs" : points(entryScore(entry)), "detail" : "" }),
    "filter" : entry => isKind(entry, logKind),
    "unrated" : true,
    // the rest of a run behind the note button
    "comment" : entry => joinDetail(entry.routine ? [plural(entry.walls, "hang"), "max pull set to " + entry.maxPull + " kg",
                                                     clock(entry.time) + " long", entry.input !== "tindeq" ? "held the screen" : "Progressor"]
                                   : [entry.level === 2 ? "level 2" : "", plural(entry.walls ?? entry.gaps, "wall"), entry.coins ? plural(entry.coins, "coin") : "",
                                     Math.round(Number(entry.seconds ?? entry.metres) || 0) + " s of pull",
                                     entry.time !== undefined ? clock(entry.time) + " played" : "",
                                     entry.input !== "tindeq" ? "held the screen" : entry.peakKg !== undefined ? "max pull " + entry.peakKg + " kg" : "Progressor"]),
    "stats" : log => sessionCount(log) + " · Highscore " + points(bestScore(logKind))
};

function setLogKind(input){
    logKind = input.value;
    drawSessionLog();
}

function showLogKind(kind){
    logKind = kind;
    document.getElementById("log-" + kind).checked = true;
    drawSessionLog(app.logView);
}

// The score as a number with commas: 12,345
function points(value){
    return Math.round(value).toLocaleString("en-GB");
}

const roundKg = kg => Math.round(kg * 10) / 10;

// Seconds as m:ss
function clock(seconds){
    let whole = Math.floor(seconds);
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

/* Runs from before the score was kept have their seconds of pull - or "metres"
   at 1 m/s, the same number - which climbed at oldClimbSpeed */
function entryScore(entry){
    return typeof entry.score === "number" ? entry.score : (Number(entry.seconds ?? entry.metres) || 0) * oldClimbSpeed;
}

// The walls climbed so far, metres times kg, and the coins
function currentScore(){
    return Math.round(game.points) + game.collected * coinPoints;
}

// The best of the runs on a Progressor, or of those on the screen - not the routine's
function bestScore(kind){
    return getLog(app.logKey).filter(entry => isKind(entry, kind) && !entry.routine).reduce((best, entry) => Math.max(best, entryScore(entry)), 0);
}

/* ================= The course ================= */

function newGame(){
    let input = progressor.connected ? "tindeq" : "tap";
    game = {
        "state" : "ready",   // ready, running, climbing, falling, recovering (walking back), waiting or over
        "x" : 0,             // how far the runner's hands have come
        "y" : 0,             // how high its feet are
        "walls" : [],
        "next" : 0,          // the wall ahead, or the one being climbed
        "cleared" : 0,
        "seconds" : 0,       // of pull, up the walls topped
        "climbed" : 0,       // seconds on a wall, topped or not
        "fallen" : 0,        // seconds into a fall
        "speed" : 0,         // of the fall
        "landed" : null,     // seconds into the fall it hit the ground
        "cause" : "",        // of the fall: "off" let go of a wall, "sting" lost a heart to wasps
        "onWall" : false,    // climbing with hands on it, not still leaping
        "high" : 0,          // the highest the feet have climbed
        "points" : 0,        // for the climbing, so far
        "coins" : [],        // along the ground, to jump for
        "collected" : 0,
        "shown" : 0,         // the score on screen
        "wasJumping" : false,
        "air" : 0,           // how high a jump has the feet off the ground
        "airSpeed" : 0,
        "low" : 0,           // seconds the pull has been out of the wall's band
        "grip" : "",         // on a wall, as grip() says
        "time" : 0,          // seconds since the start, less any paused
        "lives" : lives,     // hearts, a half lost to a sting
        "arm" : 0,           // which arm, for the force graph
        "stungAt" : null,    // game.time of the last sting
        "paused" : false,
        "backTo" : 0,        // where the hands walk back to, after a fall
        "forces" : [[], []], // [seconds, kg] on the Progressor, an arm each
        "armStarted" : null, // Date.now() at the arm's first reading
        "best" : maxHang ? 0 : bestScore(input),
        "maxPull" : maxPull,   // kept for the run: a wall leans by its kg against it
        "hangs" : maxHang ? routineHangs() : null,
        "restLeft" : 0,      // seconds, after the second arm of a hang in the routine
        "stopped" : false,   // at the foot of a routine's wall, waiting for its pull
        "beaten" : false,
        "peakKg" : 0,        // the most the Progressor read in the run
        "input" : input,     // a Progressor dropped mid run makes it a run on the screen
        "level" : maxHang ? 1 : startLevel,
        "gaps" : [],         // { from, to, ground } in the flats of level 2
        "gap" : null,        // the one fallen in
        "armed" : false,     // picking a level: the pull has dropped below both bands since
        "choiceBand" : 0,    // the level whose band the pull is in
        "choiceHeld" : 0,    // seconds it has been
        "choosingFor" : 0    // seconds since the level choice came up
    };
    extendCourse();
    if(game.hangs){ game.routineTotal = routineLeft(); }
}

function restBefore(wallNumber){
    return Math.max(shortestRest, longestRest - wallNumber * restStep);
}

/* Walls out to two screens ahead, each standing on the top of the one before.
   edge is where a wall's face meets the ground and topEdge where it meets its
   top: past edge on a slab, short of it overhanging. */
function extendCourse(){
    while(game.walls.length === 0 || game.walls[game.walls.length - 1].edge < game.x + viewWidth * 2){
        let count = game.walls.length;
        let hang = game.hangs ? game.hangs[count] : null;
        if(game.hangs && !hang){ return; }
        let last = game.walls[count - 1];
        let level2 = !hang && game.level === 2;
        let seconds = hang ? hang.seconds : level2 ? shortestPull2 + Math.floor(Math.random() * (longestPull2 - shortestPull2 + 1))
            : shortestPull + Math.floor(Math.random() * (longestPull - shortestPull + 1));
        let flatFrom = last ? last.topEdge : 0;
        let rest = level2 ? shortestFlat2 + Math.random() * (longestFlat2 - shortestFlat2) : count === 0 ? firstRunIn : hang ? hangGap : restBefore(count);
        let edge = flatFrom + rest;
        let base = last ? last.top : 0;
        let height = seconds * climbSpeed;
        let kg = hang ? hang.kg : wallKg(count);
        let worth = level2 ? worth2 : 1;
        let pointsAtTop = (last ? last.pointsAtTop : 0) + height * kg * pointsPerKgMetre * worth;
        let wall = { "edge" : edge, "base" : base, "top" : base + height, "seconds" : seconds, "kg" : kg, "pointsAtTop" : pointsAtTop,
                     "hang" : hang, "wasps" : [], "rest" : rest, "worth" : worth };
        shapeWall(wall);
        if(!hang && !level2 && count >= warmUpWalls){ placeWasps(wall); }
        game.walls.push(wall);
        if(level2){ placeGaps(flatFrom + gapClear, edge - gapBefore, base); }
        if(!hang){ placeCoins(flatFrom + 6, edge - 8, base); }
    }
}

/* A spot for a wasp on a wall, or two on a long one, each in its own half so
   there is room to hang between them. Now and then a spot has a pair, flying
   together, so it is no harder to time past than one. */
function placeWasps(wall){
    let low = waspClear + waspBob;   // the lowest a spot can be, bobbing down to waspClear
    let height = wall.top - wall.base - low;
    if(height <= 0){ return; }
    let spots = height >= twoSpotRoom ? 2 : 1;
    for(let n = 0; n < spots; n++){
        if(Math.random() >= waspChance){ continue; }
        let up = low + height * (n + 0.35 + 0.3 * Math.random()) / spots;
        let phase = Math.random();
        wall.wasps.push({ "up" : up, "phase" : phase });
        // 1 - random, so a test's Math.random() of 0 keeps to one
        if(1 - Math.random() < pairChance){ wall.wasps.push({ "up" : up + pairGap, "phase" : phase + pairLag }); }
    }
}

// Round a spot on its wall, wide along and a little up and down: by game.time, so it stops for a pause
function waspAt(wall, spot){
    let turn = (game.time / waspPeriod + spot.phase) * 2 * Math.PI;
    let up = wall.base + spot.up + waspBob * Math.sin(turn);
    return { "x" : faceAt(wall, up) - waspOut + waspReach * Math.cos(turn), "y" : up, "right" : Math.sin(turn) < 0 };
}

// Half a heart, and a heart emptied by it is a fall
function checkSting(wall){
    if(game.stungAt !== null && game.time - game.stungAt < stingSafe){ return; }
    let middle = faceAt(wall, game.y) - wallHug;
    let touching = wasp => Math.abs(wasp.x - middle) <= waspSize / 2 + 0.2 && wasp.y >= game.y - 0.2 && wasp.y <= game.y + runnerHeight + 0.2;
    if(!wall.wasps.some(spot => touching(waspAt(wall, spot)))){ return; }
    game.stungAt = game.time;
    game.lives -= 0.5;
    showLives();
    beep();
    if(Number.isInteger(game.lives)){ fall("sting"); }
}

// Its lean, from its kg, and so where its top is
function shapeWall(wall){
    wall.slant = wallSlant(wall.kg);
    wall.slope = Math.tan(wall.slant * Math.PI / 180);
    wall.topEdge = wall.edge + (wall.top - wall.base) * wall.slope;
}

/* The wall fallen from and the next ones eased to a warm up. A lighter wall
   leans back more, so the walls after it, and the coins before them, move along. */
function easeWalls(from){
    let most = warmUpKg();
    let wasEdges = game.walls.map(wall => wall.edge);
    for(let n = from; n < game.walls.length; n++){
        let wall = game.walls[n];
        let last = game.walls[n - 1];
        if(n < from + warmUpWalls){ wall.kg = Math.min(wall.kg, most); }
        if(n > from){ wall.edge = last.topEdge + wall.rest; }
        wall.pointsAtTop = (last ? last.pointsAtTop : 0) + (wall.top - wall.base) * wall.kg * pointsPerKgMetre * wall.worth;
        shapeWall(wall);
    }
    let moved = at => {
        let ahead = wasEdges.findIndex(edge => edge > at);
        return ahead >= 0 ? game.walls[ahead].edge - wasEdges[ahead] : 0;
    };
    game.coins.forEach(coin => { coin.x += moved(coin.x); });
    game.gaps.forEach(gap => {
        let by = moved(gap.from);
        gap.from += by;
        gap.to += by;
    });
}

// Gaps along a flat of level 2, each at least gapClear past the one before
function placeGaps(from, to, ground){
    let at = from + Math.random() * gapClear;
    for(;;){
        let width = narrowestGap + Math.random() * (widestGap - narrowestGap);
        if(at + width > to){ return; }
        game.gaps.push({ "from" : at, "to" : at + width, "ground" : ground });
        at += width + gapClear + Math.random() * gapClear;
    }
}

// The gap the feet are over, past its lip
function gapUnder(){
    let middle = game.x - handsAhead;
    return game.gaps.find(gap => middle > gap.from + gapLip && middle < gap.to - gapLip);
}

// On the way to a wall, clear of both ends: half the time a coin, a tenth two
// in a row and a tenth three, and the rest none
function placeCoins(from, to, ground){
    let chance = Math.random();
    let count = chance < 0.5 ? 1 : chance < 0.6 ? 2 : chance < 0.7 ? 3 : 0;
    if(to <= from || count === 0){ return; }
    let start = from + Math.random() * Math.max(0, to - from - (count - 1));
    for(let n = 0; n < count; n++){
        game.coins.push({ "x" : start + n, "y" : ground + coinHeight, "taken" : false });
    }
}

// Where a wall's face is at a height, kept to the wall
function faceAt(wall, up){
    let rise = Math.min(wall.top, Math.max(wall.base, up)) - wall.base;
    return wall.edge + rise * wall.slope + undulation(wall, rise);
}

// A face that comes and goes a little, flat into the ground and the top
function undulation(wall, rise){
    let fade = Math.sin(Math.PI * rise / (wall.top - wall.base)) ** 2;
    return fade * (0.09 * Math.sin(rise * 0.9 + wall.edge) + 0.04 * Math.sin(rise * 2.3 + wall.edge * 1.7));
}

const spanEnd = wall => Math.max(wall.edge, wall.topEdge);

// The ground's height at a distance along, clear of any wall's face
function groundAt(at){
    let level = 0;
    game.walls.forEach(wall => { if(spanEnd(wall) <= at){ level = wall.top; } });
    return level;
}

// The lightest pull leans back, the max pull leans out, in between in step
function wallSlant(kg){
    let share = game.maxPull > leastKg ? (kg - leastKg) / (game.maxPull - leastKg) : 0.5;
    return mostSlant * (1 - 2 * share);
}

/* Between leastKg and the max pull, mostly near half of it: three randoms
   averaged make a bell around the middle. The first few are a warm up. */
const warmUpKg = () => Math.max(leastKg, Math.floor(game.maxPull * warmUpShare));

function wallKg(wallNumber){
    let most = wallNumber < warmUpWalls ? warmUpKg() : game.maxPull;
    let bell = (Math.random() + Math.random() + Math.random()) / 3;
    return Math.round(Math.min(most, Math.max(leastKg, game.maxPull * bell)));
}

// The kg that counts as pulling: the wall ahead's, or the one being climbed
function needKg(){
    return game.walls[game.next].kg;
}

// With a Progressor connected, holding the screen does nothing
const pullKg = () => progressor.connected ? progressor.kg : fakeKg;

function pulling(){
    return pullKg() >= needKg();
}

/* On a wall: "climb", "hang", or "off" - too little, which falls in time. Too much
   hangs, but in the routine is "over": it still climbs, told to ease off. */
function grip(){
    let kg = pullKg();
    let need = needKg();
    if(kg >= need + tooMuch){ return game.walls[game.next].hang ? "over" : "hang"; }
    if(kg >= need){ return "climb"; }
    return kg >= Math.max(need - hangBelow, need / 2) ? "hang" : "off";
}

function stepFakeKg(seconds){
    if(progressor.connected){ return; }
    fakeKg = Math.min(gaugeKg(), Math.max(0, fakeKg + (holding ? fakeRate : -fakeRate) * seconds));
}

// On the ground, away from a wall, the pull that jumps
function jumping(){
    return progressor.connected ? progressor.kg >= coinKg : holding;
}

/* ================= Each step ================= */

function update(seconds){
    if(game.paused || game.state === "over"){ return; }
    stepFakeKg(seconds);
    if(game.state === "ready"){
        readyStep();
        return;
    }
    game.time += seconds;
    if(game.state === "falling"){
        fallStep(seconds);
        return;
    }
    if(game.state === "recovering"){
        recoverStep(seconds);
        return;
    }
    if(game.state === "waiting"){
        waitStep();
        return;
    }
    if(game.state === "choosing"){
        chooseStep(seconds);
        return;
    }
    if(game.state === "inGap"){
        gapStep(seconds);
        return;
    }
    if(!["running", "climbing"].includes(game.state)){ return; }
    if(game.restLeft > 0){ countRest(seconds); }

    let wall = game.walls[game.next];
    let jump = jumping();
    let started = jump && !game.wasJumping;
    game.wasJumping = jump;
    game.grip = game.state === "climbing" ? grip() : "";
    // just onto a wall, it climbs whatever the pull, so every wall gets a start
    let graced = game.state === "climbing" && !wall.hang && game.y - wall.base < climbSpeed * wallGrace;
    if(graced){ game.grip = "climb"; }
    game.low = game.grip === "off" ? game.low + seconds : 0;
    if(game.grip === "climb" || game.grip === "over"){
        game.y += climbSpeed * seconds;
        // the grace's free climb isn't a pull, so neither counts nor scores
        let pulled = !graced || pullKg() >= needKg();
        if(pulled){ game.climbed += seconds; }
        // only height not climbed before scores, so a wall climbed again after a fall doesn't
        let up = Math.min(game.y, wall.top);
        if(pulled && up > game.high){
            game.points += (up - game.high) * wall.kg * pointsPerKgMetre * wall.worth;
            game.high = up;
        }
    }
    if(game.airSpeed !== 0){
        game.air += game.airSpeed * seconds;
        game.airSpeed -= jumpFall * seconds;
        if(game.air <= 0){ land(); }
    }
    // a leap carries the hands on to the wall; on it, they follow its face
    let hold = faceAt(wall, game.y + game.air + handRise);
    game.x = game.onWall ? hold : Math.min(hold, game.x + runSpeed * seconds);
    if(game.state === "running"){
        game.stopped = false;
        // a pull near a wall leaps onto it; reaching one without, the runner gets on anyway, for wallGrace
        if((pulling() && hold - game.x <= leapReach && game.restLeft === 0) || (game.x >= hold && !wall.hang)){
            game.state = "climbing";
            game.y += game.air;
            land();
            game.low = 0;
        } else if(game.x >= hold){
            game.stopped = true;
        } else if(started && game.air === 0 && !wall.hang){
            game.airSpeed = jumpSpeed;
        }
        takeCoins();
        let gap = game.air === 0 ? gapUnder() : null;
        if(gap){
            fallInGap(gap);
            return;
        }
    }
    if(game.state === "climbing"){
        game.onWall = game.onWall || game.x >= hold;
        checkSting(wall);
        if(game.state !== "climbing"){ return; }
        if(game.y >= wall.top){
            game.y = wall.top;
            game.x = wall.topEdge;
            game.state = "running";
            game.onWall = false;
            clear(wall);
            return;
        }
        // a moment out of the band hangs there; any longer and it's letting go
        if(game.low >= dipGrace && !wall.hang){
            fall("off");
        }
    }
}

function clear(wall){
    game.cleared++;
    game.seconds += wall.seconds;
    ping();
    if(wall.hang && game.next === game.hangs.length - 1){
        endGame();
        return;
    }
    game.restLeft = wall.hang ? wall.hang.rest : 0;
    game.next++;
    extendCourse();
    if(wall.hang){ showScore(); }
    if(!wall.hang && game.level === 1 && game.cleared === levelUpWalls){
        game.state = "choosing";
        game.choosingFor = 0;
        game.armed = false;
        game.choiceBand = 0;
        game.choiceHeld = 0;
        game.wasJumping = jumping();   // a pull held from the wall doesn't pick
        showChoice();
        showState("choosing");
    }
}

/* Picking the level, stood on the tenth wall, from chooseWait in: on a Progressor, a
   band's pull held for chooseHold once the pull has dropped below them both; on the
   screen, a press for level 1 */
function chooseStep(seconds){
    game.choosingFor += seconds;
    showChoice();
    if(!canChoose()){
        game.wasJumping = jumping();
        return;
    }
    if(!progressor.connected){
        let jump = jumping();
        if(jump && !game.wasJumping){ chooseLevel(1); }
        game.wasJumping = jump;
        return;
    }
    let kg = progressor.kg;
    game.armed = game.armed || kg < levelBands[1][0];
    let band = game.armed ? [1, 2].find(level => kg >= levelBands[level][0] && kg <= levelBands[level][1]) ?? 0 : 0;
    game.choiceHeld = band && band === game.choiceBand ? game.choiceHeld + seconds : 0;
    game.choiceBand = band;
    if(band && game.choiceHeld >= chooseHold){ chooseLevel(band); }
}

const canChoose = () => game.choosingFor >= chooseWait;

// A level's button, or its number
function chooseLevel(choice){
    if(!game || game.state !== "choosing" || game.paused || !canChoose()){ return; }
    if(Number(choice.dataset ? choice.dataset.level : choice) === 2){ startLevel2(); }
    game.state = "running";
    game.wasJumping = jumping();
    ping();
    showState("running");
}

// The walls not yet reached, and what is on the flat before them, made again for level 2
function startLevel2(){
    game.level = 2;
    let from = game.walls[game.next - 1].topEdge;
    game.walls.length = game.next;
    game.coins = game.coins.filter(coin => coin.x < from);
    game.gaps = [];
    extendCourse();
}

// The level's buttons, each with the pull that picks it filling as it is held
function showChoice(){
    let tindeq = progressor.connected;
    document.querySelectorAll("#levelChoice button").forEach(button => {
        let level = Number(button.dataset.level);
        let [low, high] = levelBands[level];
        let hint = tindeq ? "Hold " + low + "-" + high + " kg" : level === 1 ? "or tap the screen" : "";
        let hintText = button.querySelector("small");
        if(hintText.textContent !== hint){ hintText.textContent = hint; }
        let held = game.choiceBand === level ? Math.min(100, game.choiceHeld / chooseHold * 100) : 0;
        button.style.setProperty("--held", held + "%");
        button.disabled = !canChoose();
    });
}

function fallInGap(gap){
    game.state = "inGap";
    game.gap = gap;
    game.cause = "gap";
    game.fallen = 0;
    game.speed = 0;
    game.landed = null;
}

/* Down, carried on to the far side, which it catches with half a heart gone; a
   moment hanging there, then up it, to wait on the top for a pull */
function gapStep(seconds){
    let gap = game.gap;
    game.fallen += seconds;
    if(game.landed === null){
        game.speed += fallAccel * seconds;
        game.y = Math.max(gap.ground - gapDepth, game.y - game.speed * seconds);
        game.x = Math.min(gap.to - wallHug + handsAhead, game.x + runSpeed * seconds);
        if(game.y > gap.ground - gapDepth){ return; }
        game.landed = game.fallen;
        game.x = gap.to - wallHug + handsAhead;
        game.stungAt = game.time;   // flickering, as a sting does
        game.lives -= 0.5;
        showLives();
        beep();
        if(game.lives <= 0){ endGame(); }
        return;
    }
    if(game.fallen < game.landed + lieSeconds){ return; }
    game.y = Math.min(gap.ground, game.y + gapClimbSpeed * seconds);
    if(game.y < gap.ground){ return; }
    game.x = gap.to + handsAhead;
    game.state = "waiting";
    game.wasJumping = jumping();   // a pull held from before doesn't start it
    beep();
}

// The routine's rest, its last three seconds beeped
function countRest(seconds){
    let was = Math.ceil(game.restLeft);
    game.restLeft = Math.max(0, game.restLeft - seconds);
    let now = Math.ceil(game.restLeft);
    if(now !== was && now > 0 && now <= 3){ beep(); }
}

// Any coin the runner's body is up against
function takeCoins(){
    let middle = game.x - handsAhead;
    let feet = game.y + game.air;
    game.coins.forEach(coin => {
        if(coin.taken || Math.abs(coin.x - middle) > coinReach){ return; }
        if(feet + runnerHeight >= coin.y - coinSize / 2 && feet <= coin.y){
            coin.taken = true;
            game.collected++;
            ping();
        }
    });
}

// The score on screen as it changes, and a word the moment it beats the best
function checkScore(){
    let score = currentScore();
    if(score !== game.shown){
        game.shown = score;
        showScore();
    }
    if(!game.beaten && game.best > 0 && score > game.best){
        game.beaten = true;
        toast("New high score");
    }
}

function land(){
    game.air = 0;
    game.airSpeed = 0;
}

function fall(cause){
    game.y += game.air;
    land();
    game.state = "falling";
    game.cause = cause;
    game.onWall = false;
    game.fallen = 0;
    game.speed = 0;
    game.landed = null;
}

// Down to the foot of the wall - sliding down a slab - then a moment lying there
function fallStep(seconds){
    let wall = game.walls[game.next];
    let floor = wall.base;
    game.fallen += seconds;
    game.speed += fallAccel * seconds;
    game.y = Math.max(floor, game.y - game.speed * seconds);
    game.x = Math.min(game.x, faceAt(wall, game.y + handRise));
    if(game.y === floor && game.landed === null){ game.landed = game.fallen; }
    if(game.landed !== null && game.fallen >= Math.max(fallSeconds, game.landed + lieSeconds)){
        // a sting's fall has already emptied its heart
        if(game.cause !== "sting"){ game.lives = Math.ceil(game.lives) - 1; }
        game.lives > 0 ? getUp() : endGame();
    }
}

// Onto the other arm, and back far enough to run at the wall again
function getUp(){
    let wall = game.walls[game.next];
    let last = game.walls[game.next - 1];
    game.arm++;
    game.armStarted = null;
    game.state = "recovering";
    game.backTo = Math.max(last ? last.topEdge + topOutRun : 0, wall.edge - restartBack);
    easeWalls(game.next);
    showLives();
    beep();
}

function recoverStep(seconds){
    game.x = Math.max(game.backTo, game.x - walkSpeed * seconds);
    if(game.x > game.backTo){ return; }
    game.state = "waiting";
    game.wasJumping = jumping();   // a pull held from before doesn't start it
    beep();
}

// Off again on a pull started while waiting
function waitStep(){
    let jump = jumping();
    if(jump && !game.wasJumping){
        game.state = "running";
        game.cause = "";
        game.low = 0;
    }
    game.wasJumping = jump;
}

// The routine waits for its warm-up to be ticked off
const canStart = () => !game.hangs || warmedUp;

const startWords = () => progressor.connected ? "Pull " + coinKg + " kg to start" : "Hold to start";

// On a Progressor, a pull started at the start screen starts the run - not with a panel open over it
function readyStep(){
    let jump = pullKg() >= coinKg;
    if(jump && !game.wasJumping && canStart() && !isOpen("about") && !isOpen("settings") && !isOpen("forces")){ startGame(); }
    else { game.wasJumping = jump; }
}

/* ================= Start and finish ================= */

function startGame(){
    if(!canStart()){ return; }
    hideKeepNote();
    unlockAudio();
    requestWakeLock();
    newGame();
    game.state = "running";
    game.wasJumping = jumping();   // the pull that started it isn't a jump
    lastFrame = Date.now();
    showScore();
    showLives();
    showState("running");
}

// Back to the start screen, for a new run
function restartGame(){
    hideKeepNote();
    newGame();
    game.wasJumping = jumping();
    showScore();
    showLives();
    showState("idle");
    draw();
}

function togglePause(){
    if(!game || ["ready", "over"].includes(game.state)){ return; }
    game.paused = !game.paused;
    lastFrame = Date.now();   // no catching up on the time paused
    game.paused ? releaseWakeLock() : requestWakeLock();
    showState(game.paused ? "paused" : game.state === "choosing" ? "choosing" : "running");
}

let lastRun = null;   // the entry the last run saved, if it did

// an injury scored on the last screen - from storeChange()
function storeFinished(){
    if(lastRun !== null){ saveToLog(app.logKey, lastRun); }
}

function endGame(){
    game.state = "over";
    releaseWakeLock();
    let tindeq = game.input === "tindeq";
    lastRun = null;
    clearInjuryScores();
    let stats = game.hangs ? finishRoutine(tindeq) : finishGame(tindeq);
    document.getElementById("injuryScores").hidden = lastRun === null;
    if(tindeq){ stats.push(["Max pull", roundKg(game.peakKg) + " kg"]); }
    document.getElementById("overTitle").innerText = game.hangs ? "Routine done" : "Game over";
    document.getElementById("overStats").innerHTML = stats.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join("");
    document.getElementById("forceButton").hidden = !tindeq || game.forces.every(arm => arm.length === 0);
    showScore();
    showLives();
    showState("over");
}

// a run saves itself every few minutes, so once a visit, and out of the way of the next
let runNoted = false;
function noteRunSaved(){
    if(!runNoted){ keepNoteToast(); }
    runNoted = true;
}

// Every hang done, logged with the game's runs but never scored against them
function finishRoutine(tindeq){
    if(tindeq){ track("tindeq_arcade_max_hangs", { "max_pull" : game.maxPull }); }
    saveToLog(app.logKey, lastRun = { "id" : Date.now(), "date" : today(), "routine" : "maxHang", "seconds" : game.seconds,
                            "time" : Math.round(game.time), "walls" : game.cleared, "input" : game.input, "maxPull" : game.maxPull,
                            ...(tindeq ? { "peakKg" : roundKg(game.peakKg) } : {}) });
    showLogKind(game.input);
    noteRunSaved();
    document.getElementById("overBest").hidden = true;
    return [["Time", clock(game.time)], ["Hangs", game.cleared], ["Pulled", Math.round(game.climbed) + " s"]];
}

function finishGame(tindeq){
    game.lives = 0;
    let best = bestScore(game.input);
    let score = currentScore();
    if(tindeq){
        track("tindeq_arcade_game_over", { "score" : score, "high_score" : Math.max(best, score), "new_high_score" : score > best,
                                           "walls" : game.cleared, "max_pull" : game.maxPull });
    }
    // a run that climbed nothing isn't worth a line in the log
    if(score > 0){
        saveToLog(app.logKey, lastRun = { "id" : Date.now(), "date" : today(), "score" : score, "seconds" : game.seconds,
                                "time" : Math.round(game.time), "walls" : game.cleared, "coins" : game.collected, "input" : game.input, "maxPull" : game.maxPull,
                                ...(tindeq ? { "peakKg" : roundKg(game.peakKg) } : {}), ...(game.level === 2 ? { "level" : 2 } : {}) });
        showLogKind(game.input);
        noteRunSaved();
    }
    document.getElementById("overBest").hidden = !(score > best);
    return [["Score", points(score)], ["Time", clock(game.time)], ["Walls", game.cleared], ["Coins", game.collected],
            ["Climbed", Math.round(game.high) + " m"], ["Pulled", Math.round(game.climbed) + " s"], ...(game.level === 2 ? [["Level", 2]] : [])];
}

function showScore(){
    showTime();
    // the routine shows the hang it is on instead
    if(game.hangs){
        let hang = game.hangs[game.next];
        document.getElementById("score").innerText = hang.name;
        document.getElementById("best").innerText = (hang.reps > 1 ? hang.rep + " of " + hang.reps + " · " : "") + "Arm " + (hang.arm + 1);
        return;
    }
    let score = currentScore();
    document.getElementById("score").innerText = points(score);
    let best = Math.max(game.best, score);
    document.getElementById("best").innerText = best > 0 ? "High score " + points(best) : "";
}

function showTime(){
    let timer = document.getElementById("timer");
    let text = clock(game.time);
    // the routine's progress instead, by the time it should take
    if(game.hangs){
        let left = routineLeft();
        text = Math.max(0, Math.floor(100 * (1 - left / game.routineTotal))) + "% · " + clock(Math.ceil(left)) + " left";
    }
    if(timer.textContent !== text){ timer.textContent = text; }
}

// A full heart a life left, and a half one stung
function showLives(){
    document.getElementById("lives").hidden = game.hangs !== null;
    document.querySelectorAll("#lives img").forEach((heart, n) => {
        heart.src = "/training/gaps/img/heart-" + (game.lives >= n + 1 ? "full" : game.lives >= n + 0.5 ? "half" : "empty") + ".png";
    });
}

/* ================= The force graph =================
   The Progressor's pull through the run, an arm a line, each from its first reading */

function keepForce(kg){
    if(["ready", "over"].includes(game.state) || game.paused){ return; }
    let now = Date.now();
    if(game.armStarted === null){ game.armStarted = now; }
    let at = (now - game.armStarted) / 1000;
    let hang = game.walls[game.next].hang;
    let arm = hang ? hang.arm : game.arm;
    // the routine's arms take turns on one clock, so the one let go drops to nothing until its next hang
    let other = game.forces[1 - arm];
    if(hang && other.length > 0 && other[other.length - 1][1] !== 0){ other.push([at, 0]); }
    let readings = game.forces[arm];
    if(readings.length > 0 && at - readings[readings.length - 1][0] < forceStep){ return; }
    readings.push([at, roundKg(kg)]);
}

function showForces(){
    openOverlay("forces");
    let holder = document.getElementById("forceGraph");
    let width = Math.max(260, Math.round(holder.clientWidth) || 320), height = 220;
    let left = 34, right = 10, top = 10, bottom = 28;
    let seconds = Math.max(1, ...game.forces.flat().map(([at]) => at));
    let most = Math.max(game.maxPull, ...game.forces.flat().map(([, kg]) => kg));
    let x = at => left + at / seconds * (width - left - right);
    let y = kg => top + (1 - kg / most) * (height - top - bottom);
    let ticks = (top, step) => Array.from({ "length" : Math.floor(top / step) + 1 }, (_, n) => n * step);
    let kgStep = most > 40 ? 20 : most > 20 ? 10 : 5;
    let secondStep = seconds > 120 ? 30 : seconds > 40 ? 10 : 5;
    let grid = ticks(most, kgStep).map(kg => `<line class="grid" x1="${left}" x2="${width - right}" y1="${y(kg)}" y2="${y(kg)}"/>`
        + `<text x="${left - 6}" y="${y(kg) + 4}" text-anchor="end">${kg}</text>`).join("")
        + ticks(seconds, secondStep).map(at => `<text x="${x(at)}" y="${height - 8}" text-anchor="middle">${at}</text>`).join("");
    let lines = game.forces.map((readings, arm) => readings.length === 0 ? ""
        : `<polyline class="arm-${arm + 1}" points="${readings.map(([at, kg]) => x(at).toFixed(1) + "," + y(Math.max(0, kg)).toFixed(1)).join(" ")}"/>`).join("");
    holder.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Kg pulled through the run, an arm a line">${grid}${lines}</svg>`
        + `<p class="force-key"><span class="arm-1">First arm</span><span class="arm-2">Second arm</span> &middot; kg over seconds</p>`;
}

function hideForces(){
    closeOverlay("forces");
}

/* ================= Drawing ================= */

const canvas = () => document.getElementById("course");

// Resizing wipes a canvas, so it's drawn again straight away. CSS sizes it.
function sizeCanvas(){
    let board = canvas();
    let ratio = window.devicePixelRatio || 1;
    let scale = Math.max(Math.min(board.clientWidth / leastView, mostScale), board.clientHeight / mostHigh);
    viewWidth = board.clientWidth / scale;
    runnerAt = runnerShare * viewWidth;
    extendCourse();
    board.width = Math.round(board.clientWidth * ratio);
    board.height = Math.round(board.clientHeight * ratio);
    draw();
}

/* The scenery, from Kenney's Platformer Pack Remastered (CC0, kenney.nl): the
   earth and grass the ground is made of, rocks, tufts and mushrooms along it, the coins and the flag */
const art = {};
["earth", "rock", "grass", "mushroom-brown", "mushroom-red", "flag-down", "flag-1", "flag-2", "coin", "wasp-1", "wasp-2"].forEach(name => {
    art[name] = new Image();
    art[name].src = "/training/gaps/img/" + name + ".png";
});
const drawn = image => image.complete && image.naturalWidth > 0;

// Level 2's rock: the earth with its colour taken out, made the first time it's wanted
let greyed = null;
function greyEarth(){
    if(greyed){ return greyed; }
    greyed = document.createElement("canvas");
    greyed.width = art.earth.naturalWidth;
    greyed.height = art.earth.naturalHeight;
    let pen = greyed.getContext("2d");
    pen.drawImage(art.earth, 0, 0);
    let pixels = pen.getImageData(0, 0, greyed.width, greyed.height);
    let colours = pixels.data;
    for(let n = 0; n < colours.length; n += 4){
        colours[n] = colours[n + 1] = colours[n + 2] = 0.3 * colours[n] + 0.59 * colours[n + 1] + 0.11 * colours[n + 2];
    }
    pen.putImageData(pixels, 0, 0);
    return greyed;
}
const earthTile = 1.5;       // metres across the earth's pattern
const grassDepth = 0.22;     // metres of grass on the ground
const sceneryStep = 3;       // metres between places a rock or a tuft might be
const skyDrift = 0.2;        // how fast the sky moves past, to the ground

// The same for a place every time it comes into view
const scatter = n => {
    let wobble = Math.sin(n * 127.1) * 43758.5453;
    return wobble - Math.floor(wobble);
};

function draw(){
    let board = canvas();
    let danger = "#e34948";   // --band-hard's light red
    let ratio = window.devicePixelRatio || 1;
    let width = board.width / ratio;
    let height = board.height / ratio;
    let scale = width / viewWidth;   // px a metre
    let left = game.x - runnerAt;
    let right = left + viewWidth;
    let level2 = game.level === 2;
    // the view follows the runner up and down - down a gap, to a metre short of its bottom
    let eye = game.cause === "gap" ? Math.max(game.y, game.gap.ground - gapDepth + 1) : game.y;
    let screenX = at => (at - left) * scale;
    let screenY = up => height * feetLine - (up - eye) * scale;

    // the sky behind, the hills in it sinking a little as the runner climbs
    board.parentElement.style.backgroundPosition = Math.round(-left * scale * skyDrift) + "px calc(100% + "
        + Math.round(Math.min(height * 0.4, eye * scale * 0.05)) + "px)";

    let pen = board.getContext("2d");
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, width, height);

    // the ground, stepping up a wall at a time
    let inView = game.walls.filter(wall => spanEnd(wall) > left - 1 && Math.min(wall.edge, wall.topEdge) < right + 1);
    let from = Math.min(left - 1, ...inView.map(wall => Math.min(wall.edge, wall.topEdge) - 1));
    let to = Math.max(right + 1, ...inView.map(wall => spanEnd(wall) + 1));
    let faces = inView.map(wall => {
        let points = [];
        for(let rise = 0; rise < wall.top - wall.base; rise += 0.25){ points.push([faceAt(wall, wall.base + rise), wall.base + rise]); }
        points.push([wall.topEdge, wall.top]);
        return points;
    });
    /* the ground either side is the foot of the first wall in view and the top of the last:
       groundAt() goes wrong past an overhang, whose foot can be further on than the next one's top */
    let before = inView.length ? inView[0].base : groundAt(from);
    let after = inView.length ? inView[inView.length - 1].top : groundAt(to);
    let outline = [[from, before], ...faces.flat(), [to, after]];
    let flats = [];
    let flatFrom = from;
    inView.forEach(wall => {
        flats.push([flatFrom, wall.edge, wall.base]);
        flatFrom = wall.topEdge;
    });
    flats.push([flatFrom, to, after]);

    pen.beginPath();
    outline.forEach(([at, up]) => pen.lineTo(screenX(at), screenY(up)));
    pen.lineTo(screenX(to), Math.max(height, screenY(0)) + 1);
    pen.lineTo(screenX(from), Math.max(height, screenY(0)) + 1);
    pen.fillStyle = level2 ? "#9a9a9a" : "#c49262";
    if(drawn(art.earth)){
        let earth = pen.createPattern(level2 ? greyEarth() : art.earth, "repeat");
        let size = earthTile * scale / art.earth.naturalWidth;
        earth.setTransform(new DOMMatrix([size, 0, 0, size, screenX(0), screenY(0)]));
        pen.fillStyle = earth;
    }
    pen.fill();
    pen.strokeStyle = level2 ? "#6e6e6e" : "#a0703f";
    pen.lineWidth = 2;
    faces.forEach(points => {
        pen.beginPath();
        points.forEach(([at, up]) => pen.lineTo(screenX(at), screenY(up)));
        pen.stroke();
    });
    flats.forEach(([fromAt, toAt, up]) => {
        pen.fillStyle = "#80be1f";
        pen.fillRect(screenX(fromAt), screenY(up), (toAt - fromAt) * scale, grassDepth * scale);
        pen.fillStyle = "#93db24";
        pen.fillRect(screenX(fromAt), screenY(up), (toAt - fromAt) * scale, Math.max(2, 0.04 * scale));
    });

    // level 2's gaps, the sky through them, with their sides showing
    let inViewGaps = game.gaps.filter(gap => gap.to > left - 1 && gap.from < right + 1);
    inViewGaps.forEach(gap => {
        let x = screenX(gap.from);
        let width = (gap.to - gap.from) * scale;
        let top = screenY(gap.ground);
        pen.clearRect(x, top, width, height - top);
        pen.strokeStyle = "#6e6e6e";
        pen.beginPath();
        pen.moveTo(x, top);
        pen.lineTo(x, height);
        pen.moveTo(x + width, top);
        pen.lineTo(x + width, height);
        pen.stroke();
    });

    // now and then on the flat, a tuft of grass, a rock or a mushroom, red or brown - none on level 2
    for(let n = Math.floor((left - 1) / sceneryStep); n * sceneryStep < right + 1; n++){
        let chance = scatter(n);
        if(chance > 0.35){ continue; }
        let at = (n + chance) * sceneryStep;
        // clear of the walls; the first and last flats run on past the screen's edges, so scroll off them
        let flat = flats.find(([fromAt, toAt], i) => at > (i === 0 ? -Infinity : fromAt + 1.2) && at < (i === flats.length - 1 ? Infinity : toAt - 1.2));
        let image = chance < 0.1 && !level2 ? art[scatter(n + 0.5) < 0.75 ? "mushroom-red" : "mushroom-brown"] : chance < 0.22 ? art.grass : art.rock;
        if(inViewGaps.some(gap => at > gap.from - 0.8 && at < gap.to + 0.8)){ continue; }
        if(!flat || !drawn(image)){ continue; }
        let size = (image === art.rock || image === art.grass ? (image === art.rock ? 1.2 : 1) : 1.3) * scale;
        pen.drawImage(image, screenX(at) - size / 2, screenY(flat[2]) - size + 0.06 * scale, size, size);
    }

    // on each wall low down, a plaque with its height and the kg it wants, at its lean
    let plaque = Math.max(plaqueSize * scale, plaqueLeast);
    inView.forEach(wall => {
        let middle = wall.base + plaqueUp + plaque / scale / 2;
        let x = screenX(faceAt(wall, middle) + plaqueIn) + plaque / 2;
        drawPlaque(pen, x, screenY(middle), plaque, wall.slant, wall.hang ? wall.seconds + " s" : Math.round(wall.top - wall.base) + " m", wall.kg + " kg");
    });

    // the coins still to take, bobbing - each the middle 64px of its image
    if(drawn(art.coin)){
        let size = coinSize * scale;
        game.coins.forEach(coin => {
            if(coin.taken || coin.x < left - 1 || coin.x > right + 1){ return; }
            let bob = Math.sin(Date.now() / 300 + coin.x) * 0.05 * scale;
            pen.drawImage(art.coin, 32, 32, 64, 64, screenX(coin.x) - size / 2, screenY(coin.y) - size / 2 + bob, size, size);
        });
    }

    // limp until the runner goes past it, then flying
    let flag = bestFlagAt();
    if(flag && flag.topEdge > left - 2 && flag.topEdge < right + 1){
        let pole = flag.topEdge + flagBack;
        let flying = game.x >= pole && game.next > game.walls.indexOf(flag);
        drawFlag(pen, screenX(pole), screenY(flag.top), scale, flying);
    }

    // each wasp facing the way it flies, its wings beating - the middle 112px of its image, which faces left
    let beat = Math.floor(Date.now() / 80) % 2 ? art["wasp-2"] : art["wasp-1"];
    if(drawn(beat)){
        let size = waspSize * scale;
        inView.forEach(wall => wall.wasps.forEach(spot => {
            let wasp = waspAt(wall, spot);
            pen.save();
            pen.translate(screenX(wasp.x), screenY(wasp.y));
            if(wasp.right){ pen.scale(-1, 1); }
            pen.drawImage(beat, 8, 10, 112, 112, -size / 2, -size / 2, size, size);
            pen.restore();
        }));
    }

    // on a wall the feet are on its face, the body leaning with it - flickering a while after a sting
    let wall = game.walls[game.next];
    let feet = screenY(game.y + game.air);
    let runnerX = game.onWall ? faceAt(wall, game.y) - wallHug : game.x - handsAhead;
    let stung = game.stungAt !== null && game.time - game.stungAt < stingSafe;
    pen.save();
    if(stung && Math.floor(game.time * 10) % 2){ pen.globalAlpha = 0.35; }
    drawFigure(pen, screenX(runnerX), feet, runnerHeight * scale, runnerPose());
    pen.restore();

    // near a wall on the ground, or hanging on one, a nudge
    let overhead = feet - runnerHeight * scale - 12;
    if(stung && game.time - game.stungAt < 0.6){
        arcadeText(pen, "Ouch!", screenX(runnerX), overhead, danger);
    } else if(game.state === "climbing" && game.grip !== "climb"){
        arcadeText(pen, pulling() ? "Ease off!" : "Pull!", screenX(runnerX), overhead, game.grip === "off" ? danger : "#ffd84a");
    } else if(game.state === "running" && game.restLeft > 0){
        arcadeText(pen, "Rest " + clock(Math.ceil(game.restLeft)), screenX(runnerX), overhead, "#ffd84a");
    } else if(game.state === "running" && wall.hang && wall.edge - game.x <= warnAhead && !pulling()){
        if(wall.hang.arm){ arcadeText(pen, "Switch arm", screenX(runnerX), overhead - 22, "#ffd84a"); }
        arcadeText(pen, "Pull " + wall.kg + " kg", screenX(runnerX), overhead, "#ffd84a");
    } else if(game.state === "running" && wall.edge - game.x <= warnAhead && !pulling()){
        arcadeText(pen, "Pull!", screenX(runnerX), overhead, danger);
    } else if(game.state === "running" && game.air === 0 && game.gaps.some(gap => gap.from > runnerX && gap.from - runnerX <= runSpeed)){
        arcadeText(pen, "Jump!", screenX(runnerX), overhead, "#ffd84a");
    }
    if(game.state === "recovering"){
        arcadeText(pen, "Switch arm", screenX(runnerX), feet - runnerHeight * scale - 12, "#ffd84a");
    }
    if(game.state === "waiting"){
        if(game.cause !== "gap"){ arcadeText(pen, "Switch arm", screenX(runnerX), feet - runnerHeight * scale - 34, "#ffd84a"); }
        arcadeText(pen, startWords(), screenX(runnerX), feet - runnerHeight * scale - 12, "#ffd84a");
    }
}

const plaqueSize = 1.3;       // metres square
const plaqueLeast = 66;       // px, room for its words on a phone
const plaqueUp = 0.6;         // metres off the ground
const plaqueIn = 0.4;         // metres in from the face
const plaqueWood = "#ae7640"; // the colours of the pack's own signs
const plaqueEdge = "#7d522b";

// A square of wood fixed on at the corners, tilted with the wall
function drawPlaque(pen, x, y, size, slant, line, second){
    let half = size / 2;
    let nail = Math.max(2, size * 0.05);
    pen.save();
    pen.translate(x, y);
    pen.rotate(slant * Math.PI / 180);
    pen.fillStyle = plaqueWood;
    pen.strokeStyle = plaqueEdge;
    pen.lineWidth = 3;
    pen.beginPath();
    pen.roundRect(-half, -half, size, size, size * 0.08);
    pen.fill();
    pen.stroke();
    pen.fillStyle = plaqueEdge;
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([across, down]) => {
        pen.beginPath();
        pen.arc(across * (half - nail * 2.2), down * (half - nail * 2.2), nail, 0, Math.PI * 2);
        pen.fill();
    });
    arcadeText(pen, line, 0, -10, "#fff");
    arcadeText(pen, second, 0, 10, "#fff");
    pen.restore();
}

// Upper case, blocky and outlined, like the score over the course
function arcadeText(pen, text, x, y, colour){
    pen.save();
    pen.font = "bold 16px ui-monospace, Menlo, Consolas, 'Roboto Mono', 'DejaVu Sans Mono', monospace";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.lineJoin = "round";   // a sharp join spikes off the point of an M
    pen.lineWidth = 4;
    pen.strokeStyle = "#1d2b53";
    pen.strokeText(text.toUpperCase(), x, y);
    pen.fillStyle = colour;
    pen.fillText(text.toUpperCase(), x, y);
    pen.restore();
}

// Where this device's best would be beaten, coins aside: the top of the wall that climbs past it
function bestFlagAt(){
    if(game.best <= 0){ return null; }
    return game.walls.find(wall => wall.pointsAtTop > game.best) ?? null;
}

const flagBack = 0.6;        // metres back from the top's edge
const flagTall = 1.4;
const flagFlap = 300;        // ms each way of the flag flying

// The pole is down the left of each flag image
function drawFlag(pen, x, ground, scale, flying){
    let image = !flying ? art["flag-down"] : Math.floor(Date.now() / flagFlap) % 2 ? art["flag-2"] : art["flag-1"];
    if(!drawn(image)){ return; }
    let size = flagTall * scale;
    pen.drawImage(image, x - size * 0.07, ground - size, size, size);
}

/* ================= The runner's poses =================
   For figure.js: running and climbing go round in cycles, by the distance
   covered so the legs keep pace with the ground. */

const wave = phase => Math.sin(phase * 2 * Math.PI);

function runnerPose(){
    let wall = game.walls[game.next];
    let last = game.walls[game.next - 1];
    if(game.state === "climbing" && game.onWall && !["climb", "over"].includes(game.grip)){
        return { ...hangPose, "lean" : wall.slant };
    }
    if(game.state === "climbing"){
        return game.onWall ? { ...climbPose(game.y / climbStride), "lean" : wall.slant } : leapPose();
    }
    // down a gap feet first, hanging off its far side a moment, then climbing it
    if(game.cause === "gap" && game.state !== "waiting"){
        if(game.landed === null){ return { ...jumpPose(), "face" : "worried" }; }
        if(game.state === "over" || game.fallen < game.landed + lieSeconds){ return hangPose; }
        return climbPose(game.y / climbStride);
    }
    if(game.state === "falling" || (game.state === "over" && game.cause)){
        return fallPose(game.fallen);
    }
    if(game.state === "recovering"){
        return { ...runPose(game.x / walkStride), "tilt" : 0, "bob" : 0, "back" : true };
    }
    if(game.state === "running" && game.stopped){
        return standPose;
    }
    if(game.state === "running" && game.air > 0){
        return jumpPose();
    }
    if(game.state === "running"){
        return last && game.x < last.topEdge + topOutRun ? topOutPose() : runPose(game.x / runStride);
    }
    return standPose;
}

const standPose = { "armNear" : 8, "armFar" : -8, "legNear" : 0, "legFar" : 0 };

function runPose(phase){
    let swing = wave(phase);
    return { "tilt" : 8, "spread" : 0.8, "bob" : 3 * (1 - Math.abs(swing)), "armNear" : 35 * swing, "armFar" : -35 * swing,
             "legNear" : -40 * swing, "legFar" : 40 * swing };
}

function leapPose(){
    return { "tilt" : 10, "spread" : 0.5, "armsBack" : true, "armNear" : -125, "armFar" : -105, "legNear" : -50, "legFar" : 30, "face" : "talk" };
}

// Hand over hand, the feet stepping up under them
function climbPose(phase){
    let reach = wave(phase);
    return { "spread" : 0.35, "head" : -8, "face" : "talk", "armsBack" : true, "armNear" : -128 - 18 * reach, "armFar" : -128 + 18 * reach,
             "legNear" : -65 + 20 * reach, "legFar" : -65 - 20 * reach };
}

// Off one arm, the other and the legs dangling
const hangPose = { "spread" : 0.35, "head" : -8, "face" : "worried", "armsBack" : true, "armNear" : 25, "armFar" : -160,
                   "legNear" : -10, "legFar" : 15 };

function jumpPose(){
    return { "tilt" : 5, "armsBack" : true, "armNear" : -150, "armFar" : -130, "legNear" : -60, "legFar" : 25, "face" : "talk" };
}

// A knee up over the edge
function topOutPose(){
    return { "tilt" : 15, "spread" : 0.5, "armNear" : -60, "armFar" : -40, "legNear" : -80, "legFar" : 20, "face" : "talk" };
}

// Tipping over backwards, onto the ground
function fallPose(seconds){
    return { "lean" : -Math.min(90, seconds * 200), "face" : "worried", "armsBack" : true, "armNear" : -170, "armFar" : -150, "legNear" : -30, "legFar" : 20 };
}

/* The pull out of gaugeKg - the Progressor's, or the one holding stands in
   for - with a mark at what this wall wants and its band shaded to tooMuch over */
function showForce(){
    let kg = Math.max(0, pullKg());
    if(progressor.connected){
        if(["running", "climbing"].includes(game.state)){ game.peakKg = Math.max(game.peakKg, kg); }
        keepForce(kg);
    }
    let need = needKg();
    let share = kg => Math.min(100, kg / gaugeKg() * 100);
    let fill = document.getElementById("forceFill");
    fill.style.width = share(kg) + "%";
    fill.classList.toggle("over", kg >= need && kg < need + tooMuch);
    fill.classList.toggle("too-much", kg >= need + tooMuch);
    document.getElementById("forceMark").style.left = share(need) + "%";
    let band = document.getElementById("forceBand");
    band.style.left = share(need) + "%";
    band.style.width = (share(need + tooMuch) - share(need)) + "%";
    document.getElementById("forceNeed").innerText = need + " kg";
    document.getElementById("forceText").innerText = kg.toFixed(1) + " kg";
    showDetail();
}

// Under the cog: which Progressor, its battery, and what it reads now
function showDetail(){
    let line = document.getElementById("progressorDetail");
    line.hidden = !progressor.connected;
    if(line.hidden){ return; }
    line.innerText = joinDetail([progressor.name,
        progressor.batteryMv === null ? "" : "battery " + (progressor.batteryMv / 1000).toFixed(2) + " V",
        "reading " + Math.max(0, progressor.kg).toFixed(1) + " kg"]);
}

/* ================= The loop =================
   Time comes from Date.now() and is cut into steps of at most stepMs, so the
   game runs the same at any frame rate - and a test's cy.tick() can drive it. */
function frame(){
    let now = Date.now();
    let elapsed = now - lastFrame;
    lastFrame = now;
    while(elapsed > 0){
        let slice = Math.min(stepMs, elapsed);
        update(slice / 1000);
        elapsed -= slice;
    }
    if(!progressor.connected){ showForce(); }
    if(game.state !== "ready"){
        checkScore();
        showTime();
    }
    draw();
    requestAnimationFrame(frame);
}

/* ================= Input ================= */

function hold(down){
    holding = down;
}

function bindHolding(){
    let board = canvas();
    board.addEventListener("pointerdown", event => {
        event.preventDefault();
        hold(true);
    });
    ["pointerup", "pointercancel"].forEach(name => window.addEventListener(name, () => hold(false)));
    board.addEventListener("contextmenu", event => event.preventDefault());   // a long press
    document.addEventListener("keydown", event => {
        if(event.code !== "Space" || (event.target.closest && event.target.closest("input, button, textarea"))){ return; }
        event.preventDefault();   // no scrolling
        if(!event.repeat){ hold(true); }
    });
    document.addEventListener("keyup", event => {
        if(event.code === "Space"){ hold(false); }
        if(event.code === "KeyP" || event.code === "Escape"){ togglePause(); }
    });
}

// The phone's own share sheet, or the words copied where there isn't one
function shareScore(){
    let text = game.hangs ? "I did a max hang routine on Tindeq Arcade" : "I scored " + points(currentScore()) + " on Tindeq Arcade";
    let url = location.origin + "/training/gaps/";
    if(navigator.share){
        navigator.share({ "title" : "Tindeq Arcade", "text" : text, "url" : url }).catch(() => {});
    } else if(navigator.clipboard){
        navigator.clipboard.writeText(text + " " + url).then(() => toast("Copied, ready to paste"), () => toast("Couldn't copy it", null, false, true));
    }
}

/* ================= Maximised =================
   No navs, the game the whole page - and the whole screen too where the browser
   allows it, so a phone loses its address bar. Leaving full screen some other
   way (Esc, the back gesture) keeps the navs hidden until the button is tapped. */
function toggleMaximise(button){
    let maximised = document.documentElement.classList.toggle("maximised");
    button.classList.toggle("icon-resize-full", !maximised);
    button.classList.toggle("icon-resize-normal", maximised);
    button.setAttribute("aria-label", maximised ? "Show the navigation again" : "Fill the screen with the game");
    try {
        if(maximised && !document.fullscreenElement && document.documentElement.requestFullscreen){
            document.documentElement.requestFullscreen().catch(() => {});
        } else if(!maximised && document.fullscreenElement){
            document.exitFullscreen().catch(() => {});
        }
    } catch(error){}
}

/* ================= The Progressor ================= */

function connectProgressor(){
    progressor.connect();
}

function disconnectProgressor(){
    progressor.disconnect();
}

function tareProgressor(){
    progressor.tare();
    toast("Zeroed");
}

const statusWords = { "off" : "Not connected", "connecting" : "Connecting…", "connected" : "Connected" };

function showConnection(){
    let connected = progressor.connected;
    let status = progressor.supported ? progressor.status : "off";
    document.getElementById("connect").hidden = !progressor.supported || status !== "off";
    document.getElementById("noBluetooth").hidden = progressor.supported;

    // the setup under the cog
    document.getElementById("progressorStatus").dataset.status = status;
    document.getElementById("progressorStatusText").innerText = progressor.supported ? statusWords[status] : "Can't connect in this browser";
    let settingsConnect = document.getElementById("settingsConnect");
    settingsConnect.hidden = !progressor.supported || connected;
    settingsConnect.disabled = status === "connecting";
    document.getElementById("disconnect").hidden = !connected;
    document.getElementById("tare").hidden = !connected;
    document.getElementById("progressorSteps").hidden = !progressor.supported || connected;
    document.getElementById("progressorTips").hidden = !progressor.supported || connected;
    document.getElementById("noBluetoothSettings").hidden = progressor.supported;
    let error = document.getElementById("progressorError");
    error.hidden = progressor.error === "" || connected;
    error.innerText = "Couldn't connect: " + progressor.error;
    showDetail();

    document.getElementById("pullHint").innerText = connected ? "Pull " + coinKg + " kg to start"
        : "Connect Tindeq or " + (matchMedia("(pointer: coarse)").matches ? "press screen" : "use spacebar or click") + " to emulate";
}

let wasConnected = false;

// To Google Analytics, which functions.js loads - unless it is blocked
function track(name, params){
    if(typeof gtag === "function"){ gtag("event", name, params); }
}

/* A run that lost its Progressor is a run on the screen. One waiting to start
   takes whichever there is now, and that kind's best. */
function connectionChanged(){
    if(progressor.connected && !wasConnected){ track("tindeq_connected"); }
    wasConnected = progressor.connected;
    showConnection();
    if(game === null || game.state === "over"){ return; }
    let input = progressor.connected ? "tindeq" : "tap";
    if(game.state === "ready"){
        game.input = input;
        game.best = game.hangs ? 0 : bestScore(input);
        showScore();
    } else if(input === "tap"){
        game.input = "tap";
    }
}

// Chrome can say whether the phone's Bluetooth is on at all
function showBluetoothOff(){
    if(!progressor.supported || typeof navigator.bluetooth.getAvailability !== "function"){ return; }
    navigator.bluetooth.getAvailability().then(available => {
        document.getElementById("bluetoothOff").hidden = available;
    }).catch(() => {});
}

// Off while the page is hidden, to spare its battery
document.addEventListener("visibilitychange", () => {
    if(document.visibilityState === "hidden"){
        progressor.stop();
        // paused for when it's back
        if(game && !game.paused){ togglePause(); }
    } else {
        lastFrame = Date.now();   // no catching up on time spent away
        progressor.start();
    }
});

/* ================= Settings ================= */

// The girl or the boy, in figure.js; each drawn standing on its chip under the cog
function loadClimber(){
    figureKind = localStorage.getItem(climberKey) === "boy" ? "boy" : "girl";
    document.getElementById("climber-" + figureKind).checked = true;
    // drawn while the settings are hidden, so at style.css's size rather than a measured one
    document.querySelectorAll(".climber-preview").forEach(preview => {
        let ratio = window.devicePixelRatio || 1;
        preview.width = Math.round(previewSize[0] * ratio);
        preview.height = Math.round(previewSize[1] * ratio);
        let pen = preview.getContext("2d");
        pen.setTransform(ratio, 0, 0, ratio, 0, 0);
        drawFigure(pen, previewSize[0] / 2, previewSize[1] - 2, previewSize[1] - 6, standPose, preview.dataset.figure);
    });
}

function setClimber(input){
    figureKind = input.value;
    localStorage.setItem(climberKey, figureKind);
    draw();
}

// No lower than the lightest wall, so a wall can always be pulled
function loadMaxPull(){
    let saved = Number(localStorage.getItem(maxPullKey));
    maxPull = saved >= leastKg ? saved : defaultMaxPull;
    document.getElementById("maxPull").value = maxPull;
}

function setMaxPull(input){
    let value = Math.round(Number(input.value));
    maxPull = value >= leastKg ? Math.min(value, 200) : defaultMaxPull;
    input.value = maxPull;
    localStorage.setItem(maxPullKey, maxPull);
    showMode();
    // the course waiting to start is redrawn to the new max
    if(game.state === "ready"){
        newGame();
        draw();
    }
    showForce();
}

// Level 1, or straight onto level 2 to try it, from the next run on
function loadStartLevel(){
    startLevel = localStorage.getItem(startLevelKey) === "2" ? 2 : 1;
    document.getElementById("level-" + startLevel).checked = true;
}

function setStartLevel(input){
    startLevel = Number(input.value);
    localStorage.setItem(startLevelKey, startLevel);
    if(game.state === "ready"){
        newGame();
        draw();
    }
}

// Adventure or the max hang routine, from the next run on: one under way keeps to what it started as
function loadMode(){
    maxHang = localStorage.getItem(maxHangKey) === "true";
    document.getElementById(maxHang ? "mode-maxHang" : "mode-adventure").checked = true;
    showMode();
}

function setMode(input){
    maxHang = input.value === "maxHang";
    localStorage.setItem(maxHangKey, maxHang);
    showMode();
    if(game.state === "ready"){
        newGame();
        showScore();
        showLives();
        showForce();
        draw();
    }
}

function setWarmedUp(input){
    warmedUp = input.checked;
    showWarmUp();
}

function showWarmUp(){
    document.getElementById("warmUp").hidden = !maxHang;
    document.getElementById("primaryButton").disabled = maxHang && !warmedUp;
}

// The picked mode's description under the cog, the routine's steps at this max pull
function showMode(){
    document.getElementById("about-adventure").hidden = maxHang;
    document.getElementById("about-maxHang").hidden = !maxHang;
    document.getElementById("startLevel").hidden = maxHang;
    document.getElementById("routineSteps").innerHTML = routine.map(step =>
        `<li>${step.name}: ${Math.max(leastKg, Math.round(maxPull * step.share))} kg for ${step.seconds} s`
        + `${step.reps > 1 ? " × " + step.reps : ""}, rest ${clock(step.rest)}</li>`).join("");
    showWarmUp();
}

document.addEventListener("DOMContentLoaded", () => {
    loadMaxPull();
    loadStartLevel();
    loadMode();
    loadClimber();
    progressor.onChange = connectionChanged;
    progressor.onWeight = showForce;
    showConnection();
    showBluetoothOff();
    if(!progressor.supported){
        unsupportedToast(document.getElementById("noBluetoothToast"));
    }
    bindHolding();
    newGame();
    showScore();
    showLives();
    showForce();
    sizeCanvas();
    // its own size, not the window's: a scrollbar coming or going changes it too
    let sizedTo = "";
    new ResizeObserver(() => {
        let size = canvas().clientWidth + "x" + canvas().clientHeight;
        if(size !== sizedTo){
            sizedTo = size;
            sizeCanvas();
        }
    }).observe(canvas());
    drawSessionLog(app.logView);
    requestAnimationFrame(frame);
});
