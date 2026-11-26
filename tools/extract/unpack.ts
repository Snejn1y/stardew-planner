import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONTENT_DIR, GAME_DIR, SMAPI_URL, TOOLS_DIR, XNBHACK_URL, XNBHACK_VERSION } from './config';

const EXE = 'StardewXnbHack.exe';

async function download(url: string, file: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: ${res.status} ${url}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

function unzip(zip: string, dir: string): void {
  // Expand-Archive ships with Windows PowerShell; paths go through env to avoid quoting issues.
  const r = spawnSync('powershell', ['-NoProfile', '-Command', 'Expand-Archive -LiteralPath $env:ZIP_FILE -DestinationPath $env:ZIP_DIR -Force'], {
    stdio: 'inherit',
    env: { ...process.env, ZIP_FILE: zip, ZIP_DIR: dir },
  });
  if (r.status !== 0) throw new Error(`failed to extract ${zip}`);
}

function findFile(dir: string, name: string): string | undefined {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { const f = findFile(p, name); if (f) return f; }
    else if (e.name === name) return p;
  }
}

async function fetchXnbHack(): Promise<string> {
  const dir = resolve(TOOLS_DIR, `xnbhack-${XNBHACK_VERSION}`);
  const exe = join(dir, EXE);
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  await download(XNBHACK_URL, join(dir, 'release.zip'));
  unzip(join(dir, 'release.zip'), dir);
  const found = findFile(dir, EXE);
  if (!found) throw new Error(`${EXE} not found in release zip`);
  cpSync(found, exe);
  return exe;
}

/** StardewXnbHack needs SMAPI's toolkit DLLs beside the game; returns the folder holding them. */
async function fetchSmapiLibs(): Promise<string> {
  const dir = resolve(TOOLS_DIR, 'smapi');
  const libs = join(dir, 'dat', 'smapi-internal');
  if (existsSync(libs)) return libs;
  mkdirSync(dir, { recursive: true });
  await download(SMAPI_URL, join(dir, 'installer.zip'));
  unzip(join(dir, 'installer.zip'), join(dir, 'installer'));
  const dat = findFile(join(dir, 'installer'), 'install.dat'); // first match is a per-OS zip; all hold the same DLLs
  if (!dat) throw new Error('install.dat not found in SMAPI installer');
  cpSync(dat, join(dir, 'install.zip'));
  unzip(join(dir, 'install.zip'), join(dir, 'dat'));
  return libs;
}

function countFiles(dir: string): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? countFiles(join(dir, e.name)) : 1), 0);
}

/**
 * StardewXnbHack draws a progress bar and ends with a press-any-key prompt, so it needs a real console:
 * run it in its own minimized window, wait until output stops growing, then kill it.
 */
async function runInConsole(exe: string, out: string): Promise<void> {
  spawnSync('cmd', ['/c', 'start', '/min', '', exe], { cwd: GAME_DIR, stdio: 'ignore' });
  const started = Date.now();
  let last = -1;
  let stableSince = Date.now();
  while (Date.now() - started < 15 * 60_000) {
    await new Promise((r) => setTimeout(r, 2000));
    const n = countFiles(out);
    if (n !== last) { last = n; stableSince = Date.now(); continue; }
    const done = existsSync(join(out, 'Data', 'Objects.json')) && existsSync(join(out, 'Maps', 'Farm.tmx'));
    if (done && Date.now() - stableSince > 20_000) break;
  }
  spawnSync('taskkill', ['/F', '/IM', EXE], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1000)); // let Windows release file handles
  if (!existsSync(join(out, 'Data', 'Objects.json')) || !existsSync(join(out, 'Maps', 'Farm.tmx'))) {
    throw new Error('StardewXnbHack did not produce the expected output');
  }
}

/** Unpack game content into CONTENT_DIR. Temporary files placed in the game folder are always removed. */
export async function unpack(): Promise<void> {
  const exe = await fetchXnbHack();
  const libs = await fetchSmapiLibs();
  const out = join(GAME_DIR, 'Content (unpacked)');
  if (existsSync(out)) throw new Error(`${out} already exists; refusing to touch it`);
  const before = new Set(readdirSync(GAME_DIR));
  try {
    cpSync(exe, join(GAME_DIR, EXE));
    for (const f of readdirSync(libs)) {
      if (f.endsWith('.dll') && !before.has(f)) cpSync(join(libs, f), join(GAME_DIR, f));
    }
    await runInConsole(join(GAME_DIR, EXE), out);
    rmSync(CONTENT_DIR, { recursive: true, force: true });
    mkdirSync(resolve(CONTENT_DIR, '..'), { recursive: true });
    cpSync(out, CONTENT_DIR, { recursive: true });
  } finally {
    for (const f of readdirSync(GAME_DIR)) {
      if (!before.has(f)) rmSync(join(GAME_DIR, f), { recursive: true, force: true });
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  unpack().catch((e) => { console.error(e); process.exit(1); });
}
