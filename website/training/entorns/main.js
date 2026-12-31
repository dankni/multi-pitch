/* Entorns: the Tindeq Arcade's adventure, level 1, on two strain gauges - a left
   and a right Progressor (gaps/progressor.js), or the left and right halves of
   the screen, or the arrow keys. A gauge over moveKg walks the climber its way;
   with both over it, the one leadKg or more ahead wins, and any closer stands
   still. A jumpKg pull on either jumps. A wall is climbed on the gauge of the
   side it is on alone, faster the further up its band the pull is, by up to
   fastClimb. Each floor of the course runs one way for a few walls, then a
   chimney, climbed on both gauges, tops out onto the floor above, running back
   the other way.

   The course is set out a floor at a time, each along its own axis: s, metres
   from where it starts in the way it runs, and up, metres above the start.
   A floor's world x is x0 + dir * s, so one runs right and the next left. Each
   floor's rock is a shelf over the one below it, with headroom between, ended
   by a pillar past its chimney; the first floor's runs on for good either way. */

const app = { "logKey" : "entornsLog" };
const maxPullKey = "entornsMaxPull";
const climberKey = "entornsClimber";
const previewSize = [48, 64];   // px, as .climber-preview in gaps/style.css
const defaultMaxPull = 20;
const leastKg = 2;           // the lightest pull a wall asks for

const moveKg = 1;            // over this, a gauge walks the climber its way
const leadKg = 1;            // with both over moveKg, how far one has to be ahead to win
const jumpKg = 3;
const startKg = 5;           // on a Progressor, a pull that starts a run as well as the button
const sides = ["left", "right"];

const runSpeed = 3;          // m/s
const climbSpeed = runSpeed; // so a wall is as high as its seconds would run
const fastClimb = 0.2;       // faster at the top of a wall's band than at its bottom
const shortestPull = 3;
const longestPull = 10;
const firstRunIn = 5 * runSpeed;
const longestRest = 8 * runSpeed;
const shortestRest = 3 * runSpeed;
const restStep = 0.5 * runSpeed;
const leapReach = 0.6;       // how near a wall a pull leaps onto it
const coinHeight = 2.1;
const coinSize = 0.6;
const coinReach = 0.45;
const jumpSpeed = 4.5;
const jumpFall = 14;
const handRise = 1;
const mostSlant = 0.15 * 90;
const dipGrace = 0.5;
const hangBelow = 2;
const tooMuch = 5;
const fakeRate = 10;         // kg a second, held or let go
const gaugeKg = () => game.maxPull + 2 * tooMuch;
const waspChance = 0.35;
const twoSpotSeconds = 7;
const pairChance = 0.2;
const pairGap = 0.7;
const pairLag = 0.04;
const waspReach = 2;
const waspOut = 2.2;
const waspBob = 0.4;
const waspPeriod = 4;
const waspSize = 1;
const stingSafe = 1.5;
const warmUpWalls = 3;
const warmUpShare = 0.6;
const warnAhead = 2 * runSpeed;
const fallAccel = 20;
const fallSeconds = 1;
const lieSeconds = 0.4;
const stepMs = 20;
const pointsPerKgMetre = 10;
const coinPoints = 100;
const lives = 2;
const forceStep = 0.1;

// Floors and chimneys
const chimneyWidth = 1;      // metres between its faces
const shortestChimney = 3;   // seconds
const longestChimney = 5;
const chimneyWorth = 2;      // times a wall's points, for the two gauges
const headroom = 3.5;        // from a floor's highest ground to the underside of the one above
const pillarWide = 3;        // the rock past a chimney
const pillarOver = 1.5;      // how far it stands above the floor the chimney tops out on
const backRoom = 5;          // behind the start, to walk back to

// Gaps in the flats
const gapChance = 0.3;
const gapClear = 6;
const gapBefore = 8;
const narrowestGap = 0.8;
const widestGap = 1.2;
const gapLip = 0.15;
const gapDepth = 3.5;
const gapClimbSpeed = 3;

const leastView = 18;
const mostScale = 60;
const mostHigh = 20;
let viewWidth = leastView;
const runnerShare = 0.3;     // of the way across, behind the climber, the way the floor runs
const cameraEase = 2.5;      // how quickly the view swings round when a floor turns
const feetLine = 0.72;
const runnerHeight = 1.6;
const handsAhead = 0.5;
const wallHug = 0.32;
const runStride = 1.2;
const climbStride = 0.8;
const topOutRun = 0.3;

let game = null;
let maxPull = defaultMaxPull;
let lastFrame = Date.now();
const fake = { "left" : 0, "right" : 0 };       // the pulls the screen and keys stand in for
const held = { "left" : false, "right" : false };
const devices = { "left" : makeProgressor("left Progressor"), "right" : makeProgressor("right Progressor") };

// Runs on two Progressors and runs on the screen, each logged and scored apart
let logKind = "tindeq";
const isKind = (entry, kind) => (entry.input === "tindeq") === (kind === "tindeq");

