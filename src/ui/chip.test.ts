import { test } from "node:test";
import assert from "node:assert/strict";
import { CHIP_CSS } from "./chip-css.js";
import { chipLabels, renderChip } from "./chip.js";
import { DOSSIER_CSS } from "./dossier-css.js";

/*
 * De pion van een persoon (spec §9.3, UI-CHIP). De voorbeelden komen uit de spec en uit de
 * stories (#65 en #174). Hoe een pion eruitziet op het bord, meet e2e/pionnen.spec.ts.
 */

/** Een portret (UI-PORTRAIT) dat aan zijn tekst te herkennen is. */
const FACE = '<svg class="portrait"></svg>';

/** De HTML van een pion met dit portret. */
const pawn = (attributes: string, letters: string): string => `<span ${attributes}><span class="chip-face">${FACE}</span><span class="chip-badge">${letters}</span></span>`;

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

test("UI-CHIP: de pion toont het portret en een badge met het beginstuk, en heeft de volledige naam als toegankelijke naam (UI-PORTRAIT)", () => {
  assert.equal(renderChip({ name: "Lotte", role: "suspect" }, "Lo", FACE), pawn('class="chip" style="--chip-chars:2" role="img" aria-label="Lotte"', "Lo"));
});

test("UI-CHIP: alleen de pion van het slachtoffer heeft de slachtofferkleur, dezelfde als de lijst om het portret in het dossier (UI-PORTRAIT)", () => {
  assert.equal(renderChip({ name: "Eva", role: "victim" }, "E", FACE), pawn('class="chip chip-victim" style="--chip-chars:1" role="img" aria-label="Eva"', "E"));
  const background = (selector: string): string => {
    const match = new RegExp(`(?:^|\\})\\s*\\${selector}\\s*\\{[^}]*background-color:([^;}]+)`).exec(CHIP_CSS);
    assert.ok(match, `CHIP_CSS geeft ${selector} geen achtergrondkleur`);
    return (match[1] ?? "").trim();
  };
  assert.notEqual(background(".chip-victim"), background(".chip"));
  assert.equal(background(".chip-victim"), /\.portrait-frame-victim\{border:\d+px solid ([^;}]+)/.exec(DOSSIER_CSS)?.[1]);
  // De badge heeft de kleur van de rand.
  assert.equal(background(".chip-badge"), "inherit");
});

test("UI-CHIP: de pion weet hoeveel tekens het beginstuk heeft, ook bij een teken buiten het basisvlak", () => {
  assert.match(renderChip({ name: "Marieke", role: "suspect" }, "Mar", FACE), / style="--chip-chars:3" /);
  assert.match(renderChip({ name: "𝔸da", role: "suspect" }, "𝔸", FACE), / style="--chip-chars:1" /);
});

test("UI-CHIP: de pion is rond", () => {
  assert.match(CHIP_CSS, /(?:^|\})\s*\.chip\s*\{[^}]*border-radius:(?:50%|999px)/);
});

test("ALG: de naam en het beginstuk worden ge-escapet", () => {
  const html = renderChip({ name: `<b>"Bas"</b>`, role: "suspect" }, "<", FACE);
  assert.equal(html, pawn('class="chip" style="--chip-chars:1" role="img" aria-label="&lt;b&gt;&quot;Bas&quot;&lt;/b&gt;"', "&lt;"));
});

// ---------------------------------------------------------------------------
// Aanvulling van de tester (story F2b, #65)
// ---------------------------------------------------------------------------

test("UI-CHIP: een naam die het begin is van twee andere namen krijgt de hele naam niet, maar het kortste eigen beginstuk", () => {
  // "Bas" is een beginstuk van "Bast" en "Bastiaan": de hele naam, want geen korter beginstuk is eigen.
  // "Bast" is een beginstuk van "Bastiaan": ook de hele naam. "Bastiaan" heeft "Basti".
  assert.deepEqual(chipLabels(["Bas", "Bast", "Bastiaan"]), ["Bas", "Bast", "Basti"]);
});

