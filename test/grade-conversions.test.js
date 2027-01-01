// The master conversions agree with themselves, and what can't read them agrees with them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../website/training/common/grade-conversions.js';
import { clickerGrades, header } from '../hardware/clicker/generateGrades.js';

const { trad, sport, wall, boulder } = globalThis.gradeConversions;
const signed = numerals => numerals.flatMap(each => [each + '-', each, each + '+']);
const letters = numbers => numbers.flatMap(each => ['a', 'b', 'c'].flatMap(letter => [each + letter, each + letter + '+']));
const order = {
    tech: letters([3, 4, 5, 6, 7]),
    uiaa: ['I', 'II', ...signed(['III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'])],
    french: ['2', ...letters([3, 4, 5, 6, 7, 8, 9])],
    yds: [...Array.from({ length: 10 }, (_, i) => '5.' + i), ...[10, 11, 12, 13, 14, 15].flatMap(each => ['a', 'b', 'c', 'd'].map(letter => `5.${each}${letter}`))],
    norwegian: ['2', '3', ...signed(['4', '5', '6', '7', '8', '9', '10'])],
    saxon: ['I', 'II', 'III', 'IV', 'V', 'VI', ...['VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII'].flatMap(each => ['a', 'b', 'c'].map(letter => each + letter))],
    australian: Array.from({ length: 40 }, (_, i) => String(i)),
    brazilian: [...['I', 'II', 'III', 'IV', 'V', 'VI'].flatMap(each => [each, each + 'sup']), ...[7, 8, 9, 10, 11, 12].flatMap(each => ['a', 'b', 'c'].map(letter => each + letter))]
};
const place = (system, name) => {
    const at = order[system].indexOf(name);
    assert.notEqual(at, -1, `${name} is a ${system} grade`);
    return at;
};
const span = (system, range) => [].concat(range).map(name => place(system, name));

for (const [kind, rows] of [['trad', trad], ['sport', sport]]) {
    test(`${kind} names get harder down the table, in every system`, () => {
        for (const system of ['uiaa', 'french', 'yds', 'norwegian', 'saxon', 'australian', 'brazilian']) {
            const places = rows.flatMap(row => (row.names[system] || []).map(name => place(system, name)));
            places.slice(1).forEach((at, i) => assert.ok(kind === 'sport' ? at >= places[i] : at > places[i], `${system}: ${order[system][at]}`));
        }
    });
}

test('trad names are within the ranges shown on Logs', () => {
    for (const row of trad.filter(each => each.ranges)) {
        for (const [system, range] of Object.entries(row.ranges)) {
            const [easiest, hardest = easiest] = span(system, range);
            for (const name of row.names[system]) {
                const at = place(system, name);
                assert.ok(at >= easiest && at <= hardest, `${row.british} as ${name}`);
            }
        }
    }
});

test('a sport grade and a trad one of the same name are within a grade of each other', () => {
    const rungs = trad.filter(row => !row.halfStep);
    const rung = (system, name) => rungs.findIndex(row => (row.names[system] || []).includes(name));
    for (const row of sport) {
        const own = rung('french', row.french);
        if (own === -1) { continue; }   // past E11
        for (const [system, names] of Object.entries(row.names)) {
            for (const name of names) {
                const other = rung(system, name);
                if (other === -1) { continue; }
                // UIAA III to IV- are all a wall's easiest
                assert.ok(Math.abs(other - own) <= (row.french === '4a' ? 2 : 1), `${row.french} as ${system} ${name}`);
            }
        }
    }
});

test('each grade is in once, and a wall\'s stand for ones that are', () => {
    for (const all of [trad.map(row => row.british), sport.map(row => row.french), boulder.map(row => row.v), boulder.flatMap(row => row.font)]) {
        assert.equal(new Set(all).size, all.length);
    }
    Object.values(wall).flat().forEach(grade => assert.ok(sport.some(row => row.french === grade), grade));
});

test('the clicker has the same conversions', () => {
    assert.equal(fs.readFileSync(header, 'utf8').replace(/\r\n/g, '\n'), clickerGrades(), 'run npm run generate-clicker-grades');
});

test('the table on /climbing-grades/ agrees', () => {
    const html = fs.readFileSync(new URL('../website/climbing-grades/content.html', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const cells = [];
    html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1].split('<tr').slice(1).forEach((row, at) => {
        for (const [, attributes, text] of row.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)) {
            const system = { BAS: 'british', UIAA: 'uiaa', N: 'norwegian', FS: 'french', YDS: 'yds' }[(attributes.match(/class="[^"]*?(\w+)"/) || [])[1]];
            const name = text.trim();
            if (!system || name.startsWith('f')) { continue; }   // its simplified French column
            cells.push({ system, name, from: at, to: at + Number((attributes.match(/ rowspan="(\d+)"/) || [])[1] || 1) });
        }
    });
    const rows = trad.filter(row => row.site);
    assert.equal(rows.length, 7);
    for (const row of rows) {
        const own = cells.filter(cell => cell.system === 'british' && cell.name.split(' ')[0] === row.site);
        assert.deepEqual([own[0], own.at(-1)].map(cell => cell.name.split(' ')[1]), [].concat(row.tech), row.site);
        const from = own[0].from, to = own.at(-1).to;
        for (const [system, range] of Object.entries(row.ranges)) {
            const beside = cells.filter(cell => cell.system === system && cell.from < to && cell.to > from).map(cell => cell.name);
            assert.deepEqual([beside[0], beside.at(-1)], [[].concat(range)[0], [].concat(range).at(-1)], `${row.site} ${system}`);
        }
    }
});
