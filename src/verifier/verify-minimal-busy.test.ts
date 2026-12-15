import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { busyPuzzle } from "./deduce-puzzles-fixture.js";
import { withoutClue } from "./golden-fixtures.js";
import { verifyPuzzle, type VerifyResult } from "./verify.js";

/*
 * V-MINIMAL op busyPuzzle, de drukke 6×6-puzzel uit de snelheidstest van de denkstappen: hoe
 * lang de verifier erover doet, en de kruiscontrole met S-1 dat een overbodige clue weglaten
 * de puzzel uniek laat. De andere tests van V-MINIMAL staan in verify-minimal.test.ts; deze
 * twee staan apart omdat ze samen seconden kosten en de testbestanden naast elkaar draaien.
 */

const BUSY = busyPuzzle();

/** Het oordeel over busyPuzzle, één keer berekend. */
let busyVerdict: VerifyResult | undefined;
function verifiedBusy(): VerifyResult {
  busyVerdict ??= verifyPuzzle(BUSY);
  return busyVerdict;
}

test("ALG: V-MINIMAL is snel genoeg voor een drukke 6×6-puzzel: verifyPuzzle(busyPuzzle) beoordeelt V-MINIMAL en duurt hoogstens 15 seconden", () => {
  // Vijftien clues mogen worden weggelaten: elke verdachte heeft er minstens twee, plus de twee globale.
  const suspects = BUSY.persons.filter((person) => person.role === "suspect");
  assert.ok(suspects.every((person) => person.clues.length >= 2));
  assert.equal(suspects.flatMap((person) => person.clues).length + BUSY.globalClues.length, 15);

  const start = performance.now();
  const result = verifyPuzzle(BUSY);
  const elapsed = performance.now() - start;
  assert.ok(!result.notChecked.includes("V-MINIMAL"));
  assert.ok(elapsed <= 15_000, `verifyPuzzle duurde ${Math.round(elapsed)} ms`);
  busyVerdict = result;
});

test("V-MINIMAL: busyPuzzle: elke overbodige clue weglaten laat de puzzel uniek, met dezelfde oplossing en moordenaar (V-UNIQUE, S-1, §6.2)", () => {
  const full = verifiedBusy();
  assert.equal(full.solutionCount, 1);
  assert.ok(full.failed.includes("V-MINIMAL"));
  assert.ok(full.redundantClues.length > 0, "geen overbodige clue om weg te laten");
  for (const ref of full.redundantClues) {
    const label = JSON.stringify(ref);
    const reduced = withoutClue(BUSY, ref);
    assert.deepEqual(validatePuzzle(reduced), [], label);
    // Als `gemiddeld`: de zoektocht van S-1 hangt niet van de graad af, maar de verifier slaat
    // dan de denkstappen over (S-4), en dus ook V-MINIMAL van de verkleinde puzzel. Dat scheelt
    // ruim twee seconden per clue.
    reduced.difficulty = "gemiddeld";
    const result = verifyPuzzle(reduced);
    assert.equal(result.solutionCount, 1, label);
    assert.deepEqual(result.solution, full.solution, label);
    assert.equal(result.killer, full.killer, label);
  }
});
