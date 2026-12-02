// Builds src/data/gen6.json by running tools/extract-data.lua through the Lua
// interpreter that ships with the reference implementation. The extractor has to
// run with cwd = OwenThing/ because it dofile()s the original data relative to
// that directory.
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const luaDir = path.join(root, 'OwenThing');
const luaExe = path.join(luaDir, process.platform === 'win32' ? 'lua54.exe' : 'lua54');
const extractor = path.join(root, 'tools', 'extract-data.lua');
const outFile = path.join(root, 'src', 'data', 'gen6.json');

mkdirSync(path.dirname(outFile), { recursive: true });

const result = spawnSync(luaExe, [extractor], { cwd: luaDir, stdio: 'inherit' });

if (result.error) {
  console.error(`Could not run ${luaExe}: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(`extract-data.lua exited with ${result.status}`);
  process.exit(result.status ?? 1);
}

const kb = (statSync(outFile).size / 1024).toFixed(0);
console.log(`src/data/gen6.json is ${kb} KB`);
