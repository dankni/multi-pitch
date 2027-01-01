// The clicker's grades, src/grades.h, from the site's master conversions
//   npm run generate-clicker-grades
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import '../../website/training/common/grade-conversions.js';

const { trad, sport, boulder } = globalThis.gradeConversions;
export const header = fileURLToPath(new URL('src/grades.h', import.meta.url));

// [label, key] pairs, each label once: `last` keeps the harder of two with the same
function pairs(rows, last = false) {
  const kept = new Map();
  for (const [label, key] of rows) if (last || !kept.has(label)) kept.set(label, key);
  return [...kept].map(([label, key]) => label === key ? label : `${label}=${key}`);
}

function system(name, grades) {
  const lines = [''];
  for (const grade of grades) {
    if ((lines.at(-1) + grade).length > 110) lines.push('');
    lines[lines.length - 1] += grade + ' ';
  }
  const text = lines.map((line, i) => `"${i === lines.length - 1 ? line.trimEnd() : line}"`).join('\n    ');
  return `  { "${name}",\n    ${text} },`;
}

export function clickerGrades() {
  const routes = trad.filter(row => !row.halfStep);
  const named = (rows, key, id, last) => pairs(rows.flatMap(row => (row.names[id] || []).map(label => [label, row[key]])), last);
  // a system's place in its list is what the clicker remembers, so add new ones at the end
  const kinds = {
    BOULDER_SYSTEMS: [
      ['Hueco', boulder.map(row => row.v)],
      ['British', pairs(boulder.map(row => [row.british, row.v]))],
      ['Font', boulder.flatMap(row => row.font)],
    ],
    SPORT_SYSTEMS: [
      ['French', sport.map(row => row.french)],
      ['YDS', named(sport, 'french', 'yds', true)],
      ['Ewbank', named(sport, 'french', 'australian', true)],
    ],
    TRAD_SYSTEMS: [
      ['British', routes.map(row => row.british)],
      ...[['UIAA', 'uiaa'], ['Norwegian', 'norwegian'], ['YDS', 'yds'], ['Ewbank', 'australian'], ['Saxon', 'saxon'], ['French', 'french'], ['Brazilian', 'brazilian']]
        .map(([name, id]) => [name, named(routes, 'british', id)]),
    ],
  };
  return `// Generated from website/training/common/grade-conversions.js by npm run generate-clicker-grades: don't edit
#pragma once

struct System { const char* name; const char* grades; };

${Object.entries(kinds).map(([name, systems]) => `const System ${name}[] = {\n${systems.map(each => system(...each)).join('\n')}\n};`).join('\n')}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(header, clickerGrades());
  console.log(header + ' saved!');
}
