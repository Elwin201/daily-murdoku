import { test } from "node:test";
import assert from "node:assert/strict";
import { CHIP_CSS } from "./chip-css.js";
import { chipLabels, renderChip } from "./chip.js";

/*
 * Het fiche van een persoon (spec §9.3, UI-CHIP). De voorbeelden komen uit de spec en uit de
 * story (#65).
 */

const LABEL_CASES: Array<[names: string[], labels: string[]]> = [
  // De drie voorbeelden van UI-CHIP: Marieke, Maud en Milan; Lotte en Lucas; een enige beginletter.
  [
    ["Marieke", "Maud", "Milan", "Ben", "Eva", "Tess"],
    ["Mar", "Mau", "Mi", "B", "E", "T"],
  ],
  [
    ["Henk", "Julia", "Lotte", "Lucas", "Pieter", "Sophie"],
    ["H", "J", "Lo", "Lu", "P", "S"],
  ],
  [
    ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"],
    ["E", "F", "J", "K", "R", "T"],
  ],
  // "Bas" is een beginstuk van "Bastiaan": er is geen beginstuk dat alleen van Bas is, dus de hele naam.
  [
    ["Bas", "Bastiaan", "Eva", "Tess"],
    ["Bas", "Bast", "E", "T"],
  ],
];

for (const [names, labels] of LABEL_CASES) {
  test(`UI-CHIP: de fiches van ${names.join(", ")} zijn ${labels.join(", ")}`, () => {
    assert.deepEqual(chipLabels(names), labels);
  });
}

test("UI-CHIP: het fiche heeft minstens één letter, ook bij één persoon", () => {
  assert.deepEqual(chipLabels(["Eva"]), ["E"]);
});

test("UI-CHIP: beginstukken zijn hoofdlettergevoelig, net als de namen zelf (besluit V11)", () => {
  assert.deepEqual(chipLabels(["Bas", "bas"]), ["B", "b"]);
});

test("UI-CHIP: alle fiches in een puzzel verschillen", () => {
  const names = ["Sanne", "Sem", "Sophie", "Koen", "Kees", "Karin"];
  const labels = chipLabels(names);
  assert.deepEqual(labels, ["Sa", "Se", "So", "Ko", "Ke", "Ka"]);
  assert.equal(new Set(labels).size, names.length);
});

test("ALG: een beginstuk breekt een teken buiten het basisvlak niet doormidden", () => {
  // "𝔸" en "𝔹" zijn elk twee UTF-16-code-eenheden met dezelfde eerste helft.
  assert.deepEqual(chipLabels(["𝔸da", "𝔹en"]), ["𝔸", "𝔹"]);
});

test("ALG: chipLabels wijzigt zijn invoer niet", () => {
  const names = Object.freeze(["Lotte", "Lucas"]);
  assert.deepEqual(chipLabels(names), ["Lo", "Lu"]);
  assert.deepEqual(names, ["Lotte", "Lucas"]);
});

test("UI-CHIP: het fiche toont het beginstuk en heeft de volledige naam als toegankelijke naam", () => {
  assert.equal(
    renderChip({ name: "Lotte", role: "suspect" }, "Lo"),
    '<span class="chip" style="--chip-chars:2" role="img" aria-label="Lotte">Lo</span>',
  );
});

test("UI-CHIP: alleen het fiche van het slachtoffer heeft de slachtofferkleur", () => {
  assert.equal(
    renderChip({ name: "Eva", role: "victim" }, "E"),
    '<span class="chip chip-victim" style="--chip-chars:1" role="img" aria-label="Eva">E</span>',
  );
  const background = (selector: string): string => {
    const match = new RegExp(`(?:^|\\})\\s*\\${selector}\\s*\\{[^}]*background-color:([^;}]+)`).exec(CHIP_CSS);
    assert.ok(match, `CHIP_CSS geeft ${selector} geen achtergrondkleur`);
    return (match[1] ?? "").trim();
  };
  assert.notEqual(background(".chip-victim"), background(".chip"));
});

test("UI-CHIP: het fiche weet hoeveel tekens het beginstuk heeft, ook bij een teken buiten het basisvlak", () => {
  assert.match(renderChip({ name: "Marieke", role: "suspect" }, "Mar"), / style="--chip-chars:3" /);
  assert.match(renderChip({ name: "𝔸da", role: "suspect" }, "𝔸"), / style="--chip-chars:1" /);
});

test("UI-CHIP: het fiche is rond", () => {
  assert.match(CHIP_CSS, /(?:^|\})\s*\.chip\s*\{[^}]*border-radius:(?:50%|999px)/);
});

test("ALG: de naam en het beginstuk worden ge-escapet", () => {
  const html = renderChip({ name: `<b>"Bas"</b>`, role: "suspect" }, "<");
  assert.equal(html, '<span class="chip" style="--chip-chars:1" role="img" aria-label="&lt;b&gt;&quot;Bas&quot;&lt;/b&gt;">&lt;</span>');
});
