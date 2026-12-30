// Builds the clicker into website/firmware/: compact-c6-<version>.bin and compact-c6.json,
// which its Firmware update reads. Commit them and tag to deploy.
//   npm run release-clicker [-- --force]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clickerGrades, header } from './generateGrades.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '../../website/firmware');
const board = 'compact-c6';   // the file every clicker out there asks for, so not to be renamed
const force = process.argv.includes('--force');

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
const jsonFile = path.join(out, `${board}.json`);
const was = fs.existsSync(jsonFile) ? JSON.parse(fs.readFileSync(jsonFile, 'utf8')).version : null;
if (was === version && !force) {
  console.error(`Already ${version}: bump FW_VERSION, or --force to replace it`);
  process.exit(1);
}
execFileSync(findPio(), ['run', '-e', board], { cwd: here, stdio: 'inherit', env: { ...process.env, PYTHONUTF8: '1' } });
const bin = fs.readFileSync(path.join(here, '.pio/build', board, 'firmware.bin'));
const name = `${board}-${version}.bin`;
for (const f of fs.readdirSync(out)) if (f.endsWith('.bin') && f !== name) fs.rmSync(path.join(out, f));
fs.writeFileSync(path.join(out, name), bin);
const sha256 = createHash('sha256').update(bin).digest('hex');
fs.writeFileSync(jsonFile, JSON.stringify({ version, bin: name, size: bin.length, sha256 }, null, 2) + '\n');
console.log(`${name}, ${bin.length} bytes`);
