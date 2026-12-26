import { mkdirSync, writeFileSync } from "node:fs";
import { serializePuzzle } from "../model/puzzle.js";
import { serializeSolution } from "../model/solution.js";
import { generate } from "./generate.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS, snapshotName } from "./snapshot-seeds.js";

/*
 * Schrijft de puzzelsnapshots (spec §7, Determinisme) opnieuw naar src/fixtures/snapshots/:
 * `npm run build && node dist/publish/write-snapshots.js`. Alleen nodig na een bewuste
 * wijziging van de generator; zie de README in die map.
 *
 * `tsc` kopieert de snapshots niet naar `dist/`, dus het pad loopt vanuit `dist/publish/`
 * terug naar `src/`.
 */
const SNAPSHOT_DIR = new URL("../../src/fixtures/snapshots/", import.meta.url);

mkdirSync(SNAPSHOT_DIR, { recursive: true });
for (const [seed, difficulty] of [
  ...SNAPSHOT_SEEDS.map((easy) => [easy, "makkelijk"] as const),
  ...MEDIUM_SNAPSHOT_SEEDS.map((medium) => [medium, "gemiddeld"] as const),
]) {
  const { puzzle, solution, attempt } = generate(seed, difficulty);
  const name = snapshotName(seed);
  writeFileSync(new URL(`${name}.puzzle.json`, SNAPSHOT_DIR), `${serializePuzzle(puzzle)}\n`);
  writeFileSync(new URL(`${name}.solution.json`, SNAPSHOT_DIR), `${serializeSolution(solution)}\n`);
  console.log(`${seed}: ${name}.puzzle.json en ${name}.solution.json geschreven (poging ${attempt})`);
}
