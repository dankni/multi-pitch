// Max Pull's rough guide (website/training/maxpull/benchmark/calc.js), a classic browser script run in a vm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const calc = {};
vm.runInNewContext(fs.readFileSync(new URL('../website/training/maxpull/benchmark/calc.js', import.meta.url), 'utf8'), calc);

test("the rough guide's expected % follows its line, no + grades", () => {
    assert.deepEqual([...calc.guideGrades], ['5c', '6a', '6b', '6c', '7a', '7b', '7c', '8a', '8b', '8c']);
    assert.deepEqual([...calc.guideGrades.map(calc.guideExpected)], [48, 51, 58, 64, 71, 78, 84, 91, 97, 104]);
});

test('the rough guide takes the stronger hand', () => {
    assert.deepEqual({ ...calc.guideStronger(51.7, 50.7, 74) }, { score: 69.9, kg: 51.7 });
    assert.deepEqual({ ...calc.guideStronger(undefined, 40, 80) }, { score: 50, kg: 40 });
    assert.equal(calc.guideStronger(50, 50, undefined), null);
    assert.equal(calc.guideStronger(undefined, undefined, 70), null);
});


