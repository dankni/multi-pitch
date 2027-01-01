/* The Climb Tracker box in the browser, for the guide: its screen, drawn as the firmware draws
   it, and a working copy of what it does (hardware/clicker/src/main.cpp, whose names are kept
   here). test/clicker-guide.test.js checks its grades against the clicker's own. */
(() => {
const VERSION = '1.9';
const mix = (a, b, t) => a + (b - a) * t;

// =====================================================================
//  The screen: 128 x 64
// =====================================================================

// Adafruit GFX's 5x7 font, characters 32 to 126, a byte a column
const FONT = '000000000000005F00000007000700147F147F14242A7F2A12231308646236495620500008070300001C2241000041221C002A1C7F1C2A08083E080800807030000808080808000060600020100804023E5149453E00427F400072494949462141494D331814127F1027454545393C4A49493141211109073649494936464949291E0000140000004034000000081422411414141414004122140802015909063E415D594E7C1211127C7F494949363E414141227F4141413E7F494949417F090909013E414151737F0808087F00417F41002040413F017F081422417F404040407F021C027F7F0408107F3E4141413E7F090909063E4151215E7F09192946264949493203017F01033F4040403F1F2040201F3F4038403F631408146303047804036159494D43007F4141410204081020004141417F04020102044040404040000307080020545478407F284444383844444428384444287F385454541800087E090218A4A49C787F0804047800447D40002040403D007F1028440000417F40007C047804787C080404783844444438FC1824241818242418FC7C08040408485454542404043F44243C4040207C1C2040201C3C4030403C44281028444C9090907C4464544C440008364100000077000000413608000201020402';
const bits = new Uint8Array(128 * 64);
const o = {
  clear() { bits.fill(0); },
  px(x, y, c = 1) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < 128 && y < 64) bits[y * 128 + x] = c; },
  fill(x, y, w, h, c = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) o.px(x + i, y + j, c); },
  rect(x, y, w, h) { o.fill(x, y, w, 1); o.fill(x, y + h - 1, w, 1); o.fill(x, y, 1, h); o.fill(x + w - 1, y, 1, h); },
  line(x0, y0, x1, y1, c = 1) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) o.px(Math.round(mix(x0, x1, i / n)), Math.round(mix(y0, y1, i / n)), c);
  },
  round(x, y, w, h, r) {
    for (let j = 0; j < h; j++) {
      const d = Math.max(r - j, j - (h - 1 - r), 0), cut = d ? r - Math.round(Math.sqrt(r * r - d * d)) : 0;
      o.fill(x + cut, y + j, w - 2 * cut, 1);
    }
  },
  tri(...p) {
    const ys = [p[1], p[3], p[5]], xs = [p[0], p[2], p[4]];
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
      const at = [];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3, lo = Math.min(ys[i], ys[j]), hi = Math.max(ys[i], ys[j]);
        if (y < lo || y > hi) continue;
        if (lo === hi) at.push(xs[i], xs[j]); else at.push(mix(xs[i], xs[j], (y - ys[i]) / (ys[j] - ys[i])));
      }
      const a = Math.round(Math.min(...at)); o.fill(a, y, Math.round(Math.max(...at)) - a + 1, 1);
    }
  },
  disc(x, y, r) { for (let j = -r; j <= r; j++) { const w = Math.round(Math.sqrt(r * r - j * j)); o.fill(x - w, y + j, 2 * w + 1, 1); } },
  text(s, x, y, size = 1, c = 1) {
    for (const ch of String(s)) {
      const at = (ch.charCodeAt(0) - 32) * 10;
      for (let i = 0; i < 5; i++) {
        const col = parseInt(FONT.substr(at + i * 2, 2), 16);
        for (let j = 0; j < 8; j++) if (col >> j & 1) o.fill(x + i * size, y + j * size, size, size, c);
      }
      x += 6 * size;
    }
  },
  mid(s, y, size = 1, c = 1) { o.text(s, (128 - s.length * 6 * size) >> 1, y, size, c); },
};

function header(left, pct = 82) {
  o.text(left, 0, 0);
  o.fill(123, 0, 1, 9); o.line(123, 0, 125, 2); o.line(125, 2, 121, 6); o.line(121, 2, 125, 6); o.line(125, 6, 123, 8);
  const p = pct + '%', x = 98 - p.length * 6;
  if (left.length * 6 < x - 2) o.text(p, x, 0);
  o.rect(101, 0, 13, 7); o.fill(114, 2, 2, 3); o.fill(102, 1, (pct * 11 + 50) / 100 | 0, 5);
}

