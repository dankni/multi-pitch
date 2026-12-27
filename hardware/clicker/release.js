// Builds the clicker for each board into website/firmware/: <board>-<version>.bin and <board>.json,
// which the clicker's Firmware update reads. Commit them and tag to deploy.
//   npm run release-clicker [-- <board>...] [-- --force]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clickerGrades, header } from './generateGrades.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '../../website/firmware');
const allBoards = ['compact-c6', 'compact', 'clicker'];

const args = process.argv.slice(2);
const force = args.includes('--force');
const boards = args.filter(a => !a.startsWith('--'));
for (const b of boards) if (!allBoards.includes(b)) throw new Error(`No board ${b}: ${allBoards.join(', ')}`);

const source = fs.readFileSync(path.join(here, 'src/main.cpp'), 'utf8');
const version = source.match(/#define FW_VERSION\s+"([\d.]+)"/)?.[1];
if (!version) throw new Error('No FW_VERSION in src/main.cpp');

fs.writeFileSync(header, clickerGrades());

// pio is only on the PATH from PlatformIO's own terminal
function findPio() {
  const penv = path.join(os.homedir(), '.platformio/penv', process.platform === 'win32' ? 'Scripts/pio.exe' : 'bin/pio');
  return fs.existsSync(penv) ? penv : 'pio';
}

fs.mkdirSync(out, { recursive: true });
for (const board of boards.length ? boards : allBoards) {
  const jsonFile = path.join(out, `${board}.json`);
  const was = fs.existsSync(jsonFile) ? JSON.parse(fs.readFileSync(jsonFile, 'utf8')).version : null;
  if (was === version && !force) {
    console.error(`${board} is already ${version}: bump FW_VERSION, or --force to replace it`);
    process.exitCode = 1;
    continue;
  }
  execFileSync(findPio(), ['run', '-e', board], { cwd: here, stdio: 'inherit', env: { ...process.env, PYTHONUTF8: '1' } });
  const bin = fs.readFileSync(path.join(here, '.pio/build', board, 'firmware.bin'));
  const name = `${board}-${version}.bin`;
  // the board's older ones; "compact-" alone never matches compact-c6's
  for (const f of fs.readdirSync(out)) {
    if (new RegExp(`^${board}-\\d[\\d.]*\\.bin$`).test(f) && f !== name) fs.rmSync(path.join(out, f));
  }
  fs.writeFileSync(path.join(out, name), bin);
  const sha256 = createHash('sha256').update(bin).digest('hex');
  fs.writeFileSync(jsonFile, JSON.stringify({ version, bin: name, size: bin.length, sha256 }, null, 2) + '\n');
  console.log(`${board} ${version}: ${name}, ${bin.length} bytes`);
}
