import { test } from "node:test";
import assert from "node:assert/strict";
import { CLUE_PARAMETERS, type ClueParameter, type ClueType } from "../model/clue.js";
import { CLUE_TRAITS } from "./clue-step.js";

/*
 * De tabel `CLUE_TRAITS` van de solver naast de spec en het puzzelformaat. De solver leidt uit
 * de tabel af welke persoon een clue noemt (L-3) en wie een tellende clue meetelt. Hier staat
 * de tabel naast `CLUE_PARAMETERS`: het formaat weet welke clue-typen een `person`, een `room` of een
 * `gender` hebben. Staat een eigenschap aan bij een type zonder die parameter, dan faalt de
 * typecheck al (clue-step.ts); deze tests vangen ook het omgekeerde. Wat de denkstappen met de
 * tabel doen, bewijzen de andere solver-tests.
 */

const TYPES = Object.keys(CLUE_PARAMETERS) as ClueType[];

/** De clue-typen die volgens het puzzelformaat de parameter `parameter` hebben. */
function typesWith(parameter: ClueParameter): ClueType[] {
  return TYPES.filter((type) => (CLUE_PARAMETERS[type] as readonly ClueParameter[]).includes(parameter));
}

test("L-3: CLUE_TRAITS noemt een tweede persoon bij precies C-WITH, C-ALONE-WITH, C-DIR en C-OFFSET: de clue-typen met de parameter person", () => {
  assert.deepEqual(Object.keys(CLUE_TRAITS).sort(), [...TYPES].sort());
  const naming = TYPES.filter((type) => CLUE_TRAITS[type].namesPerson);
  assert.deepEqual([...naming].sort(), ["C-ALONE-WITH", "C-DIR", "C-OFFSET", "C-WITH"]);
  assert.deepEqual(naming, typesWith("person"));
});

test("C-WITH-GENDER: CLUE_TRAITS telt alleen bij C-WITH-GENDER op geslacht: het enige clue-type met de parameter gender", () => {
  const byGender = TYPES.filter((type) => CLUE_TRAITS[type].byGender);
  assert.deepEqual(byGender, ["C-WITH-GENDER"]);
  assert.deepEqual(byGender, typesWith("gender"));
});

test('G-COUNT-ROOM: CLUE_TRAITS telt in de kamer van de clue (counts: "clueRoom") bij precies G-COUNT-ROOM en G-EMPTY-ROOM: de globale clue-typen met de parameter room', () => {
  const inClueRoom = TYPES.filter((type) => CLUE_TRAITS[type].counts === "clueRoom");
  assert.deepEqual([...inClueRoom].sort(), ["G-COUNT-ROOM", "G-EMPTY-ROOM"]);
  // C-ROOM heeft ook een room, maar gaat over de cel van de eigenaar en telt niet.
  assert.deepEqual(inClueRoom, typesWith("room").filter((type) => type.startsWith("G-")));
});