// rows are [left, right, struck through]; onValue is the dial being on the picked one's value
function list(head, rows, at, onValue = false) {
  header(head);
  const n = rows.length, from = Math.max(0, Math.min(at - 2, n - 5)), wide = n > 5 ? 124 : 128;
  rows.slice(from, from + 5).forEach(([left, right = '', struck], i) => {
    const y = 13 + i * 10, sel = from + i === at, valueAt = wide - 2 - right.length * 6;
    if (sel) o.fill(0, y, wide, 10);
    o.text(left, 2, y + 1, 1, sel ? 0 : 1);
    if (struck) o.fill(1, y + 4, left.length * 6, 1, sel ? 0 : 1);
    if (sel && onValue) o.fill(valueAt - 2, y + 1, right.length * 6 + 3, 8, 0);
    o.text(right, valueAt, y + 1, 1, sel && !onValue ? 0 : 1);
  });
  if (n > 5) { const size = Math.max(6, 250 / n | 0); o.fill(126, 13 + ((50 - size) * from / (n - 5) | 0), 2, size); }
}

function drawFoot(text, lit) {
  if (lit) o.fill(0, 54, 128, 10);
  o.mid(text.slice(0, 21), 55, 1, lit ? 0 : 1);
}

// sends are by row
function ladder(head, labels, at, sends, foot = '', lit = false) {
  header(head);
  const grade = labels[at], beside = [labels[at - 1] || '', labels[at + 1] || ''], longest = Math.max(beside[0].length, beside[1].length);
  let size = 3, w, left;
  for (;; size--) { w = grade.length * 6 * size + 8 - size; left = (128 - w) >> 1; if (size === 1 || longest * 6 <= left) break; }
  o.round(left, 12, w, 29, 3);
  o.text(grade, left + 4, size === 3 ? 16 : 19, size, 0);
  const small = longest * 12 <= left - 2 ? 2 : 1;
  beside.forEach((b, i) => { if (b) { const wide = b.length * 6 * small - small; o.text(b, (i ? 128 - left : 0) + ((left - wide) >> 1), small === 2 ? 19 : 23, small); } });
  [-1, 0, 1].forEach((i) => {
    const under = sends[at + i] ? 'x' + sends[at + i] : '';
    o.text(under, (i ? i < 0 ? left >> 1 : 128 - (left >> 1) : 64) - under.length * 3, 43);
  });
  if (foot) drawFoot(foot, lit);
}

function drawZ(x, y, size, thick) {
  o.fill(x, y, size, thick); o.fill(x, y + size - thick, size, thick);
  for (let d = 0; d < thick + 1; d++) o.line(x + size - 1 - d, y + thick - 1, x + thick - d, y + size - thick);
}

// ms into the half second a climb is marked for
const MARK_ANIM_MS = 500;
function markAnim(style, ms, label) {
  const t = Math.min(1, ms / 300);
  const thick = (a, b, c, d) => { for (let i = -2; i <= 2; i++) o.line(a, b + i, c, d + i); };
  if (style === 'tick') {
    const a = Math.min(1, t * 3), b = (t - 1 / 3) * 1.5;
    thick(44, 20, 44 + 14 * a, 20 + 14 * a); if (b > 0) thick(58, 34, 58 + 28 * b, 34 - 30 * b);
  } else if (style === 'flash') {
    if ((ms / 100 | 0) % 2 === 0) { o.tri(70, 1, 50, 24, 66, 21); o.tri(60, 19, 76, 16, 54, 41); }
  } else if (style === 'dog') {
    drawZ(36, 21, 21, 4); if (t > 1 / 3) drawZ(61, 10, 16, 3); if (t > 2 / 3) drawZ(81, 2, 11, 2);
  } else { const y = 18 * t | 0; o.fill(60, y, 9, 12); o.tri(53, y + 12, 75, y + 12, 64, y + 22); }
  const big = label.length * 12 <= 128;
  o.mid(label, big ? 47 : 51, big ? 2 : 1);
}

// typing on the dial: what there is so far, and the keys on a wheel
const KEY_SETS = ['abcdefghijklmnopqrstuvwxyz', '0123456789'].map((set, i) => [...set, ['123', 'abc'][i], 'Del', 'OK']);
function keysScreen(head, text, keys, at, caret) {
  header(head);
  o.text(text + (caret ? '_' : ''), 2, 13);
  o.fill(0, 24, 128, 1);
  const w = keys[at].length * 12 + 6, left = 64 - (w >> 1), n = keys.length;
  o.round(left, 31, w, 22, 3);
  o.text(keys[at], left + 4, 35, 2, 0);
  [-1, 1].forEach((side) => {
    let x = side < 0 ? left - 6 : left + w + 6;
    for (let i = 1; i < n; i++) {
      const s = keys[((at + side * i) % n + n) % n], lw = s.length * 6 - 1;
      if (side < 0) x -= lw;
      if (x < 0 || x + lw > 128) break;
      o.text(s, x, 39);
      x += side < 0 ? -6 : lw + 6;
    }
  });
}

