// The Climb Tracker guide's working copy of the box
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../website/training/common/grade-conversions.js';
import '../website/training/tracker/guide-v2/clicker.js';

const { createClicker, KINDS, VERSION } = globalThis.clickerBox;
const firmware = (file) => fs.readFileSync(new URL('../hardware/clicker/src/' + file, import.meta.url), 'utf8');

function box() {
  let now = 1000;
  const c = createClicker(() => now);
  const wait = (ms) => { now += ms; c.draw(); };
  const tap = () => { c.dial(true); wait(50); c.dial(false); };
  const hold = () => { c.dial(true); wait(750); c.dial(false); };
  const turn = (n) => { for (let i = 0; i < Math.abs(n); i++) c.step(Math.sign(n)); };
  const press = (style) => { c.press(style, true); wait(50); c.press(style, false); wait(600); };
  return { c, wait, tap, hold, turn, press };
}

test('it has the clicker\'s grades and version', () => {
  const systems = [...firmware('grades.h').matchAll(/\{ "([^"]+)",\s*((?:"[^"]*"\s*)+)\}/g)].map(([, name, text]) =>
    ({ name, grades: [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('').split(' ').map((g) => ({ label: g.split('=')[0], key: g.split('=')[1] || g })) }));
  assert.equal(systems.length, 14);
  assert.deepEqual(KINDS.flatMap((kind) => kind.systems), systems);
  assert.equal(VERSION, /FW_VERSION\s+"([^"]+)"/.exec(firmware('main.cpp'))[1]);
});

test('a gym session is logged, undone, finished, charted and re-opened', () => {
  const { c, tap, hold, turn, press } = box();
  tap(); turn(5); press('flash'); tap(); press('fall');
  assert.deepEqual(c.state.marks.map((m) => m.style), ['flash', 'tick', 'fall']);
  hold(); turn(2); tap(); turn(1); tap(); hold();
  assert.deepEqual(c.state.marks.map((m) => m.undone), [false, true, false]);
  hold(); turn(3); tap(); turn(1); tap();
  assert.equal(c.state.view, 'SHARE');
  assert.deepEqual(c.state.shared.marks, [{ style: 'flash', key: 'V4' }, { style: 'fall', key: 'V4' }]);
  tap(); c.draw(); tap(); turn(1); tap();
  assert.equal(c.state.view, 'LADDER');
  assert.equal(c.state.row, 5);
  assert.equal(c.state.marks.length, 2);
});

test('tick and fall together are a dog, but not on a boulder, and nothing logs while locked', () => {
  const { c, wait, tap, hold, turn, press } = box();
  const both = () => { c.press('tick', true); wait(60); c.press('fall', true); wait(60); c.press('tick', false); c.press('fall', false); wait(600); };
  tap(); both();
  assert.deepEqual(c.state.marks.map((m) => m.style), ['tick', 'fall']);
  hold(); tap(); turn(-1); tap(); both(); press('tick');
  assert.deepEqual(c.state.marks.slice(2).map((m) => m.style), ['dog', 'tick']);
  c.lock(true); press('flash'); both(); tap(); turn(3); hold(); c.lock(false);
  assert.equal(c.state.marks.length, 4);
  assert.equal(c.state.row, 0);
});

test('a tabata counts in, stops itself after its reps, and is kept', () => {
  const { c, wait, tap, turn } = box();
  turn(2); tap(); turn(2); tap(); turn(-18); tap(); turn(6); tap();
  tap(); wait(5000 + 59000);
  assert.equal(c.state.view, 'TIMER');
  wait(121000);
  assert.equal(c.state.view, 'SHARE');
  assert.deepEqual(c.state.shared.marks, { work: 60, rest: 60, reps: 2, seconds: 180 });
});

test('it powers off, and a turn of the dial wakes it', () => {
  const { c, wait, hold, tap, turn } = box();
  hold(); turn(4); tap(); wait(1500);
  assert.equal(c.state.off, true);
  tap(); assert.equal(c.state.off, true);
  turn(1); assert.equal(c.state.off, false);
});

test('its ID is typed on the dial, and left empty is the chip\'s own', () => {
  const { c, tap, hold, turn, press } = box();
  hold(); turn(1); tap();
  assert.equal(c.state.screen, 'NAMING');
  turn(3); tap(); turn(-3); tap(); press('flash'); turn(7); tap(); tap(); press('fall'); press('tick');
  assert.equal(c.state.id, 'da7');
  assert.equal(c.state.screen, 'MENU');
  tap(); for (let i = 0; i < 3; i++) press('fall');
  press('tick');
  assert.equal(c.state.id, '3f2a');
});
