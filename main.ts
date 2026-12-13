// Emberline — Tactics of the Ashen Vale
// Entrypoint for the make.fun harness.
//
// The harness runs this file with Node and points MAKEFUN_OUTPUT_DIR at the
// directory it will collect. Our job is small and mechanical:
//   1. mirror the playable game (game/) and its screenshots/ into that
//      output directory, preserving the tree exactly as authored;
//   2. ask the vendored make.fun library to describe what we just copied
//      and drop the resulting dossier.json next to it.
// Everything game-specific lives under game/; nothing here knows about
// heroes, maps, or the Ashen Warlord.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// The entry root is wherever this file sits, regardless of the caller's cwd.
const entryRoot = dirname(fileURLToPath(import.meta.url));

// Where the harness wants the deliverable. The fallback keeps a bare
// `node main.ts` run useful for local checks without env plumbing.
const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? join(entryRoot, 'out'));

// The two trees that make up the hand-in, in copy order.
const payloadTrees = ['game', 'screenshots'] as const;

function stagePayload(): void {
  mkdirSync(outputDir, { recursive: true });
  for (const tree of payloadTrees) {
    const from = join(entryRoot, tree);
    if (!existsSync(from)) {
      throw new Error(`emberline entrypoint: expected ${tree}/ beside main.ts, found nothing at ${from}`);
    }
    // dereference stays off: the entry ships plain files only, and a stray
    // symlink should surface as an error downstream rather than be followed.
    cpSync(from, join(outputDir, tree), { recursive: true, force: true });
  }
}

function writeDossier(): number {
  // Caps mirror the bounty's gate so a local run refuses exactly what the
  // scorer would refuse: 160 KiB of dossier text, at most four screenshots
  // of 256 KiB each, and the platform's file/byte ceilings for game/.
  const dossier = buildDossier(outputDir, {
    text_max_bytes: 163_840,
    screenshots: { max: 4, max_bytes: 262_144 },
    game_max_files: 993,
    game_max_bytes: 50_331_648,
  });
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  return dossier.length;
}

stagePayload();
const dossierBytes = writeDossier();
console.log(`emberline: staged game/ + screenshots/ into ${outputDir}`);
console.log(`emberline: dossier.json written (${dossierBytes} bytes)`);