function button(s, x, y, sel) { sel ? o.fill(x, y, 42, 18) : o.rect(x, y, 42, 18); o.text(s, x + 21 - s.length * 3, y + 5, 1, sel ? 0 : 1); }
function askScreen(head, s, at) { header(head); o.mid(s, 17); button('No', 14, 34, at === 0); button('Yes', 72, 34, at === 1); }
function askClose(head, at) {
  header(head); o.mid('Finish?', 17);
  ['Close Session', 'Re-open session'].forEach((s, i) => { const y = 30 + i * 17; i === at ? o.fill(14, y, 100, 15) : o.rect(14, y, 100, 15); o.mid(s, y + 4, 1, i === at ? 0 : 1); });
}
function shareScreen(head) {
  header(head);
  ['Tap phone to back', 'for NFC upload, or', 'use Bluetooth'].forEach((s, i) => o.mid(s, 13 + i * 9));
  button('Next', 43, 46, true);
}
function lockedScreen() { o.mid('Locked', 8, 3); o.mid('unlock, via switch', 42); o.mid('on right', 53); }
function bye() { o.mid('Bye', 2, 2); o.disc(53, 35, 11); o.disc(75, 35, 11); o.tri(44, 42, 84, 42, 64, 63); o.fill(53, 35, 23, 8); }

// =====================================================================
//  Grades, from the master conversions as hardware/clicker/generateGrades.js has them
// =====================================================================

function pairs(rows, last = false) {
  const kept = new Map();
  for (const [label, key] of rows) if (last || !kept.has(label)) kept.set(label, key);
  return [...kept].map(([label, key]) => ({ label, key }));
}
const { trad, sport, boulder } = globalThis.gradeConversions;
const same = (labels) => labels.map((label) => ({ label, key: label }));
const routes = trad.filter((row) => !row.halfStep);
const named = (rows, key, id, last) => pairs(rows.flatMap((row) => (row.names[id] || []).map((label) => [label, row[key]])), last);
const BOULDER = 0, SPORT = 1, TRAD = 2;
const KINDS = [
  { name: 'Bouldering', systems: [
    { name: 'Hueco', grades: same(boulder.map((row) => row.v)) },
    { name: 'British', grades: pairs(boulder.map((row) => [row.british, row.v])) },
    { name: 'Font', grades: same(boulder.flatMap((row) => row.font)) } ] },
  { name: 'Sport', systems: [
    { name: 'French', grades: same(sport.map((row) => row.french)) },
    { name: 'YDS', grades: named(sport, 'french', 'yds', true) },
    { name: 'Ewbank', grades: named(sport, 'french', 'australian', true) } ] },
  { name: 'Trad', systems: [
    { name: 'British', grades: same(routes.map((row) => row.british)) },
    ...[['UIAA', 'uiaa'], ['Norwegian', 'norwegian'], ['YDS', 'yds'], ['Ewbank', 'australian'], ['Saxon', 'saxon'], ['French', 'french'], ['Brazilian', 'brazilian']]
      .map(([name, id]) => ({ name, grades: named(routes, 'british', id) })) ] },
];
const gradesOf = (kind, system) => KINDS[kind].systems[system].grades;
// the ladders a session is shared in, in this order
const KEYED = [[BOULDER, 0], [BOULDER, 2], [SPORT, 0], [TRAD, 0]];

// =====================================================================
//  What it does
// =====================================================================