app.logView = {
    "key" : app.logKey,
    "describe" : entry => ({ "title" : points(entry.score), "detail" : "" }),
    "filter" : entry => isKind(entry, logKind),
    "unrated" : true,
    "comment" : entry => joinDetail([plural(entry.walls, "wall"), entry.coins ? plural(entry.coins, "coin") : "",
                                     Math.round(Number(entry.seconds) || 0) + " s of pull", clock(entry.time) + " played",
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

function points(value){
    return Math.round(Number(value) || 0).toLocaleString("en-GB");
}

const roundKg = kg => Math.round(kg * 10) / 10;

function clock(seconds){
    let whole = Math.floor(seconds);
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

function currentScore(){
    return Math.round(game.points) + game.collected * coinPoints;
}

function bestScore(kind){
    return getLog(app.logKey).filter(entry => isKind(entry, kind)).reduce((best, entry) => Math.max(best, Number(entry.score) || 0), 0);
}

const bothConnected = () => sides.every(side => devices[side].connected);
const anyConnected = () => sides.some(side => devices[side].connected);

/* ================= The course ================= */

function newGame(){
    let input = bothConnected() ? "tindeq" : "tap";
    game = {
        "state" : "ready",   // ready, running, climbing, chimney, falling, inGap or over
        "x" : 0,             // the climber's middle, along the floor it is on
        "y" : 0,             // its feet, up
        "floors" : [],
        "obstacles" : [],    // every wall and chimney, in the order they are reached
        "next" : 0,          // the one ahead, or being climbed
        "wallCount" : 0,
        "cleared" : 0,
        "seconds" : 0,       // of pull, up what was topped
        "climbed" : 0,       // seconds climbing, topped or not
        "fallen" : 0,
        "speed" : 0,
        "landed" : null,
        "cause" : "",
        "high" : 0,
        "points" : 0,
        "collected" : 0,
        "shown" : 0,
        "wasJumping" : false,
        "air" : 0,
        "airSpeed" : 0,
        "low" : 0,
        "grip" : "",
        "time" : 0,
        "lives" : lives,
        "stungAt" : null,
        "paused" : false,
        "facing" : 1,        // in the world: 1 right, -1 left
        "gap" : null,
        "gapWay" : 1,        // along the floor, the way it was going when it fell in
        "camera" : null,     // the world x of the view's left edge
        "forces" : [[], []], // [seconds, kg] on each Progressor
        "started" : null,
        "best" : bestScore(input),
        "maxPull" : maxPull,
        "beaten" : false,
        "peakKg" : 0,
        "input" : input
    };
    extendCourse();
}

const ahead = () => game.obstacles[game.next];
const floorNow = () => ahead().floor;
const worldX = (floor, s) => floor.x0 + floor.dir * s;
// the gauge for the walls of a floor: the right one on a floor running right
const sideOf = floor => floor.dir > 0 ? "right" : "left";

// Floors out to two past the one the climber is on
function extendCourse(){
    let on = game.obstacles.length ? floorNow().index : 0;
    while(game.floors.length < on + 3){ addFloor(); }
}

// About three walls a floor
function wallsOnFloor(){
    let chance = Math.random();
    return chance < 0.2 ? 2 : chance < 0.8 ? 3 : 4;
}

function restBefore(wallNumber){
    return Math.max(shortestRest, longestRest - wallNumber * restStep);
}

/* A floor: from the lip of the chimney below - or the start - its walls, each
   standing on the one before, then a chimney up to the next */
function addFloor(){
    let last = game.floors[game.floors.length - 1];
    let floor = {
        "index" : game.floors.length,
        "dir" : last ? -last.dir : 1,
        "x0" : last ? worldX(last, last.chimney.edge - chimneyWidth) : 0,
        "base" : last ? last.chimney.top : 0,
        "underside" : last ? last.top + headroom : -Infinity,
        "walls" : [],
        "coins" : [],
        "gaps" : []
    };
    game.floors.push(floor);
    let flatFrom = 0;
    let ground = floor.base;
    for(let n = wallsOnFloor(); n > 0; n--){
        let number = game.wallCount++;
        let seconds = shortestPull + Math.floor(Math.random() * (longestPull - shortestPull + 1));
        let wall = { "kind" : "wall", "floor" : floor, "edge" : flatFrom + (number === 0 ? firstRunIn : restBefore(number)), "base" : ground,
                     "top" : ground + seconds * climbSpeed, "seconds" : seconds, "kg" : wallKg(number), "wasps" : [], "worth" : 1 };
        shapeWall(wall);
        if(number >= warmUpWalls){ placeWasps(wall, seconds); }
        fillFlat(floor, flatFrom, wall.edge, ground);
        addObstacle(wall);
        floor.walls.push(wall);
        flatFrom = wall.topEdge;
        ground = wall.top;
    }
    let seconds = shortestChimney + Math.floor(Math.random() * (longestChimney - shortestChimney + 1));
    let edge = flatFrom + restBefore(game.wallCount);
    let chimney = { "kind" : "chimney", "floor" : floor, "edge" : edge, "topEdge" : edge, "base" : ground, "top" : ground + seconds * climbSpeed,
                    "seconds" : seconds, "kg" : wallKg(game.wallCount), "wasps" : [], "worth" : chimneyWorth, "slant" : 0, "slope" : 0 };
    fillFlat(floor, flatFrom, edge - chimneyWidth, ground);
    addObstacle(chimney);
    floor.chimney = chimney;
    floor.top = ground;
}

function addObstacle(obstacle){
    let last = game.obstacles[game.obstacles.length - 1];
    obstacle.pointsAtTop = (last ? last.pointsAtTop : 0) + (obstacle.top - obstacle.base) * obstacle.kg * pointsPerKgMetre * obstacle.worth;
    game.obstacles.push(obstacle);
}

// Now and then a gap, and coins along the way, clear of both ends
function fillFlat(floor, from, to, ground){
    if(game.wallCount > warmUpWalls && Math.random() < gapChance){ placeGap(floor, from + gapClear, to - gapBefore, ground); }
    placeCoins(floor, from + 6, to - 8, ground);
}

function placeGap(floor, from, to, ground){
    let width = narrowestGap + Math.random() * (widestGap - narrowestGap);
    if(to - from < width){ return; }
    let at = from + Math.random() * (to - from - width);
    floor.gaps.push({ "from" : at, "to" : at + width, "ground" : ground });
}

function placeCoins(floor, from, to, ground){
    let chance = Math.random();
    let count = chance < 0.5 ? 1 : chance < 0.6 ? 2 : chance < 0.7 ? 3 : 0;
    if(to <= from || count === 0){ return; }
    let start = from + Math.random() * Math.max(0, to - from - (count - 1));
    for(let n = 0; n < count; n++){
        floor.coins.push({ "x" : start + n, "y" : ground + coinHeight, "taken" : false });
    }
}

function placeWasps(wall, seconds){
    let spots = seconds >= twoSpotSeconds ? 2 : 1;
    let height = wall.top - wall.base;
    for(let n = 0; n < spots; n++){
        if(Math.random() >= waspChance){ continue; }
        let up = height * (n + 0.35 + 0.3 * Math.random()) / spots;
        let phase = Math.random();
        wall.wasps.push({ "up" : up, "phase" : phase });
        // 1 - random, so a test's Math.random() of 0 keeps to one
        if(1 - Math.random() < pairChance){ wall.wasps.push({ "up" : up + pairGap, "phase" : phase + pairLag }); }
    }
}

// Along the floor, and up; right is the way the floor runs
function waspAt(wall, spot){
    let turn = (game.time / waspPeriod + spot.phase) * 2 * Math.PI;
    let up = wall.base + spot.up + waspBob * Math.sin(turn);
    return { "x" : faceAt(wall, up) - waspOut + waspReach * Math.cos(turn), "y" : up, "right" : Math.sin(turn) < 0 };
}

function checkSting(wall){
    if(game.stungAt !== null && game.time - game.stungAt < stingSafe){ return; }
    let touching = wasp => Math.abs(wasp.x - game.x) <= waspSize / 2 + 0.2 && wasp.y >= game.y - 0.2 && wasp.y <= game.y + runnerHeight + 0.2;
    if(!wall.wasps.some(spot => touching(waspAt(wall, spot)))){ return; }
    game.stungAt = game.time;
    game.lives -= 0.5;
    showLives();
    beep();
    if(Number.isInteger(game.lives)){ fall("sting"); }
}

function shapeWall(wall){
    let share = game.maxPull > leastKg ? (wall.kg - leastKg) / (game.maxPull - leastKg) : 0.5;
    wall.slant = mostSlant * (1 - 2 * share);
    wall.slope = Math.tan(wall.slant * Math.PI / 180);
    wall.topEdge = wall.edge + (wall.top - wall.base) * wall.slope;
}

// Where a face is at a height, along its floor. A chimney's is straight up.
function faceAt(wall, up){
    if(wall.kind === "chimney"){ return wall.edge; }
    let rise = Math.min(wall.top, Math.max(wall.base, up)) - wall.base;
    let fade = Math.sin(Math.PI * rise / (wall.top - wall.base)) ** 2;
    return wall.edge + rise * wall.slope + fade * (0.09 * Math.sin(rise * 0.9 + wall.edge) + 0.04 * Math.sin(rise * 2.3 + wall.edge * 1.7));
}

const warmUpKg = () => Math.max(leastKg, Math.floor(game.maxPull * warmUpShare));

function wallKg(wallNumber){
    let most = wallNumber < warmUpWalls ? warmUpKg() : game.maxPull;
    let bell = (Math.random() + Math.random() + Math.random()) / 3;
    return Math.round(Math.min(most, Math.max(leastKg, game.maxPull * bell)));
}

/* ================= The gauges ================= */

function kgOf(side){
    return devices[side].connected ? devices[side].kg : fake[side];
}

// In the world: -1 left, 1 right, 0 still
function moveWay(){
    let left = kgOf("left");
    let right = kgOf("right");
    if(left > moveKg && right > moveKg){ return left - right >= leadKg ? -1 : right - left >= leadKg ? 1 : 0; }
    return left > moveKg ? -1 : right > moveKg ? 1 : 0;
}

function jumping(){
    return sides.some(side => kgOf(side) >= jumpKg);
}

// The gauges a wall or chimney is climbed on
function gaugesFor(obstacle){
    return obstacle.kind === "chimney" ? sides : [sideOf(obstacle.floor)];
}

function gripping(obstacle){
    return gaugesFor(obstacle).every(side => kgOf(side) >= obstacle.kg);
}

// One gauge on a wall: "climb", "hang" - too much, or a little short - or "off"
function sideGrip(kg, need){
    if(kg >= need + tooMuch){ return "hang"; }
    if(kg >= need){ return "climb"; }
    return kg >= Math.max(need - hangBelow, need / 2) ? "hang" : "off";
}

// The worst of the gauges it is climbed on
function grip(obstacle){
    let grips = gaugesFor(obstacle).map(side => sideGrip(kgOf(side), obstacle.kg));
    return grips.includes("off") ? "off" : grips.includes("hang") ? "hang" : "climb";
}

// How far up the band the pull is, 0 to 1 - the least of the two in a chimney
function bandShare(obstacle){
    return Math.min(...gaugesFor(obstacle).map(side => Math.min(1, Math.max(0, (kgOf(side) - obstacle.kg) / tooMuch))));
}

function stepFakeKg(seconds){
    sides.forEach(side => {
        if(devices[side].connected){ return; }
        fake[side] = Math.min(gaugeKg(), Math.max(0, fake[side] + (held[side] ? fakeRate : -fakeRate) * seconds));
    });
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
    if(game.state === "falling"){ fallStep(seconds); }
    else if(game.state === "inGap"){ gapStep(seconds); }
    else if(game.state === "running"){ runStep(seconds); }
    else if(["climbing", "chimney"].includes(game.state)){ climbStep(seconds); }
    followCamera(seconds);
}

// How far back along the flat it can walk: the top of the wall below, the chimney's lip, or behind the start
function backStop(){
    let floor = floorNow();
    let before = game.obstacles[game.next - 1];
    if(before && before.floor === floor){ return before.topEdge + wallHug; }
    return floor.index === 0 ? -backRoom : topOutRun;
}

function runStep(seconds){
    let floor = floorNow();
    let wall = ahead();
    let way = moveWay();
    if(way !== 0){ game.facing = way; }
    let jump = jumping();
    let started = jump && !game.wasJumping;
    game.wasJumping = jump;
    if(game.airSpeed !== 0){
        game.air += game.airSpeed * seconds;
        game.airSpeed -= jumpFall * seconds;
        if(game.air <= 0){ land(); }
    }
    let stop = faceAt(wall, game.y + game.air + handRise) - handsAhead;
    game.x = Math.min(stop, Math.max(backStop(), game.x + way * floor.dir * runSpeed * seconds));
    if(stop - game.x <= leapReach && gripping(wall)){
        game.state = wall.kind === "chimney" ? "chimney" : "climbing";
        game.y += game.air;
        land();
        game.low = 0;
        return;
    }
    if(started && game.air === 0){ game.airSpeed = jumpSpeed; }
    takeCoins();
    let gap = game.air === 0 ? gapUnder() : null;
    if(gap){ fallInGap(gap, way * floor.dir); }
}

function climbStep(seconds){
    let wall = ahead();
    game.grip = grip(wall);
    game.low = game.grip === "off" ? game.low + seconds : 0;
    if(game.grip === "climb"){
        game.y += climbSpeed * (1 + fastClimb * bandShare(wall)) * seconds;
        game.climbed += seconds;
        // only height not climbed before scores, so a wall climbed again after a fall doesn't
        let up = Math.min(game.y, wall.top);
        if(up > game.high){
            game.points += (up - game.high) * wall.kg * pointsPerKgMetre * wall.worth;
            game.high = up;
        }
    }
    game.x = wall.kind === "chimney" ? wall.edge - chimneyWidth / 2 : faceAt(wall, game.y) - wallHug;
    if(wall.kind === "wall"){
        checkSting(wall);
        if(game.state !== "climbing"){ return; }
    }
    if(game.y >= wall.top){ topOut(wall); }
    else if(game.low >= dipGrace){ fall("off"); }
}

// Onto its top, or out of the chimney onto the floor above, facing back the way it came
function topOut(wall){
    game.cleared++;
    game.seconds += wall.seconds;
    ping();
    if(wall.kind === "chimney"){
        let above = game.floors[wall.floor.index + 1];
        game.y = above.base;
        game.x = topOutRun + wallHug;
        game.facing = above.dir;
    } else {
        game.y = wall.top;
        game.x = wall.topEdge + wallHug;
    }
    game.state = "running";
    game.next++;
    game.wasJumping = jumping();   // a pull held from the wall isn't a jump
    extendCourse();
}

function takeCoins(){
    let feet = game.y + game.air;
    floorNow().coins.forEach(coin => {
        if(coin.taken || Math.abs(coin.x - game.x) > coinReach){ return; }
        if(feet + runnerHeight >= coin.y - coinSize / 2 && feet <= coin.y){
            coin.taken = true;
            game.collected++;
            ping();
        }
    });
}

function gapUnder(){
    return floorNow().gaps.find(gap => game.x > gap.from + gapLip && game.x < gap.to - gapLip);
}

function fallInGap(gap, along){
    game.state = "inGap";
    game.gap = gap;
    game.gapWay = along < 0 ? -1 : 1;
    game.cause = "gap";
    game.fallen = 0;
    game.speed = 0;
    game.landed = null;
}

// Down, carried on to its far side, which it catches with half a heart gone, then up it
function gapStep(seconds){
    let gap = game.gap;
    let far = game.gapWay > 0 ? gap.to - wallHug : gap.from + wallHug;
    game.fallen += seconds;
    if(game.landed === null){
        game.speed += fallAccel * seconds;
        game.y = Math.max(gap.ground - gapDepth, game.y - game.speed * seconds);
        game.x = game.gapWay > 0 ? Math.min(far, game.x + runSpeed * seconds) : Math.max(far, game.x - runSpeed * seconds);
        if(game.y > gap.ground - gapDepth){ return; }
        game.landed = game.fallen;
        game.x = far;
        game.stungAt = game.time;
        game.lives -= 0.5;
        showLives();
        beep();
        if(game.lives <= 0){ endGame(); }
        return;
    }
    if(game.fallen < game.landed + lieSeconds){ return; }
    game.y = Math.min(gap.ground, game.y + gapClimbSpeed * seconds);
    if(game.y < gap.ground){ return; }
    game.x = game.gapWay > 0 ? gap.to + wallHug : gap.from - wallHug;
    game.state = "running";
    game.cause = "";
    game.wasJumping = jumping();
    beep();
}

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
    game.fallen = 0;
    game.speed = 0;
    game.landed = null;
}

// Down to its foot, a moment lying there, then up to go again - or over, with no heart left
function fallStep(seconds){
    let wall = ahead();
    game.fallen += seconds;
    game.speed += fallAccel * seconds;
    game.y = Math.max(wall.base, game.y - game.speed * seconds);
    game.x = Math.min(game.x, faceAt(wall, game.y + handRise) - handsAhead);
    if(game.y === wall.base && game.landed === null){ game.landed = game.fallen; }
    if(game.landed === null || game.fallen < Math.max(fallSeconds, game.landed + lieSeconds)){ return; }
    // a sting's fall has already emptied its heart
    if(game.cause !== "sting"){ game.lives = Math.ceil(game.lives) - 1; }
    showLives();
    if(game.lives <= 0){
        endGame();
        return;
    }
    game.state = "running";
    game.cause = "";
    game.wasJumping = jumping();
    beep();
}

// The view swings round to look ahead the way the climber faces - on the ground; on a wall, the way the floor runs
function cameraTarget(){
    let floor = floorNow();
    let way = game.state === "running" ? game.facing : floor.dir;
    return worldX(floor, game.x) - (way > 0 ? runnerShare : 1 - runnerShare) * viewWidth;
}

function followCamera(seconds){
    let target = cameraTarget();
    game.camera = game.camera === null ? target : game.camera + (target - game.camera) * Math.min(1, seconds * cameraEase);
}

// A pull started at the start screen starts the run - not with a panel open over it
function readyStep(){
    let jump = sides.some(side => kgOf(side) >= startKg);
    if(jump && !game.wasJumping && !isOpen("about") && !isOpen("settings") && !isOpen("forces")){ startGame(); }
    else { game.wasJumping = jump; }
}

/* ================= Start and finish ================= */

function startGame(){
    unlockAudio();
    requestWakeLock();
    newGame();
    game.state = "running";
    game.wasJumping = jumping();
    lastFrame = Date.now();
    showScore();
    showLives();
    showState("running");
}

function restartGame(){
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
    lastFrame = Date.now();
    game.paused ? releaseWakeLock() : requestWakeLock();
    showState(game.paused ? "paused" : "running");
}

let lastRun = null;   // the entry the last run saved, if it did

// an injury scored on the last screen - from storeChange()
function storeFinished(){
    if(lastRun !== null){ saveToLog(app.logKey, lastRun); }
}

function endGame(){
    lastRun = null;
    clearInjuryScores();
    game.state = "over";
    game.lives = 0;
    releaseWakeLock();
    let tindeq = game.input === "tindeq";
    let best = bestScore(game.input);
    let score = currentScore();
    // a run that climbed nothing isn't worth a line in the log
    if(score > 0){
        saveToLog(app.logKey, lastRun = { "id" : Date.now(), "date" : today(), "score" : score, "seconds" : game.seconds,
                                "time" : Math.round(game.time), "walls" : game.cleared, "coins" : game.collected, "input" : game.input,
                                "maxPull" : game.maxPull, ...(tindeq ? { "peakKg" : roundKg(game.peakKg) } : {}) });
        showLogKind(game.input);
    }
    document.getElementById("injuryScores").hidden = lastRun === null;
    let stats = [["Score", points(score)], ["Time", clock(game.time)], ["Walls", game.cleared], ["Coins", game.collected],
                 ["Climbed", Math.round(game.high) + " m"], ["Pulled", Math.round(game.climbed) + " s"]];
    if(tindeq){ stats.push(["Max pull", roundKg(game.peakKg) + " kg"]); }
    document.getElementById("overBest").hidden = !(score > best);
    document.getElementById("overStats").innerHTML = stats.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join("");
    document.getElementById("forceButton").hidden = !tindeq || game.forces.every(side => side.length === 0);
    showScore();
    showLives();
    showState("over");
}

function showScore(){
    showTime();
    let score = currentScore();
    document.getElementById("score").innerText = points(score);
    let best = Math.max(game.best, score);
    document.getElementById("best").innerText = best > 0 ? "High score " + points(best) : "";
}

function showTime(){
    let timer = document.getElementById("timer");
    let text = clock(game.time);
    if(timer.textContent !== text){ timer.textContent = text; }
}

function showLives(){
    document.querySelectorAll("#lives img").forEach((heart, n) => {
        heart.src = "/training/gaps/img/heart-" + (game.lives >= n + 1 ? "full" : game.lives >= n + 0.5 ? "half" : "empty") + ".png";
    });
}

/* ================= The force graph =================
   Each Progressor's pull through the run, a line each, from the first reading */

function keepForce(side, kg){
    if(["ready", "over"].includes(game.state) || game.paused){ return; }
    let now = Date.now();
    if(game.started === null){ game.started = now; }
    let at = (now - game.started) / 1000;
    let readings = game.forces[sides.indexOf(side)];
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
    let lines = game.forces.map((readings, n) => readings.length === 0 ? ""
        : `<polyline class="arm-${n + 1}" points="${readings.map(([at, kg]) => x(at).toFixed(1) + "," + y(Math.max(0, kg)).toFixed(1)).join(" ")}"/>`).join("");
    holder.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Kg pulled through the run, a line each side">${grid}${lines}</svg>`
        + `<p class="force-key"><span class="arm-1">Left</span><span class="arm-2">Right</span> &middot; kg over seconds</p>`;
}

function hideForces(){
    closeOverlay("forces");
}

/* ================= Drawing ================= */

const canvas = () => document.getElementById("course");

function sizeCanvas(){
    let board = canvas();
    let ratio = window.devicePixelRatio || 1;
    let scale = Math.max(Math.min(board.clientWidth / leastView, mostScale), board.clientHeight / mostHigh);
    viewWidth = board.clientWidth / scale;
    if(game.state === "ready"){ game.camera = cameraTarget(); }
    board.width = Math.round(board.clientWidth * ratio);
    board.height = Math.round(board.clientHeight * ratio);
    draw();
}

// The Tindeq Arcade's scenery, from Kenney's Platformer Pack Remastered (CC0, kenney.nl)
const art = {};
["earth", "rock", "grass", "mushroom-brown", "mushroom-red", "flag-down", "flag-1", "flag-2", "coin", "wasp-1", "wasp-2"].forEach(name => {
    art[name] = new Image();
    art[name].src = "/training/gaps/img/" + name + ".png";
});
const drawn = image => image.complete && image.naturalWidth > 0;
const earthTile = 1.5;
const grassDepth = 0.22;
const sceneryStep = 3;
const skyDrift = 0.2;
const farAway = 1e4;         // metres: how far the first floor runs on either way

const scatter = n => {
    let wobble = Math.sin(n * 127.1) * 43758.5453;
    return wobble - Math.floor(wobble);
};

// A floor's rock as [s, up] points: its ground and faces, the pillar past its chimney, and its underside
function floorOutline(floor){
    let first = floor.index === 0;
    let start = first ? -farAway : 0;
    let chimney = floor.chimney;
    let end = first ? farAway : chimney.edge + pillarWide;
    let bottom = first ? -farAway : floor.underside;
    let points = [[start, bottom], [start, floor.base]];
    floor.walls.forEach(wall => {
        for(let rise = 0; rise < wall.top - wall.base; rise += 0.25){ points.push([faceAt(wall, wall.base + rise), wall.base + rise]); }
        points.push([wall.topEdge, wall.top]);
    });
    points.push([chimney.edge, chimney.base], [chimney.edge, chimney.top + pillarOver], [end, chimney.top + pillarOver], [end, bottom]);
    return points;
}

// Its flats, [from, to, up], the pillar's top among them
function floorFlats(floor){
    let flats = [];
    let from = floor.index === 0 ? -farAway : 0;
    floor.walls.forEach(wall => {
        flats.push([from, wall.edge, wall.base]);
        from = wall.topEdge;
    });
    let chimney = floor.chimney;
    flats.push([from, chimney.edge - chimneyWidth, chimney.base]);
    flats.push([chimney.edge, floor.index === 0 ? farAway : chimney.edge + pillarWide, chimney.top + pillarOver]);
    return flats;
}

function draw(){
    let board = canvas();
    let danger = "#e34948";
    let ratio = window.devicePixelRatio || 1;
    let width = board.width / ratio;
    let height = board.height / ratio;
    let scale = width / viewWidth;
    let left = game.camera;
    let right = left + viewWidth;
    let eye = game.cause === "gap" ? Math.max(game.y, game.gap.ground - gapDepth + 1) : game.y;
    let screenX = at => (at - left) * scale;
    let screenY = up => height * feetLine - (up - eye) * scale;
    let place = (floor, s) => screenX(worldX(floor, s));
    let top = eye + height * feetLine / scale + 2;
    let bottom = eye - height * (1 - feetLine) / scale - 2;

    board.parentElement.style.backgroundPosition = Math.round(-left * scale * skyDrift) + "px calc(100% + "
        + Math.round(Math.min(height * 0.4, Math.max(0, eye) * scale * 0.05)) + "px)";

    let pen = board.getContext("2d");
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, width, height);

    let earth = null;
    if(drawn(art.earth)){
        earth = pen.createPattern(art.earth, "repeat");
        let size = earthTile * scale / art.earth.naturalWidth;
        earth.setTransform(new DOMMatrix([size, 0, 0, size, screenX(0), screenY(0)]));
    }

    // the floors near enough to show, lowest first, each over the one before
    let shown = game.floors.filter(floor => floor.underside < top && floor.chimney.top + pillarOver > bottom);
    shown.forEach(floor => {
        let outline = floorOutline(floor);
        pen.beginPath();
        outline.forEach(([s, up]) => pen.lineTo(place(floor, s), screenY(up)));
        pen.closePath();
        pen.fillStyle = earth || "#c49262";
        pen.fill();
        pen.strokeStyle = "#a0703f";
        pen.lineWidth = 2;
        pen.stroke();

        floorFlats(floor).forEach(([from, to, up]) => {
            let x = Math.min(place(floor, from), place(floor, to));
            let across = Math.abs(to - from) * scale;
            pen.fillStyle = "#80be1f";
            pen.fillRect(x, screenY(up), across, grassDepth * scale);
            pen.fillStyle = "#93db24";
            pen.fillRect(x, screenY(up), across, Math.max(2, 0.04 * scale));
        });

        // the gaps, dark holes down into the rock
        floor.gaps.forEach(gap => {
            let x = Math.min(place(floor, gap.from), place(floor, gap.to));
            pen.fillStyle = "#3b2a1a";
            pen.fillRect(x, screenY(gap.ground), (gap.to - gap.from) * scale, (gapDepth + 0.5) * scale);
        });

        // now and then on a flat, a tuft of grass, a rock or a mushroom
        let flats = floorFlats(floor).slice(0, -1);
        let [sFrom, sTo] = [(left - floor.x0) * floor.dir, (right - floor.x0) * floor.dir].sort((a, b) => a - b);
        for(let n = Math.floor((sFrom - 1) / sceneryStep); n * sceneryStep < sTo + 1; n++){
            let chance = scatter(n + floor.index * 1000);
            if(chance > 0.35){ continue; }
            let at = (n + chance) * sceneryStep;
            let flat = flats.find(([from, to]) => at > from + 1.2 && at < to - 1.2);
            if(!flat || floor.gaps.some(gap => at > gap.from - 0.8 && at < gap.to + 0.8)){ continue; }
            let image = chance < 0.1 ? art[scatter(n + 0.5) < 0.75 ? "mushroom-red" : "mushroom-brown"] : chance < 0.22 ? art.grass : art.rock;
            if(!drawn(image)){ continue; }
            let size = (image === art.rock ? 1.2 : image === art.grass ? 1 : 1.3) * scale;
            pen.drawImage(image, place(floor, at) - size / 2, screenY(flat[2]) - size + 0.06 * scale, size, size);
        }

        // a plaque low on each wall, and on the pillar by a chimney
        let plaque = Math.max(plaqueSize * scale, plaqueLeast);
        floor.walls.concat(floor.chimney).forEach(wall => {
            let middle = wall.base + plaqueUp + plaque / scale / 2;
            let x = place(floor, faceAt(wall, middle) + plaqueIn) + floor.dir * plaque / 2;
            drawPlaque(pen, x, screenY(middle), plaque, wall.slant * floor.dir,
                Math.round(wall.top - wall.base) + " m", wall.kg + " kg");
        });

        if(drawn(art.coin)){
            let size = coinSize * scale;
            floor.coins.forEach(coin => {
                if(coin.taken){ return; }
                let bob = Math.sin(Date.now() / 300 + coin.x) * 0.05 * scale;
                pen.drawImage(art.coin, 32, 32, 64, 64, place(floor, coin.x) - size / 2, screenY(coin.y) - size / 2 + bob, size, size);
            });
        }

        // each wasp facing the way it flies - its image faces left
        let beat = Math.floor(Date.now() / 80) % 2 ? art["wasp-2"] : art["wasp-1"];
        if(drawn(beat)){
            let size = waspSize * scale;
            floor.walls.forEach(wall => wall.wasps.forEach(spot => {
                let wasp = waspAt(wall, spot);
                pen.save();
                pen.translate(place(floor, wasp.x), screenY(wasp.y));
                if(wasp.right === floor.dir > 0){ pen.scale(-1, 1); }
                pen.drawImage(beat, 8, 10, 112, 112, -size / 2, -size / 2, size, size);
                pen.restore();
            }));
        }
    });

    let flag = bestFlagAt();
    if(flag){
        let floor = flag.kind === "chimney" ? game.floors[flag.floor.index + 1] : flag.floor;
        let s = (flag.kind === "chimney" ? 0 : flag.topEdge) + flagBack;
        if(floor){ drawFlag(pen, place(floor, s), screenY(floor === flag.floor ? flag.top : floor.base), scale, game.next > game.obstacles.indexOf(flag), floor.dir < 0); }
    }

    let floor = floorNow();
    let feet = screenY(game.y + game.air);
    let runnerX = place(floor, game.x);
    let stung = game.stungAt !== null && game.time - game.stungAt < stingSafe;
    pen.save();
    if(stung && Math.floor(game.time * 10) % 2){ pen.globalAlpha = 0.35; }
    drawFigure(pen, runnerX, feet, runnerHeight * scale, runnerPose());
    pen.restore();

    let wall = ahead();
    let overhead = feet - runnerHeight * scale - 12;
    let near = faceAt(wall, game.y + handRise) - handsAhead - game.x <= warnAhead;
    if(stung && game.time - game.stungAt < 0.6){
        arcadeText(pen, "Ouch!", runnerX, overhead, danger);
    } else if(["climbing", "chimney"].includes(game.state) && game.grip !== "climb"){
        arcadeText(pen, game.grip === "hang" && gaugesFor(wall).some(side => kgOf(side) >= wall.kg + tooMuch) ? "Ease off!" : "Pull!",
            runnerX, overhead, game.grip === "off" ? danger : "#ffd84a");
    } else if(game.state === "running" && near && !gripping(wall)){
        arcadeText(pen, "Pull!", runnerX, overhead, "#ffd84a");
    } else if(game.state === "running" && game.air === 0
              && floor.gaps.some(gap => game.facing * floor.dir > 0 ? gap.from > game.x && gap.from - game.x <= runSpeed : gap.to < game.x && game.x - gap.to <= runSpeed)){
        arcadeText(pen, "Jump!", runnerX, overhead, "#ffd84a");
    }
}

const plaqueSize = 1.3;
const plaqueLeast = 66;
const plaqueUp = 0.6;
const plaqueIn = 0.4;
const plaqueWood = "#ae7640";
const plaqueEdge = "#7d522b";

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

function arcadeText(pen, text, x, y, colour){
    pen.save();
    pen.font = "bold 16px ui-monospace, Menlo, Consolas, 'Roboto Mono', 'DejaVu Sans Mono', monospace";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.lineJoin = "round";
    pen.lineWidth = 4;
    pen.strokeStyle = "#1d2b53";
    pen.strokeText(text.toUpperCase(), x, y);
    pen.fillStyle = colour;
    pen.fillText(text.toUpperCase(), x, y);
    pen.restore();
}

// Where this device's best would be beaten, coins aside: the top of what climbs past it
function bestFlagAt(){
    if(game.best <= 0){ return null; }
    return game.obstacles.find(obstacle => obstacle.pointsAtTop > game.best) ?? null;
}

const flagBack = 0.6;
const flagTall = 1.4;
const flagFlap = 300;

// The pole is down the left of each flag image; on a floor running left it is mirrored
function drawFlag(pen, x, ground, scale, flying, mirrored){
    let image = !flying ? art["flag-down"] : Math.floor(Date.now() / flagFlap) % 2 ? art["flag-2"] : art["flag-1"];
    if(!drawn(image)){ return; }
    let size = flagTall * scale;
    pen.save();
    pen.translate(x, ground);
    if(mirrored){ pen.scale(-1, 1); }
    pen.drawImage(image, -size * 0.07, -size, size, size);
    pen.restore();
}

/* ================= The climber's poses =================
   figure.js's, as in the Tindeq Arcade: back turns it to face left */

const wave = phase => Math.sin(phase * 2 * Math.PI);

function runnerPose(){
    let wall = ahead();
    let floor = floorNow();
    let facing = { "back" : ["climbing", "chimney", "falling"].includes(game.state) ? floor.dir < 0 : game.facing < 0 };
    if(game.state === "chimney"){
        return { ...(game.grip === "climb" ? chimneyPose(game.y / climbStride) : chimneyPose(0)), ...facing };
    }
    if(game.state === "climbing"){
        return { ...(game.grip === "climb" ? climbPose(game.y / climbStride) : hangPose), "lean" : wall.slant, ...facing };
    }
    if(game.cause === "gap" && game.state !== "running"){
        if(game.landed === null){ return { ...jumpPose(), "face" : "worried", ...facing }; }
        if(game.state === "over" || game.fallen < game.landed + lieSeconds){ return { ...hangPose, ...facing }; }
        return { ...climbPose(game.y / climbStride), ...facing };
    }
    if(game.state === "falling" || (game.state === "over" && game.cause)){
        return { ...fallPose(game.fallen), ...facing };
    }
    if(game.state === "running" && game.air > 0){
        return { ...jumpPose(), ...facing };
    }
    if(game.state === "running" && moveWay() !== 0 && game.x > backStop() && game.x < faceAt(wall, game.y + handRise) - handsAhead){
        return { ...runPose(game.x / runStride), ...facing };
    }
    return { ...standPose, ...facing };
}

const standPose = { "armNear" : 8, "armFar" : -8, "legNear" : 0, "legFar" : 0 };

function runPose(phase){
    let swing = wave(phase);
    return { "tilt" : 8, "spread" : 0.8, "bob" : 3 * (1 - Math.abs(swing)), "armNear" : 35 * swing, "armFar" : -35 * swing,
             "legNear" : -40 * swing, "legFar" : 40 * swing };
}

function climbPose(phase){
    let reach = wave(phase);
    return { "spread" : 0.35, "head" : -8, "face" : "talk", "armsBack" : true, "armNear" : -128 - 18 * reach, "armFar" : -128 + 18 * reach,
             "legNear" : -65 + 20 * reach, "legFar" : -65 - 20 * reach };
}

// Bridged across the chimney: hands and a foot on the face ahead, the other foot behind, working up
function chimneyPose(phase){
    let reach = wave(phase);
    return { "spread" : 0.6, "head" : -12, "face" : "talk", "armsBack" : true, "armNear" : -120 - 15 * reach, "armFar" : -140 + 15 * reach,
             "legNear" : -90 + 15 * reach, "legFar" : 70 - 15 * reach };
}

const hangPose = { "spread" : 0.35, "head" : -8, "face" : "worried", "armsBack" : true, "armNear" : 25, "armFar" : -160,
                   "legNear" : -10, "legFar" : 15 };

function jumpPose(){
    return { "tilt" : 5, "armsBack" : true, "armNear" : -150, "armFar" : -130, "legNear" : -60, "legFar" : 25, "face" : "talk" };
}

function fallPose(seconds){
    return { "lean" : -Math.min(90, seconds * 200), "face" : "worried", "armsBack" : true, "armNear" : -170, "armFar" : -150, "legNear" : -30, "legFar" : 20 };
}

/* Each gauge's pull out of gaugeKg, with a mark at what the wall or chimney
   ahead wants of it, if anything, and its band shaded to tooMuch over */
function showForce(){
    let wall = ahead();
    let needed = gaugesFor(wall);
    sides.forEach(side => {
        let kg = Math.max(0, kgOf(side));
        if(devices[side].connected){
            if(["running", "climbing", "chimney"].includes(game.state)){ game.peakKg = Math.max(game.peakKg, kg); }
            keepForce(side, kg);
        }
        let gauge = document.getElementById("force-" + side);
        let need = needed.includes(side) ? wall.kg : null;
        let share = kg => Math.min(100, kg / gaugeKg() * 100);
        let fill = gauge.querySelector(".force-fill");
        fill.style.width = share(kg) + "%";
        fill.classList.toggle("over", need !== null && kg >= need && kg < need + tooMuch);
        fill.classList.toggle("too-much", need !== null && kg >= need + tooMuch);
        let mark = gauge.querySelector(".force-mark");
        let band = gauge.querySelector(".force-band");
        mark.hidden = band.hidden = need === null;
        if(need !== null){
            mark.style.left = share(need) + "%";
            band.style.left = share(need) + "%";
            band.style.width = (share(need + tooMuch) - share(need)) + "%";
            gauge.querySelector(".force-need").innerText = need + " kg";
        }
        gauge.querySelector(".force-text").innerText = kg.toFixed(1) + " kg";
    });
    showDetails();
}

/* ================= The loop ================= */
function frame(){
    let now = Date.now();
    let elapsed = now - lastFrame;
    lastFrame = now;
    while(elapsed > 0){
        let slice = Math.min(stepMs, elapsed);
        update(slice / 1000);
        elapsed -= slice;
    }
    if(!bothConnected()){ showForce(); }
    if(game.state !== "ready"){
        checkScore();
        showTime();
    }
    draw();
    requestAnimationFrame(frame);
}

/* ================= Input =================
   A finger on the left half of the course is the left gauge, on the right half
   the right; two fingers, one each side, are both. The arrow keys likewise. */

const pointers = new Map();   // pointerId to the side it is holding

function holdSides(){
    sides.forEach(side => { held[side] = [...pointers.values()].includes(side) || keysDown.has(side); });
}

const keysDown = new Set();
const keySides = { "ArrowLeft" : "left", "ArrowRight" : "right" };

function bindHolding(){
    let board = canvas();
    board.addEventListener("pointerdown", event => {
        event.preventDefault();
        let box = board.getBoundingClientRect();
        pointers.set(event.pointerId, event.clientX < box.left + box.width / 2 ? "left" : "right");
        holdSides();
    });
    ["pointerup", "pointercancel"].forEach(name => window.addEventListener(name, event => {
        pointers.delete(event.pointerId);
        holdSides();
    }));
    board.addEventListener("contextmenu", event => event.preventDefault());
    document.addEventListener("keydown", event => {
        let side = keySides[event.code];
        if(!side || (event.target.closest && event.target.closest("input, textarea"))){ return; }
        event.preventDefault();
        keysDown.add(side);
        holdSides();
    });
    document.addEventListener("keyup", event => {
        let side = keySides[event.code];
        if(side){
            keysDown.delete(side);
            holdSides();
        }
        if(event.code === "KeyP" || event.code === "Escape"){ togglePause(); }
    });
}

function shareScore(){
    let text = "I scored " + points(currentScore()) + " on Entorns";
    let url = location.origin + "/training/entorns/";
    if(navigator.share){
        navigator.share({ "title" : "Entorns", "text" : text, "url" : url }).catch(() => {});
    } else if(navigator.clipboard){
        navigator.clipboard.writeText(text + " " + url).then(() => toast("Copied, ready to paste"), () => toast("Couldn't copy it", null, false, true));
    }
}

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

/* ================= The Progressors ================= */

function connectGauge(button){
    devices[button.dataset.side].connect();
}

function disconnectGauge(button){
    devices[button.dataset.side].disconnect();
}

function tareGauge(button){
    devices[button.dataset.side].tare();
    toast("Zeroed");
}

const statusWords = { "off" : "Not connected", "connecting" : "Connecting…", "connected" : "Connected" };

function showConnection(){
    sides.forEach(side => {
        let device = devices[side];
        let status = device.supported ? device.status : "off";
        document.getElementById(side + "Status").dataset.status = status;
        document.getElementById(side + "StatusText").innerText = device.supported ? statusWords[status] : "Can't connect in this browser";
        let connect = document.getElementById(side + "Connect");
        connect.hidden = !device.supported || device.connected;
        connect.disabled = status === "connecting";
        document.getElementById(side + "Disconnect").hidden = !device.connected;
        document.getElementById(side + "Tare").hidden = !device.connected;
        let error = document.getElementById(side + "Error");
        error.hidden = device.error === "" || device.connected;
        error.innerText = "Couldn't connect: " + device.error;
    });
    showDetails();
}

// Under the cog: which Progressor, its battery, and what it reads now
function showDetails(){
    sides.forEach(side => {
        let device = devices[side];
        let line = document.getElementById(side + "Detail");
        line.hidden = !device.connected;
        if(line.hidden){ return; }
        line.innerText = joinDetail([device.name, device.batteryMv === null ? "" : "battery " + (device.batteryMv / 1000).toFixed(2) + " V",
            "reading " + Math.max(0, device.kg).toFixed(1) + " kg"]);
    });
}

/* A run that lost a Progressor is a run on the screen. One waiting to start
   takes whichever there is now, and that kind's best. */
function connectionChanged(){
    showConnection();
    if(game === null || game.state === "over"){ return; }
    let input = bothConnected() ? "tindeq" : "tap";
    if(game.state === "ready"){
        game.input = input;
        game.best = bestScore(input);
        showScore();
    } else if(input === "tap"){
        game.input = "tap";
    }
}

document.addEventListener("visibilitychange", () => {
    if(document.visibilityState === "hidden"){
        sides.forEach(side => devices[side].stop());
        if(game && !game.paused){ togglePause(); }
    } else {
        lastFrame = Date.now();
        sides.forEach(side => devices[side].start());
    }
});

/* ================= Settings ================= */

function loadClimber(){
    figureKind = localStorage.getItem(climberKey) === "boy" ? "boy" : "girl";
    document.getElementById("climber-" + figureKind).checked = true;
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
    if(game.state === "ready"){
        newGame();
        game.camera = cameraTarget();
        draw();
    }
    showForce();
}

document.addEventListener("DOMContentLoaded", () => {
    loadMaxPull();
    loadClimber();
    sides.forEach(side => {
        devices[side].onChange = connectionChanged;
        devices[side].onWeight = showForce;
    });
    showConnection();
    bindHolding();
    newGame();
    game.camera = cameraTarget();
    showScore();
    showLives();
    showForce();
    sizeCanvas();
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
