// Tideglass Atlas — make.fun hand-in program.
//
// Copies this repository's game/ and screenshots/ into the output directory
// (MAKEFUN_OUTPUT_DIR outside the grader, /output inside it) and writes
// dossier.json beside them with buildDossier from the kit's library, held to
// the best-maze-game caps. The copy is sorted and timestamp-free, so two runs
// over the same repository write byte-identical output. If the entry is past
// a cap, the refusal is printed in full and the program exits non-zero
// instead of handing in a dossier the gate would refuse.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
} as const;

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

/** Every file under a directory, as sorted POSIX paths relative to it. */
function listFiles(root: string, prefix = ''): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) found.push(...listFiles(root, rel));
    else if (entry.isFile()) found.push(rel);
  }
  return found.sort();
}

/** Copy one tree file by file in sorted order, so the output is stable. */
function copyTree(fromDir: string, toDir: string): number {
  let copied = 0;
  for (const rel of listFiles(fromDir)) {
    const target = join(toDir, rel);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(fromDir, rel), target);
    copied += 1;
  }
  return copied;
}

function handIn(): void {
  for (const required of ['game', 'screenshots']) {
    if (!existsSync(join(repoRoot, required)) || !statSync(join(repoRoot, required)).isDirectory()) {
      throw new Error(`hand-in refused: ${required}/ is missing beside main.ts`);
    }
  }

  mkdirSync(outputDir, { recursive: true });
  // Clear only the paths this program owns, so a rerun cannot leave stale
  // files from an earlier hand-in mixed into the dossier.
  for (const owned of ['game', 'screenshots', 'dossier.json']) {
    rmSync(join(outputDir, owned), { recursive: true, force: true });
  }

  const gameFiles = copyTree(join(repoRoot, 'game'), join(outputDir, 'game'));
  const shotFiles = copyTree(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));

  let dossier: Uint8Array;
  try {
    dossier = buildDossier(outputDir, CAPS);
  } catch (error) {
    if (error instanceof DossierError) {
      console.error('Tideglass Atlas hand-in REFUSED by the dossier caps.');
      console.error(`  reason: ${error.message}`);
      console.error(`  limit:  ${error.limit ?? '(the input itself is at fault)'}`);
      console.error('  caps:   text 163840 B, screenshots 4 x 262144 B, game 993 entries / 50331648 B / 1000 B paths');
      console.error('Fix the entry and run again; nothing was handed in.');
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`Tideglass Atlas handed in to ${outputDir} (best-maze-game caps applied)`);
  console.log(`  game/        ${gameFiles} files`);
  console.log(`  screenshots/ ${shotFiles} files`);
  console.log(`  dossier.json ${dossier.byteLength} bytes`);
}

handIn();