const LONG_PRESS_MS = 700, DOG_MS = 250, COUNT_IN_S = 5, PAST_MAX = 50, OWN_MAX = 999;
const APPS = [{ page: 'boulder', name: 'Gym' }, { page: 'trad', name: 'Outside' }, { page: 'tabata', name: 'Tabata' }, { page: '', name: 'General timer' }];
const GYM = 0, OUTSIDE = 1, TABATA = 2, TIMER = 3, NO_APP = -1;
const GRADE_TYPES = ['None', 'French', 'Hueco', 'British'];
const STYLES = { tick: 'Tick', flash: 'Flash', fall: 'Fall', dog: 'Dog' };
const clampTo = (v, least, most) => Math.max(least, Math.min(most, v));
const clockText = (s) => (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0');
const minutesText = (m) => m < 60 ? m + 'm' : (m / 60 | 0) + 'h ' + m % 60 + 'm';
const pageName = (page) => APPS.find((app) => app.page === page).name;

function createClicker(millis = () => performance.now()) {
  let screen = 'MAIN', menuItems = [], menuPos = 0, changing = false, homePos = 0, homeOpen = false;
  let question = '', confirmPos = 0, pendingApp = GYM, toast = '', toastUntil = 0;
  let localApp = NO_APP, kind = BOULDER, systemOf = [0, 0, 0], pick = [0, 0, 0], marks = [], startAt = 0, id = 0;
  let shared = null, past = [], statsFrom = 0;           // shared: the finished one on show
  let lastDone = '', lastDoneAt = 0, lastDoneLit = 0, animStyle = '', animAt = -1e9;
  let timerApp = NO_APP, run = 'READY', ranMs = 0, goingSince = 0, runStartAt = 0;
  let work = 60, rest = 60, reps = 20, countdownS = 60, gradeType = 0, gradeRow = 0;
  let muted = false, locked = false, offAt = 0, updateAt = 0, testDial = 0, testLast = '-';
  let dialAt = 0, longFired = false, held = '', heldAt = 0;     // dialAt: pressed since, or 0

  const local = () => localApp !== NO_APP;
  const view = () => timerApp !== NO_APP ? 'TIMER' : local() ? 'LADDER' : homeOpen || !shared ? 'HOME' : 'SHARE';
  const grades = () => gradesOf(kind, systemOf[kind]);
  const rowAt = () => clampTo(pick[kind], 0, grades().length - 1);
  const appName = () => APPS[timerApp !== NO_APP ? timerApp : localApp].name;
  const showToast = (text) => { toast = text; toastUntil = millis() + 1200; };
  const gradeOf = (m) => gradesOf(m.kind, m.system)[m.row];
  const markName = (m) => gradeOf(m).label + ' ' + STYLES[m.style];
  function ago(at) {
    const s = Math.max(0, (millis() - at) / 1000 | 0);
    return s < 60 ? s + 'sec ago' : s < 3600 ? (s / 60 | 0) + 'min ago' : Math.min(s / 3600 | 0, 99) + 'hr ago';
  }
  function didLast(what) { lastDone = what; lastDoneAt = millis(); lastDoneLit = millis() + 1200; }

  function tally() {
    const n = {};
    marks.forEach((m) => {
      if (m.kind !== kind || m.undone || m.style === 'fall') return;
      const row = m.system === systemOf[kind] ? m.row : grades().findIndex((g) => g.key === gradeOf(m).key);
      if (row >= 0) n[row] = (n[row] || 0) + 1;
    });
    return n;
  }

  // ---------- A session ----------
  const cleanSlate = () => { marks = []; lastDone = ''; pick = [0, 0, 0]; };
  function finished(page, text, start) {
    shared = { page, marks: text, start, finish: Date.now(), id };
    past = [shared, ...past.filter((p) => p.id !== id)].slice(0, PAST_MAX);
    homeOpen = false;
  }
  function openApp(app) {
    if (app === TIMER || app === TABATA) { timerApp = app; run = 'READY'; openMenu(); return; }
    localApp = app; kind = app === OUTSIDE ? TRAD : BOULDER;
    cleanSlate(); startAt = Date.now(); id = Math.random(); shared = null; screen = 'MAIN';
  }
  function endLocal(keep) {
    const text = keep ? marks.filter((m) => !m.undone).map((m) => ({ style: m.style, key: gradeOf(m).key })) : [], page = APPS[localApp].page;
    localApp = NO_APP;
    if (text.length > 0) finished(page, text, startAt);
    else { homeOpen = true; if (keep) showToast('Nothing logged'); }
    cleanSlate();
  }
  // it runs on from its marks, on the grade last climbed
  function reopen(from) {
    cleanSlate();
    localApp = from.page === 'trad' ? OUTSIDE : GYM;
    from.marks.forEach(({ style, key }) => {
      const on = KEYED.find(([k, system]) => gradesOf(k, system).some((g) => g.key === key));
      marks.push({ kind: on[0], system: on[1], row: gradesOf(...on).findIndex((g) => g.key === key), style, at: millis(), undone: false });
    });
    const latest = marks[marks.length - 1];
    kind = latest.kind; id = from.id; startAt = Date.now() - (from.finish - from.start);
    pick[kind] = Math.max(0, grades().findIndex((g) => g.key === gradeOf(latest).key));
    shared = null; homeOpen = false; screen = 'MAIN';
  }
  function mark(style) {
    if (marks.length >= OWN_MAX) { showToast('Full'); return; }
    marks.push({ kind, system: systemOf[kind], row: rowAt(), style, at: millis(), undone: false });
    didLast(markName(marks[marks.length - 1]));
    animStyle = style; animAt = millis();
  }
  function pickSystem(i) {
    const at = rowAt(), key = grades()[at].key, before = grades().length;
    systemOf[kind] = i;
    const found = grades().findIndex((g) => g.key === key);
    pick[kind] = found >= 0 ? found : at * grades().length / before | 0;
  }

  // ---------- Tabata and the general timer ----------
  const running = () => timerApp !== NO_APP && (run === 'GOING' || run === 'PAUSED');
  const runMs = () => ranMs + (run === 'GOING' ? millis() - goingSince : 0);
  const totalS = () => timerApp === TIMER ? countdownS : reps * (work + rest) - rest;
  function phaseAt(ms) {
    if (ms < 0) return { kind: 'c', left: Math.ceil(-ms / 1000), rep: 0 };
    const s = ms / 1000 | 0;
    if (s >= totalS()) return { kind: 'o', left: 0, rep: reps };
    if (timerApp === TIMER) return { kind: 'w', left: countdownS - s, rep: 0 };
    const into = s % (work + rest), rep = s / (work + rest) | 0;
    return into < work ? { kind: 'w', left: work - into, rep } : { kind: 'r', left: work + rest - into, rep };
  }
  const gradesToPick = () => gradeType === 1 ? gradesOf(SPORT, 0) : gradeType === 2 ? gradesOf(BOULDER, 0) : gradeType === 3 ? gradesOf(TRAD, 0) : [];
  const pickedGrade = () => { const all = gradesToPick(); return all.length ? all[Math.min(gradeRow, all.length - 1)].label : ''; };
  function closeTimer() { timerApp = NO_APP; run = 'READY'; screen = 'MAIN'; homeOpen = true; }
  function pressTimer() {
    if (run === 'GOING') { ranMs = runMs(); run = 'PAUSED'; return; }
    if (run === 'OVER') { run = 'READY'; return; }
    if (run === 'READY') { ranMs = -COUNT_IN_S * 1000; runStartAt = Date.now() + COUNT_IN_S * 1000; }
    goingSince = millis(); run = 'GOING';
  }
  function finishTimer() {
    const ran = Math.min(Math.trunc(runMs() / 1000), totalS()), app = timerApp, cycle = work + rest;
    const done = Math.min(reps, Math.trunc(ran / cycle) + (ran % cycle >= work ? 1 : 0));
    closeTimer();
    if (app !== TABATA) return;
    if (done <= 0) { showToast('Nothing logged'); return; }
    id = Math.random();
    finished('tabata', { work, rest, reps: done, seconds: ran }, runStartAt);
  }
  function changeValue(dir) {
    const stepped = (value, step, least, most) => clampTo(value + dir * step, least, most);
    switch (menuItems[menuPos]) {
      case 'WORK':   work = stepped(work, 5, 5, 300); break;
      case 'REST':   rest = stepped(rest, 5, 0, 300); break;
      case 'REPS':   reps = stepped(reps, 1, 1, 50); break;
      case 'GRADES': gradeType = stepped(gradeType, 1, 0, 3); gradeRow = 0; break;
      case 'GRADE':  gradeRow = stepped(gradeRow, 1, 0, gradesToPick().length - 1); break;
      case 'TIME': {
        const from = dir > 0 ? countdownS : countdownS - 1;
        countdownS = stepped(countdownS, from < 120 ? 5 : from < 600 ? 15 : 60, 5, 5940);
      }
    }
  }

  // ---------- Menus ----------
  function openMenu() {
    if (timerApp !== NO_APP) menuItems = [...(running() ? [] : timerApp === TABATA ? ['WORK', 'REST', 'REPS', 'GRADES', 'GRADE'] : ['TIME']), 'FINISH'];
    else if (local()) menuItems = ['KIND', 'SYSTEM', ...(marks.length ? ['UNDO'] : []), 'FINISH', 'DISCARD'];
    else menuItems = ['TEST', 'ID', 'UPDATE'];
    menuItems.push('MUTE', 'POWER', 'CLOSE');
    menuPos = 0; changing = false; screen = 'MENU';
  }
  function menuLine(item) {
    switch (item) {
      case 'KIND':    return ['Climbing type'];
      case 'SYSTEM':  return ['Grade type'];
      case 'UNDO':    return ['Undo'];
      case 'FINISH':  return [timerApp === NO_APP ? 'Finish session' : 'Finish'];
      case 'DISCARD': return ['Discard session'];
      case 'WORK':    return ['Work', work + 's'];
      case 'REST':    return ['Rest', rest + 's'];
      case 'REPS':    return ['Reps', String(reps)];
      case 'GRADES':  return ['Grade Type', GRADE_TYPES[gradeType]];
      case 'GRADE':   return ['Grade', gradeType > 0 ? pickedGrade() : 'n/a'];
      case 'TIME':    return ['Time', clockText(countdownS)];
      case 'TEST':    return ['Test'];
      case 'ID':      return ['ID', ownId || CHIP_ID];
      case 'UPDATE':  return ['Firmware update', 'v' + VERSION];
      case 'MUTE':    return ['Mute', muted ? 'On' : 'Off'];
      case 'POWER':   return ['Power Off'];
      default:        return ['Close menu'];
    }
  }
  const kindsHere = () => localApp === OUTSIDE ? [BOULDER, TRAD, SPORT] : [SPORT, BOULDER];
  function pastLine(p) {
    const left = pageName(p.page) + ' ' + new Date(p.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).slice(0, 6);
    const right = minutesText(Math.round((p.finish - p.start) / 60000));
    return [left, left.length + right.length > 20 ? '' : right];
  }
  // the list up, or null
  function rows() {
    switch (screen) {
      case 'MENU':    return menuItems.map(menuLine);
      case 'KINDS':   return kindsHere().map((k) => [KINDS[k].name, k === kind ? '*' : '']);
      case 'SYSTEMS': return KINDS[kind].systems.map(({ name }, i) => [name, i === systemOf[kind] ? '*' : '']);
      case 'HISTORY': return [...marks.slice().reverse().map((m) => [markName(m), ago(m.at), m.undone]), ['Close menu']];
      case 'PAST':    return [...past.map(pastLine), ['Close menu']];
      default:        return null;
    }
  }
  const homeRows = () => [...APPS.map((app) => [app.name]), ...(past.length ? [['Reopen session']] : [])];
  function closeMenus() { changing = false; screen = 'MAIN'; }
  function ask(what) { question = what; confirmPos = 0; screen = 'ASK'; }
  function answered(yes) {
    screen = 'MAIN';
    if (question === 'CLEAR') {
      if (yes && shared.page !== 'tabata') reopen(shared);
      else { shared = null; homeOpen = true; }
    }
    else if (!yes) return;
    else if (question === 'REPLACE') openApp(pendingApp);
    else if (question === 'DISCARD') endLocal(false);
    else if (timerApp !== NO_APP) finishTimer();
    else endLocal(true);
  }
  function pickItem() {
    const item = menuItems[menuPos];
    switch (item) {
      case 'KIND':    menuPos = kindsHere().indexOf(kind); screen = 'KINDS'; break;
      case 'SYSTEM':  menuPos = systemOf[kind]; screen = 'SYSTEMS'; break;
      case 'UNDO':    menuPos = 0; screen = 'HISTORY'; break;
      case 'FINISH':  if (timerApp !== NO_APP && !running()) closeTimer(); else ask('FINISH'); break;
      case 'DISCARD': ask('DISCARD'); break;
      case 'WORK': case 'REST': case 'REPS': case 'GRADES': case 'TIME': changing = !changing; break;
      case 'GRADE':   if (gradeType > 0) changing = !changing; break;
      case 'ID':      idTyped = ownId; keySet = keyPos = 0; screen = 'NAMING'; break;
      case 'UPDATE':  screen = 'UPDATE'; updateAt = millis(); break;
      case 'MUTE':    muted = !muted; break;
      case 'POWER':   screen = 'MAIN'; offAt = millis(); break;
      case 'TEST':    screen = 'TEST'; testDial = 0; testLast = '-'; break;
      default:        screen = 'MAIN';
    }
  }

  // ---------- The ID, typed ----------
  const CHIP_ID = '3f2a';
  let ownId = '', idTyped = '', keySet = 0, keyPos = 0;
  function nextSet(stay) { keySet = 1 - keySet; keyPos = stay ? KEY_SETS[keySet].length - 3 : 0; }
  function keysDone() { ownId = idTyped; screen = 'MENU'; }
  function keyPress() {
    const key = KEY_SETS[keySet][keyPos];
    if (key === 'OK') keysDone();
    else if (key === 'Del') idTyped = idTyped.slice(0, -1);
    else if (key.length > 1) nextSet(true);
    else if (idTyped.length < 12) idTyped += key;
  }

  // ---------- Input ----------
  const canDog = () => screen === 'MAIN' && view() === 'LADDER' && kind !== BOULDER;
  function markHeld() { if (held) { const style = held; held = ''; mark(style); } }

  function step(dir) {
    if (offAt) { if (millis() - offAt > 1000) offAt = 0; return; }        // the turn that wakes it
    if (locked || dialAt) return;
    markHeld();
    const now = rows();
    if (screen === 'MAIN') {
      if (view() === 'LADDER') pick[kind] = clampTo(rowAt() + dir, 0, grades().length - 1);
      else if (view() === 'HOME') homePos = (homePos + dir + homeRows().length) % homeRows().length;
    }
    else if (screen === 'NAMING') keyPos = (keyPos + dir + KEY_SETS[keySet].length) % KEY_SETS[keySet].length;
    else if (screen === 'STATS') statsFrom += dir;
    else if (screen === 'MENU' && changing) changeValue(dir);
    else if (now) menuPos = (menuPos + dir + now.length) % now.length;
    else if (screen === 'TEST') { testDial += dir; testLast = dir > 0 ? 'Dial right' : 'Dial left'; }
    else if (screen === 'ASK') confirmPos = 1 - confirmPos;
  }
  function shortPress() {
    switch (screen) {
      case 'MAIN':
        if (view() === 'LADDER') mark('tick');
        else if (view() === 'TIMER') pressTimer();
        else if (view() === 'SHARE') { screen = 'STATS'; statsFrom = 0; }
        else if (homePos >= APPS.length) { menuPos = 0; screen = 'PAST'; }
        else if (shared && homePos !== TIMER) { pendingApp = homePos; ask('REPLACE'); }
        else openApp(homePos);
        break;
      case 'STATS':   ask('CLEAR'); break;
      case 'UPDATE':  if (millis() - updateAt > 1800) screen = 'MAIN'; break;
      case 'NAMING':  keyPress(); break;
      case 'MENU':    pickItem(); break;
      case 'KINDS':   kind = kindsHere()[menuPos]; screen = 'MAIN'; break;
      case 'SYSTEMS': pickSystem(menuPos); screen = 'MAIN'; break;
      case 'HISTORY': {
        if (menuPos >= marks.length) { screen = 'MAIN'; break; }
        const m = marks[marks.length - 1 - menuPos];
        m.undone = !m.undone;
        didLast(gradeOf(m).label + (m.undone ? ' Undo' : ' Redo'));
        break;
      }
      case 'PAST':
        screen = 'MAIN';
        if (menuPos >= past.length) break;
        homePos = 0;
        if (past[menuPos].page === 'tabata') { shared = past[menuPos]; homeOpen = false; }
        else reopen(past[menuPos]);
        break;
      case 'ASK':     answered(confirmPos === 1); break;
      case 'TEST':    testLast = 'Dial push'; break;
    }
  }
  function dial(down) {
    if (locked || offAt) { dialAt = 0; return; }
    if (down) { markHeld(); dialAt = millis() || 1; longFired = false; }
    else { if (dialAt && !longFired) shortPress(); dialAt = 0; }
  }
  // tick, flash or fall: down, then let go
  function press(style, down) {
    if (!down) { if (held === style) markHeld(); return; }
    if (locked || offAt) return;
    if (screen === 'TEST') testLast = STYLES[style];
    else if (screen === 'NAMING') { if (style === 'tick') keysDone(); else if (style === 'flash') nextSet(false); else idTyped = idTyped.slice(0, -1); }
    else if (style !== 'flash' && canDog()) {
      if (!held) { held = style; heldAt = millis(); }
      else if (held !== style) { held = ''; mark('dog'); }
    }
    else if (style === 'tick') shortPress();
    else {
      markHeld();
      if (screen !== 'MAIN') closeMenus();
      else if (view() === 'LADDER') mark(style);
    }
  }
  function lock(on) {
    if (on === locked) return;
    markHeld();
    locked = on; dialAt = 0;
    if (screen !== 'TEST') closeMenus();
  }
  function poll() {
    if (dialAt && !longFired && millis() - dialAt >= LONG_PRESS_MS) { longFired = true; if (screen === 'MAIN') openMenu(); else closeMenus(); }
    if (held && millis() - heldAt > DOG_MS) markHeld();
    if (run === 'GOING' && phaseAt(runMs()).kind === 'o') {
      if (timerApp === TABATA) finishTimer(); else { ranMs = totalS() * 1000; run = 'OVER'; }
    }
  }
  // something on it is moving, so it needs drawing again
  const busy = () => Boolean(dialAt || held) || run === 'GOING' || screen === 'NAMING' || millis() - animAt < MARK_ANIM_MS + 50 || millis() < Math.max(toastUntil, lastDoneLit) + 50
    || offAt > 0 && millis() - offAt < 1050 || screen === 'UPDATE' && millis() - updateAt < 1850;

  // ---------- Drawing ----------
  function drawTimer() {
    header(appName());
    const tabata = timerApp === TABATA, grade = tabata ? pickedGrade() : '';
    if (run === 'READY') {
      o.round(22, 17, 84, 28, 4); o.mid('Start', 24, 2, 0);
      drawFoot(tabata ? `${reps} x ${work}s/${rest}s${grade && ' ' + grade}` : clockText(countdownS));
      return;
    }
    const p = phaseAt(runMs()), lit = p.kind === 'w' && tabata && run === 'GOING';
    if (lit) o.fill(0, 10, 128, 43);
    o.mid(run === 'PAUSED' ? 'Paused' : { o: 'Done', c: 'Ready', r: 'Rest', w: tabata ? 'Work' : '' }[p.kind], 12, 1, lit ? 0 : 1);
    const left = tabata || p.kind === 'c' ? String(p.left) : clockText(p.left);
    o.mid(left, 22, left.length > 5 ? 3 : 4, lit ? 0 : 1);
    if (tabata && p.kind !== 'o') drawFoot(`Rep ${Math.min(p.rep + (p.kind === 'r' ? 2 : 1), reps)} of ${reps}${grade && '  ' + grade}`);
  }
  // sends by grade, every grade from the easiest to the hardest climbed
  function gradeColumns() {
    const cols = [];
    KEYED.forEach(([k, system]) => {
      const all = gradesOf(k, system).map(({ key }) => ({ key, sends: 0, flashes: 0, dogs: 0, any: false }));
      shared.marks.forEach(({ style, key }) => {
        const c = all.find((each) => each.key === key);
        if (!c) return;
        c.any = true;
        if (style !== 'fall') c.sends++;
        if (style === 'flash') c.flashes++;
        if (style === 'dog') c.dogs++;
      });
      const first = all.findIndex((c) => c.any);
      if (first >= 0) cols.push(...all.slice(first, all.length - all.slice().reverse().findIndex((c) => c.any)));
    });
    return cols;
  }
  function drawStats() {
    if (shared.page === 'tabata') {
      header('Tabata');
      const t = shared.marks;
      [['Time', clockText(t.seconds)], ['Reps', String(t.reps)], ['Work', t.work + 's'], ['Rest', t.rest + 's']].forEach(([left, right], i) => {
        o.text(left, 2, 11 + i * 9); o.text(right, 126 - right.length * 6, 11 + i * 9);
      });
      button('Next', 43, 46, true);
      return;
    }
    header(pageName(shared.page) + ' ' + minutesText(Math.round((shared.finish - shared.start) / 60000)));
    const cols = gradeColumns(), fit = Math.min(cols.length, 7), top = 20, base = 54;
    statsFrom = clampTo(statsFrom, 0, cols.length - fit);
    const w = Math.min(24, 128 / fit | 0), left = (128 - w * fit) >> 1, most = Math.max(1, ...cols.map((c) => c.sends));
    o.fill(0, base, 128, 1);
    cols.slice(statsFrom, statsFrom + fit).forEach((c, i) => {
      const x = left + i * w, bw = w - 4, [h, fh, dh] = [c.sends, c.flashes, c.dogs].map((n) => n * (base - top) / most | 0);
      if (fh > 0) o.rect(x + 2, base - fh, bw, fh);
      if (h - dh > fh) o.fill(x + 2, base - h + dh, bw, h - dh - fh);
      for (let y = base - h; y < base - h + dh; y++) for (let j = y % 2; j < bw; j += 2) o.px(x + 2 + j, y);
      const n = String(c.sends), label = c.key.length * 6 > w && c.key[0] === 'f' ? c.key.slice(1) : c.key;
      if (c.sends) o.text(n, x + (w >> 1) - n.length * 3, base - h - 9);
      o.text(label, x + (w >> 1) - label.length * 3, 57);
    });
    if (statsFrom > 0) o.tri(0, 36, 3, 33, 3, 39);
    if (statsFrom + fit < cols.length) o.tri(127, 36, 124, 33, 124, 39);
  }
  function drawScreen() {
    const now = millis(), up = rows();
    if (screen === 'TEST') {
      header('Test');
      ['Dial  ' + testDial, 'Last  ' + testLast, 'Lock  ' + (locked ? 'on' : 'off'), 'NFC   ok', 'Batt  4.02 V  82%'].forEach((s, i) => o.text(s, 0, 14 + i * 8));
    }
    else if (locked) lockedScreen();
    else if (up) list({ MENU: 'Menu', KINDS: 'Climbing type', SYSTEMS: 'Grade type', HISTORY: 'Undo', PAST: 'Reopen session' }[screen], up, menuPos, changing);
    else if (screen === 'STATS') drawStats();
    else if (screen === 'NAMING') keysScreen('ID', idTyped, KEY_SETS[keySet], keyPos, (now / 500 | 0) % 2);
    else if (screen === 'UPDATE') {
      header('Firmware update');
      if (now - updateAt < 1800) o.mid('Checking', 28); else { o.mid('Up to date', 24); button('OK', 43, 46, true); }
    }
    else if (screen === 'ASK') {
      if (question === 'CLEAR') askClose(pageName(shared.page), confirmPos);
      else askScreen(question === 'REPLACE' ? pageName(shared.page) : appName(),
        { FINISH: timerApp === TABATA ? 'Finish Tabata?' : timerApp === TIMER ? 'Finish timer?' : 'Finish session?', DISCARD: 'Discard session?', REPLACE: 'Replace last session?' }[question], confirmPos);
    }
    else if (view() === 'TIMER') drawTimer();
    else if (view() === 'LADDER') {
      if (now - animAt < MARK_ANIM_MS) markAnim(animStyle, now - animAt, lastDone);
      else ladder(appName(), grades().map((g) => g.label), rowAt(), tally(), now < toastUntil ? toast : lastDone && lastDone + ' ' + ago(lastDoneAt), now < Math.max(toastUntil, lastDoneLit));
    }
    else if (view() === 'SHARE') shareScreen('Saved');
    else list(now < toastUntil ? toast : 'Menu', homeRows(), homePos);
  }
  function draw() {
    poll();
    if (!offAt) drawScreen();
    else if (millis() - offAt < 1000) bye();
  }

  return { step, dial, press, lock, draw, busy, get locked() { return locked; }, get state() { return { screen, id: ownId || CHIP_ID, view: view(), kind, row: rowAt(), marks, past, shared, off: offAt > 0 }; },
    // turned, not pressed after all
    dialCancel() { dialAt = 0; } };
}

globalThis.clickerBox = { VERSION, bits, o, header, list, ladder, markAnim, askScreen, shareScreen, lockedScreen, bye, gradesOf, KINDS, createClicker };
})();