// Alle 40 namen uit de namenlijst (R-NAME-2) in één set, met de uitkomst met de hand nagerekend
// uit de definitie van UI-CHIP: het kortste beginstuk dat van geen andere naam in de set het begin is.
const ALL_NAMES_LABELS: Array<[name: string, label: string]> = [
  ["Ben", "Be"], ["Bas", "Ba"], ["Daan", "D"], ["Sem", "Se"], ["Lucas", "Lu"], ["Milan", "Mi"], ["Thijs", "Th"],
  ["Ruben", "Ru"], ["Jeroen", "Je"], ["Tim", "Ti"], ["Lars", "La"], ["Bram", "Br"], ["Koen", "Ko"], ["Joost", "Jo"],
  ["Pieter", "Pi"], ["Wouter", "W"], ["Henk", "H"], ["Kees", "Ke"], ["Frank", "Fr"], ["Victor", "V"],
  ["Anna", "A"], ["Eva", "Ev"], ["Emma", "Em"], ["Julia", "Ju"], ["Sophie", "So"], ["Lotte", "Lo"], ["Sanne", "Sa"],
  ["Fleur", "Fl"], ["Iris", "Ir"], ["Noor", "N"], ["Lisa", "Li"], ["Femke", "Fe"], ["Marieke", "Mar"], ["Ingrid", "In"],
  ["Petra", "Pe"], ["Esther", "Es"], ["Karin", "Ka"], ["Maud", "Mau"], ["Tess", "Te"], ["Roos", "Ro"],
];

test("UI-CHIP: de fiches van alle 40 namen uit de namenlijst, samen in één set", () => {
  assert.equal(ALL_NAMES_LABELS.length, 40);
  const labels = chipLabels(ALL_NAMES_LABELS.map(([name]) => name));
  assert.deepEqual(
    labels,
    ALL_NAMES_LABELS.map(([, label]) => label),
  );
  assert.equal(new Set(labels).size, 40);
});

/** Een vaste, kleine pseudo-willekeurige reeks (mulberry32): elke falende run is te herhalen. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("UI-CHIP: voor 300 vaste willekeurige groepen van 2 tot en met 8 namen uit de lijst gelden alle eisen van UI-CHIP", () => {
  const pool = ALL_NAMES_LABELS.map(([name]) => name);
  const random = seededRandom(65);
  for (let round = 0; round < 300; round++) {
    const size = 2 + Math.floor(random() * 7);
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j] as string, shuffled[i] as string];
    }
    const names = shuffled.slice(0, size);
    const labels = chipLabels(names);
    assert.equal(labels.length, names.length);
    names.forEach((name, index) => {
      const label = labels[index] ?? "";
      const others = names.filter((_, otherIndex) => otherIndex !== index);
      // Een beginstuk, minstens één teken.
      assert.ok(label.length >= 1 && name.startsWith(label), `${name} -> ${label} in ${names.join(",")}`);
      // Geen beginstuk van een andere naam, tenzij het de hele naam is en er geen korter eigen beginstuk bestaat.
      const taken = (prefix: string): boolean => others.some((other) => other.startsWith(prefix));
      if (label !== name) assert.ok(!taken(label), `${label} is ook het begin van een andere naam in ${names.join(",")}`);
      // Het kortste: elk korter beginstuk is wel van een andere naam.
      for (let length = 1; length < label.length; length++) {
        assert.ok(taken(name.slice(0, length)), `${name} -> ${label} is niet het kortste in ${names.join(",")}`);
      }
    });
    assert.equal(new Set(labels).size, labels.length, `fiches verschillen niet: ${labels.join(",")}`);
    // De volgorde van de invoer maakt voor een naam niets uit.
    const reversed = chipLabels([...names].reverse()).reverse();
    assert.deepEqual(reversed, labels);
  }
});

test("ALG: chipLabels geeft voor een lege lijst een lege lijst", () => {
  assert.deepEqual(chipLabels([]), []);
});
