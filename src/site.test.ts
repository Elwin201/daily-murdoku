import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import { parsePuzzle, type Puzzle } from "./model/puzzle.js";
import { parseSolution, type Solution } from "./model/solution.js";
import { RULES_LINK_TEXT, RULES_PAGE_PATH, renderRulesPage } from "./rules-page.js";
import { PAGE_CSS, PREVIEW_CSS, renderMediumPage, renderPage, renderPreviewStartPage, renderPuzzlePage, testPuzzlePath } from "./site.js";
import { BOARD_CSS } from "./ui/board-css.js";
import { renderBoard } from "./ui/board.js";
import { CHIP_CSS } from "./ui/chip-css.js";
import { ClueSentenceError } from "./ui/clue-sentence.js";
import { renderNoScriptScreen } from "./ui/daily-screen.js";
import { DOSSIER_CSS } from "./ui/dossier-css.js";
import { renderDossier } from "./ui/dossier.js";
import { SANS_FONT, SERIF_FONT, fontFaceCss } from "./ui/fonts.js";
import { BASE_CSS, INK, LINK, PAPER } from "./ui/style.js";

/** De namen van alle golden fixtures in de map, zodat een nieuwe fixture vanzelf meedoet. `tsc` kopieert geen JSON naar dist/. */
const GOLDEN_NAMES: readonly string[] = readdirSync(new URL("../src/fixtures/golden/", import.meta.url))
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();
// Vindt de test de map niet goed, dan zou elke lus hieronder leeg en dus groen zijn.
assert.ok(GOLDEN_NAMES.includes("landhuis-6x6"), `geen golden fixtures gevonden: ${JSON.stringify(GOLDEN_NAMES)}`);

/** Een golden fixture. `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ terug naar src/. */
function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

/** De oplossing van een golden fixture. */
function goldenSolution(name: string): Solution {
  const parsed = parseSolution(readFileSync(new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url), "utf8"));
  assert.ok(parsed.ok, `de oplossing van ${name} is niet in te lezen`);
  return parsed.value;
}

/** De tekst in het ene `<script type="application/json">` met dit id, of `undefined` als het er niet is. */
function jsonData(html: string, id: string): string | undefined {
  const matches = [...html.matchAll(new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`, "g"))];
  assert.ok(matches.length <= 1, `meer dan één script met id ${id}`);
  return matches[0]?.[1];
}

const SOLUTION_BUTTON = '<button type="button" class="show-solution">Toon oplossing (alleen preview)</button>';
const ENTRY_SCRIPT = '<script type="module" src="../js/ui/play.js"></script>';

/** De tekst van het ene element met deze class; faalt als het er niet precies één keer is. */
function textOf(html: string, className: string): string {
  const matches = [...html.matchAll(new RegExp(`<(\\w+) class="${className}"[^>]*>([^<]*)</\\1>`, "g"))];
  assert.equal(matches.length, 1, `verwacht precies één element met class ${className}`);
  return matches[0]?.[2] ?? "";
}

/** De links in de kop van de startpagina, als [href, tekst]: de graadkiezer (UI-LEVEL) en de spelregels (UI-RULES). */
const HEADER_LINKS: Array<[href: string, text: string]> = [
  ["./", "Makkelijk"],
  ["gemiddeld/", "Gemiddeld"],
  ["spelregels/", "Spelregels"],
];

/** De links van een pagina, als [href, tekst]. */
function links(html: string): Array<[href: string, text: string]> {
  return [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[1] ?? "", match[2] ?? ""]);
}

const DAILY_ENTRY_SCRIPT = '<script type="module" src="js/ui/daily.js"></script>';

/** De tekst van de elementen met deze tag, in volgorde. */
function texts(html: string, tag: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g"))].map((match) => match[1] ?? "");
}

test('UI-DAILY: zonder JavaScript toont de startpagina "Zet JavaScript aan om de puzzel te spelen." en geen bord of dossier; kop (h1) en documenttitel zijn "Daily Murdoku", zonder aparte regel met de sitenaam', () => {
  for (const html of [renderPage(), renderPreviewStartPage(["feest-6x6"])]) {
    assert.deepEqual(texts(html, "title"), ["Daily Murdoku"]);
    assert.deepEqual(texts(html, "h1"), ["Daily Murdoku"]);
    assert.deepEqual(texts(html, "noscript"), ['<p class="daily-note">Zet JavaScript aan om de puzzel te spelen.</p>']);
    assert.ok(html.includes(`<div class="daily-screen">\n${renderNoScriptScreen()}\n    </div>`), "het scherm zonder JavaScript staat niet in div.daily-screen");
    assert.doesNotMatch(html, /class="site-name"|class="board|class="dossier|<button|Er is nog geen puzzel/);
  }
});

test("UI-DAILY: de startpagina laadt de browsercode van de startpagina als module, één keer, na de puzzels van de dag, en niet die van een testpuzzel (G-4)", () => {
  const daily = [{ date: "2026-12-21", puzzle: golden("landhuis-6x6") }];
  for (const html of [renderPage(daily), renderPreviewStartPage(["feest-6x6"], [], daily), renderPage()]) {
    assert.equal(html.split(DAILY_ENTRY_SCRIPT).length - 1, 1);
    assert.equal(html.match(/<script\b(?![^>]*type="application\/json")/g)?.length, 1, "precies één script dat geen gegevens is");
    assert.ok(!html.includes("play.js"));
    const data = html.indexOf('id="daily-puzzles"');
    if (html !== renderPage()) assert.ok(data > 0 && data < html.indexOf(DAILY_ENTRY_SCRIPT), "de gegevens staan niet vóór het entrypunt");
  }
});

test("UI-DAILY: de startpagina heeft de stijl van het speelscherm, zodat de browser er bord en dossier van de puzzel van vandaag op kan tekenen", () => {
  for (const html of [renderPage(), renderPreviewStartPage(["feest-6x6"])]) {
    for (const css of [PAGE_CSS, BOARD_CSS, CHIP_CSS, DOSSIER_CSS]) assert.ok(html.includes(css), "een deel van de stijl ontbreekt");
    assert.ok(!html.includes(PREVIEW_CSS), "de stijl van de knoppen van de preview hoort niet op de startpagina");
  }
});

test("UI-INDEX: de startpagina van een productiebuild heeft geen lijst met testpuzzels en geen link naar testpuzzels/, alleen de graadkiezer (UI-LEVEL) en de link naar de spelregels (UI-RULES)", () => {
  assert.deepEqual(links(renderPage()), HEADER_LINKS);
  assert.doesNotMatch(renderPage(), /<ul|<li|testpuzzel/i);
});

test("UI-INDEX: de startpagina van een preview-build toont een link per testpuzzel, in de gegeven volgorde, met de titel als linktekst", () => {
  const html = renderPreviewStartPage(["atelier-6x6", "feest-6x6", "tuinhuis-4x4"]);
  assert.deepEqual(links(html), [
    ...HEADER_LINKS,
    ["testpuzzels/atelier-6x6.html", "atelier-6x6"],
    ["testpuzzels/feest-6x6.html", "feest-6x6"],
    ["testpuzzels/tuinhuis-4x4.html", "tuinhuis-4x4"],
  ]);
  // Elke link is een punt van één lijst.
  assert.equal(html.match(/<ul/g)?.length, 1);
  assert.equal(html.match(/<li>/g)?.length, 3);
  assert.match(html, /<title>Daily Murdoku<\/title>/);
});

test("UI-INDEX: de startpagina van een preview-build is de startpagina van productie met de lijst erbij, onder het speelscherm", () => {
  const daily = [{ date: "2026-12-21", puzzle: golden("landhuis-6x6") }];
  const preview = renderPreviewStartPage(["feest-6x6"], [], daily);
  const production = renderPage(daily);
  const list = /\n( {4}<section class="test-puzzles"[\s\S]*?<\/section>\n)/.exec(preview)?.[1] ?? assert.fail("geen lijst");
  assert.equal(preview.replace(list, ""), production);
  // De lijst staat na het speelscherm (div.daily-screen) en vóór de gegevens en de browsercode.
  assert.ok(preview.indexOf(list) > preview.indexOf('<div class="daily-screen">'));
  assert.ok(preview.indexOf(list) > preview.indexOf("    </div>\n"));
  assert.ok(preview.indexOf(list) < preview.indexOf('id="daily-puzzles"'));
});

test("ALG: een titel met tekens die in HTML of in een URL iets betekenen, staat veilig in de linktekst en in het adres", () => {
  const title = `a&b <c> "d" #1?x=y z%`;
  const html = renderPreviewStartPage([title]);
  assert.deepEqual(links(html), [
    ...HEADER_LINKS,
    ["testpuzzels/a%26b%20%3Cc%3E%20%22d%22%20%231%3Fx%3Dy%20z%25.html", "a&amp;b &lt;c&gt; &quot;d&quot; #1?x=y z%"],
  ]);
  // Het adres wijst, gedecodeerd, naar het bestand van de pagina.
  assert.equal(decodeURIComponent(links(html)[3]?.[0] ?? ""), testPuzzlePath(title));
});

// --- UI-INDEX: gegenereerde testpuzzels in de lijst (besluiten V58, V59 en V60) ----------

/** De punten van de lijst met testpuzzels, zonder de punten van een lijst daarbinnen, als tekst zonder tags. */
function listItems(html: string): string[] {
  const list = /<ul>\n([\s\S]*)<\/ul>/.exec(html)?.[1] ?? "";
  return list
    .split(/^ {10}<li>/m)
    .slice(1)
    .map((item) => item.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
}

test("UI-INDEX: de gegenereerde testpuzzels staan na de golden fixtures, in de gegeven volgorde, met de testseed als linktekst en het gegeven pad als adres", () => {
  const html = renderPreviewStartPage(
    ["atelier-6x6", "tuinhuis-4x4"],
    [
      { seed: "snapshot:2", path: "testpuzzels/snapshot-2.html", rejected: [] },
      { seed: "preview:10", path: "testpuzzels/preview-10.html", rejected: [] },
      { seed: "preview:1", path: "testpuzzels/preview-1.html", rejected: [] },
    ],
  );
  assert.deepEqual(links(html), [
    ...HEADER_LINKS,
    ["testpuzzels/atelier-6x6.html", "atelier-6x6"],
    ["testpuzzels/tuinhuis-4x4.html", "tuinhuis-4x4"],
    ["testpuzzels/snapshot-2.html", "snapshot:2"],
    ["testpuzzels/preview-10.html", "preview:10"],
    ["testpuzzels/preview-1.html", "preview:1"],
  ]);
  // Eén lijst, met een punt per testpuzzel.
  assert.equal(html.match(/<ul/g)?.length, 1);
  assert.deepEqual(listItems(html), ["atelier-6x6", "tuinhuis-4x4", "snapshot:2", "preview:10", "preview:1"]);
  assert.doesNotMatch(html, /Geen puzzel/);
});

test("UI-INDEX: zonder gegenereerde testpuzzels is de startpagina van een preview-build de pagina met alleen de golden fixtures", () => {
  assert.equal(renderPreviewStartPage(["feest-6x6"], []), renderPreviewStartPage(["feest-6x6"]));
});

test('UI-INDEX: een testseed zonder goedgekeurde puzzel staat in de lijst met de seed, "Geen puzzel" en per poging de regel-ID\'s van de afkeuring, of bij een poging zonder puzzel de reden van de generator; hij heeft geen link (G-3, besluiten V54 en V60)', () => {
  const html = renderPreviewStartPage(
    ["feest-6x6"],
    [
      { seed: "preview:2", path: "testpuzzels/preview-2.html", rejected: [] },
      {
        seed: "preview:3",
        path: undefined,
        rejected: [
          {
            seed: "preview:3",
            candidate: true,
            reasons: [
              { rule: "V-UNIQUE", message: "de verifier keurt deze eis af" },
              { rule: "V-MINIMAL", message: "de verifier heeft deze eis niet beoordeeld" },
              { rule: "S-3", message: "de deductie-solver vindt een andere oplossing dan de verifier" },
            ],
          },
          { seed: "preview:3:1", candidate: false, reasons: [{ rule: "G-3", message: "D-3: met de kandidaatclues is geen puzzel gevonden" }] },
          { seed: "preview:3:2", candidate: true, reasons: [{ rule: "R-NAME-2", message: "de naam Zork staat niet in de namenlijst" }] },
        ],
      },
      { seed: "preview:4", path: "testpuzzels/preview-4.html", rejected: [] },
    ],
  );
  // De andere testpuzzels staan er gewoon; de seed zonder puzzel heeft geen link.
  assert.deepEqual(links(html), [
    ...HEADER_LINKS,
    ["testpuzzels/feest-6x6.html", "feest-6x6"],
    ["testpuzzels/preview-2.html", "preview:2"],
    ["testpuzzels/preview-4.html", "preview:4"],
  ]);
  assert.deepEqual(listItems(html), [
    "feest-6x6",
    "preview:2",
    "preview:3: Geen puzzel V-UNIQUE, V-MINIMAL, S-3 D-3: met de kandidaatclues is geen puzzel gevonden R-NAME-2",
    "preview:4",
  ]);
  // De pogingen staan genummerd, in volgorde: één punt per poging.
  const attempts = /<ol>([\s\S]*?)<\/ol>/.exec(html)?.[1] ?? "";
  assert.deepEqual(
    [...attempts.matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1]),
    ["V-UNIQUE, V-MINIMAL, S-3", "D-3: met de kandidaatclues is geen puzzel gevonden", "R-NAME-2"],
  );
  assert.equal(html.match(/<ol>/g)?.length, 1);
  assert.equal(html.match(/Geen puzzel/g)?.length, 1);
  // De toelichting van een poging met een puzzel staat er niet: alleen de regel-ID's.
  assert.doesNotMatch(html, /de verifier keurt|namenlijst/);
});

test("UI-INDEX: een regel-ID dat een poging meer dan eens noemt, staat één keer bij die poging, op de plaats van de eerste keer", () => {
  const html = renderPreviewStartPage(
    [],
    [
      {
        seed: "preview:5",
        path: undefined,
        rejected: [
          {
            seed: "preview:5",
            candidate: true,
            reasons: [
              { rule: "R-NAME-2", message: "eerste naam" },
              { rule: "V-UNIQUE", message: "afgekeurd" },
              { rule: "R-NAME-2", message: "tweede naam" },
            ],
          },
        ],
      },
    ],
  );
  assert.deepEqual(listItems(html), ["preview:5: Geen puzzel R-NAME-2, V-UNIQUE"]);
});

test("ALG: een seed, een pad en een reden met tekens die in HTML of in een URL iets betekenen, staan veilig in de lijst", () => {
  const html = renderPreviewStartPage(
    [],
    [
      { seed: `a&b <c>`, path: "testpuzzels/a&b <c>.html", rejected: [] },
      { seed: `"x" <y>`, path: undefined, rejected: [{ seed: `"x" <y>`, candidate: false, reasons: [{ rule: "G-3", message: `<script>alert("x")</script> & meer` }] }] },
    ],
  );
  assert.deepEqual(links(html), [...HEADER_LINKS, ["testpuzzels/a%26b%20%3Cc%3E.html", "a&amp;b &lt;c&gt;"]]);
  assert.ok(html.includes("&quot;x&quot; &lt;y&gt;: Geen puzzel"));
  assert.ok(html.includes("<li>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; meer</li>"));
  assert.ok(!html.includes("<script>"));
});

test("UI-PREVIEW: de pagina van een testpuzzel staat in testpuzzels/, onder de titel", () => {
  assert.equal(testPuzzlePath("feest-6x6"), "testpuzzels/feest-6x6.html");
});

for (const [name, size] of [["tuinhuis-4x4", "4 × 4"], ["feest-6x6", "6 × 6"]] as const) {
  test(`UI-HEAD: de kop van ${name} toont de titel "${name}", de graad "Makkelijk" en de rastergrootte "${size}"`, () => {
    const html = renderPuzzlePage(name, golden(name));
    const header = /<header[^>]*>([\s\S]*?)<\/header>/.exec(html)?.[1] ?? "";
    assert.equal(textOf(header, "puzzle-title"), name);
    assert.equal(textOf(header, "puzzle-difficulty"), "Makkelijk");
    assert.equal(textOf(header, "puzzle-size"), size);
    assert.match(header, /<h1 class="puzzle-title">/);
  });
}

for (const [difficulty, text] of [["makkelijk", "Makkelijk"], ["gemiddeld", "Gemiddeld"], ["moeilijk", "Moeilijk"]] as const) {
  test(`UI-HEAD: een testpuzzel met difficulty "${difficulty}" toont de graad "${text}" (D-1)`, () => {
    const html = renderPuzzlePage("een-naam", { ...golden("feest-6x6"), difficulty });
    assert.equal(textOf(html, "puzzle-difficulty"), text);
    assert.equal(textOf(html, "puzzle-title"), "een-naam");
    assert.equal(textOf(html, "puzzle-size"), "6 × 6");
  });
}

for (const difficulty of [undefined, null, "", "easy", "Makkelijk", "toString", 2]) {
  test(`V-DIFFICULTY: voor een puzzel met difficulty ${JSON.stringify(difficulty) ?? "undefined"} komt er geen pagina: de kop toont nooit een lege of verzonnen graad (UI-HEAD)`, () => {
    const puzzle = { ...golden("feest-6x6"), difficulty } as unknown as Puzzle;
    assert.throws(() => renderPuzzlePage("kapot", puzzle), /V-DIFFICULTY/);
  });
}

test("UI-HEAD: de titel van de pagina in de browser noemt de titel van de puzzel, en de titel is veilig voor HTML", () => {
  const html = renderPuzzlePage(`<b>"x" & y</b>`, golden("tuinhuis-4x4"));
  assert.match(html, /<title>&lt;b&gt;&quot;x&quot; &amp; y&lt;\/b&gt; · Daily Murdoku<\/title>/);
  assert.equal(textOf(html, "puzzle-title"), "&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;");
  assert.ok(!html.includes("<b>"));
});

for (const name of GOLDEN_NAMES) {
  test(`UI-BOARD: de pagina van ${name} bevat de plattegrond en het dossier van de puzzel, het bord vóór het dossier, met hun stijl (UI-DOSSIER)`, () => {
    const puzzle = golden(name);
    const html = renderPuzzlePage(name, puzzle);
    const board = html.indexOf(renderBoard(puzzle));
    const dossier = html.indexOf(renderDossier(puzzle));
    assert.ok(board > 0, "de plattegrond staat niet op de pagina");
    assert.ok(dossier > board, "het dossier staat niet na de plattegrond");
    for (const css of [BOARD_CSS, CHIP_CSS, DOSSIER_CSS]) assert.ok(html.includes(css), "een deel van de stijl ontbreekt");
    assert.equal(html.match(/<button type="button" class="cell[ "]/g)?.length, puzzle.size * puzzle.size);
    assert.equal(html.match(/<li class="person-card"/g)?.length, puzzle.persons.length);
  });
}

test("UI-BOARD: de pagina van feest-6x6 heeft 36 celknoppen, de rij- en kolomnummers, de legenda en zes kaarten (UI-AXIS, UI-BLOCK, UI-DOSSIER)", () => {
  const html = renderPuzzlePage("feest-6x6", golden("feest-6x6"));
  assert.equal(html.match(/<button type="button" class="cell[ "]/g)?.length, 36);
  // Naast de cellen heeft de pagina alleen de zes knoppen om een persoon te kiezen (UI-SELECT)
  // en de knoppen "Controleer oplossing" (UI-CHECK), "Geef een hint" (UI-HINT), "Potlood"
  // (UI-PENCIL) en "Wis het bord" (UI-CLEAR).
  assert.equal(html.match(/<button type="button" class="person-select" /g)?.length, 6);
  assert.equal(html.match(/<button\b/g)?.length, 46);
  for (const axis of ["axis-cols", "axis-rows"]) {
    const numbers = new RegExp(`<div class="axis ${axis}" aria-hidden="true">(.*?)</div>`).exec(html)?.[1] ?? "";
    assert.deepEqual([...numbers.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((match) => match[1]), ["1", "2", "3", "4", "5", "6"], axis);
  }
  assert.match(html, /<ul class="legend">[\s\S]*Hier kan niemand staan[\s\S]*Muur tussen kamers[\s\S]*Rij of kolom al bezet[\s\S]*<\/ul>/);
  assert.equal(html.match(/<li class="person-card"/g)?.length, 6);
});

test('UI-PREVIEW: een puzzelpagina zonder oplossing heeft geen knop "Toon oplossing (alleen preview)" en bevat geen "placements" (G-4)', () => {
  for (const name of GOLDEN_NAMES) {
    const html = renderPuzzlePage(name, golden(name));
    // Het woord "oplossing" staat er precies één keer: in de tekst van de knop "Controleer
    // oplossing" (UI-CHECK). Die controleert met de clue-predicaten en heeft geen oplossing nodig.
    const checkButton = '<button type="button" class="check-placement">Controleer oplossing</button>';
    assert.equal(html.split(checkButton).length - 1, 1);
    assert.doesNotMatch(html.replace(checkButton, ""), /placements|solution|oplossing/i);
    assert.equal(jsonData(html, "solution-data"), undefined);
  }
});

test('UI-PREVIEW: met de oplossing erbij heeft de pagina precies één knop "Toon oplossing (alleen preview)" en de oplossing als JSON', () => {
  for (const name of GOLDEN_NAMES) {
    const solution = goldenSolution(name);
    const html = renderPuzzlePage(name, golden(name), solution);
    assert.equal(html.split(SOLUTION_BUTTON).length - 1, 1, `${name}: de knop staat er niet precies één keer`);
    assert.equal(html.match(/Toon oplossing/g)?.length, 1);
    const data = jsonData(html, "solution-data");
    assert.ok(data !== undefined, `${name}: de oplossing staat niet op de pagina`);
    const parsed = parseSolution(data);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value, solution);
  }
});

test('UI-RESTART: met de oplossing erbij (een testpuzzel) heeft de pagina precies één knop "Begin opnieuw (alleen preview)", onder het bord; zonder oplossing heeft ze die knop niet (besluit V61)', () => {
  const button = '<button type="button" class="restart-puzzle">Begin opnieuw (alleen preview)</button>';
  for (const name of GOLDEN_NAMES) {
    const html = renderPuzzlePage(name, golden(name), goldenSolution(name));
    assert.equal(html.split(button).length - 1, 1, `${name}: de knop staat er niet precies één keer`);
    assert.equal(html.match(/Begin opnieuw/g)?.length, 1);
    assert.ok(html.indexOf(button) > html.lastIndexOf('class="cell '), "de knop staat niet na het bord");
    assert.ok(html.indexOf(button) < html.indexOf('<section class="dossier"'), "de knop staat niet vóór het dossier");

    assert.doesNotMatch(renderPuzzlePage(name, golden(name)), /Begin opnieuw|restart-puzzle/);
  }
});

test("UI-PREVIEW: de oplossing verandert verder niets aan de pagina: bord, dossier en puzzel zijn gelijk aan die zonder oplossing", () => {
  const puzzle = golden("feest-6x6");
  const without = renderPuzzlePage("feest-6x6", puzzle);
  const withSolution = renderPuzzlePage("feest-6x6", puzzle, goldenSolution("feest-6x6"));
  assert.notEqual(withSolution, without);
  for (const part of [renderBoard(puzzle), renderDossier(puzzle), ENTRY_SCRIPT]) assert.ok(withSolution.includes(part));
  assert.equal(jsonData(withSolution, "puzzle-data"), jsonData(without, "puzzle-data"));
});

for (const name of GOLDEN_NAMES) {
  test(`G-4: de pagina van ${name} geeft de browser de puzzel als JSON in het puzzelformaat, diepgelijk aan de puzzel`, () => {
    const puzzle = golden(name);
    const data = jsonData(renderPuzzlePage(name, puzzle), "puzzle-data");
    assert.ok(data !== undefined, "de puzzel staat niet op de pagina");
    const parsed = parsePuzzle(data);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value, puzzle);
  });
}

test("ALG: een naam met </script> of <!-- breekt niet uit de JSON op de pagina, en komt er na het inlezen identiek uit", () => {
  const puzzle = golden("feest-6x6");
  const hostileName = '</script><script>alert("x")</script><!--';
  const hostile: Puzzle = {
    ...puzzle,
    persons: puzzle.persons.map((person) => ({
      ...person,
      name: person.name === "Joost" ? hostileName : person.name,
    })),
  };
  const solution = goldenSolution("feest-6x6");
  const { Joost: joost, ...others } = solution.placements;
  assert.ok(joost !== undefined);
  const hostileSolution: Solution = { ...solution, placements: { ...others, [hostileName]: joost } };

  const html = renderPuzzlePage("feest-6x6", hostile, hostileSolution);
  assert.ok(!html.includes("<script>alert"));
  assert.ok(!html.includes("<!--"));
  // De pagina heeft precies de drie eigen scripts: de puzzel, de oplossing en het entrypunt.
  assert.equal(html.match(/<script\b/g)?.length, 3);
  assert.equal(html.match(/<\/script>/g)?.length, 3);

  const puzzleData = parsePuzzle(jsonData(html, "puzzle-data") ?? "");
  assert.ok(puzzleData.ok);
  assert.deepEqual(puzzleData.value, hostile);
  const solutionData = parseSolution(jsonData(html, "solution-data") ?? "");
  assert.ok(solutionData.ok);
  assert.deepEqual(solutionData.value, hostileSolution);
});

test('UI-CLEAR: elke puzzelpagina heeft precies één knop "Wis het bord", onder het bord, met of zonder oplossing', () => {
  const button = '<button type="button" class="clear-board">Wis het bord</button>';
  for (const html of [renderPuzzlePage("feest-6x6", golden("feest-6x6")), renderPuzzlePage("feest-6x6", golden("feest-6x6"), goldenSolution("feest-6x6"))]) {
    assert.equal(html.split(button).length - 1, 1);
    assert.equal(html.match(/Wis het bord/g)?.length, 1);
    assert.ok(html.indexOf(button) > html.lastIndexOf('class="cell '), "de knop staat niet na het bord");
    assert.ok(html.indexOf(button) < html.indexOf('<section class="dossier"'), "de knop staat niet vóór het dossier");
  }
});

test('UI-CHECK: elke puzzelpagina heeft precies één knop "Controleer oplossing", onder het bord, met of zonder oplossing (G-4)', () => {
  const button = '<button type="button" class="check-placement">Controleer oplossing</button>';
  for (const html of [renderPuzzlePage("feest-6x6", golden("feest-6x6")), renderPuzzlePage("feest-6x6", golden("feest-6x6"), goldenSolution("feest-6x6"))]) {
    assert.equal(html.split(button).length - 1, 1);
    assert.equal(html.match(/Controleer oplossing/g)?.length, 1);
    assert.ok(html.indexOf(button) > html.lastIndexOf('class="cell '), "de knop staat niet na het bord");
    assert.ok(html.indexOf(button) < html.indexOf('<section class="dossier"'), "de knop staat niet vóór het dossier");
  }
});

test("UI-TICK: de pagina heeft bij elke clue-zin een afvinkvakje, en de stijl die een afgevinkte zin doorhaalt", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderPuzzlePage("landhuis-6x6", puzzle);
  const clues = puzzle.persons.reduce((sum, person) => sum + person.clues.length, 0) + puzzle.globalClues.length;
  assert.equal(html.match(/<input type="checkbox" class="clue-tick" /g)?.length, clues);
  assert.match(html, /\.clue-tick:checked\+\.clue-text\{[^}]*text-decoration:line-through/);
});

test("UI-MESSAGE: de pagina heeft precies één statusregio (role=\"status\") voor de zichtbare meldingen, leeg bij het openen", () => {
  for (const html of [renderPuzzlePage("feest-6x6", golden("feest-6x6")), renderPuzzlePage("feest-6x6", golden("feest-6x6"), goldenSolution("feest-6x6"))]) {
    assert.equal(html.match(/role="status"/g)?.length, 1);
    assert.ok(html.includes('<p class="message" role="status" aria-live="polite"></p>'));
  }
});

test("UI-ANNOUNCE: de pagina heeft daarnaast precies één live-regio voor plaatsingen, leeg bij het openen en visueel verborgen: geen statusregio, en niet verborgen voor een schermlezer", () => {
  for (const html of [renderPuzzlePage("feest-6x6", golden("feest-6x6")), renderPuzzlePage("feest-6x6", golden("feest-6x6"), goldenSolution("feest-6x6"))]) {
    // Twee live-regio's: de zichtbare statusregio en de regio voor plaatsingen.
    assert.equal(html.match(/aria-live=/g)?.length, 2);
    assert.ok(html.includes('<p class="announcement visually-hidden" aria-live="polite"></p>'));
    // Precies deze attributen: geen `hidden` en geen `aria-hidden`, want dan leest een schermlezer niets voor.
    assert.equal(html.match(/<[^>]*class="announcement[^>]*>/g)?.length, 1);

    // De klasse verbergt de regio voor het oog (1 × 1 pixel, afgeknipt, buiten de opmaak), niet
    // met display:none of visibility:hidden: die halen haar ook uit de toegankelijkheidsboom.
    const rule = html.match(/\.visually-hidden\{([^}]*)\}/)?.[1];
    assert.ok(rule !== undefined, "de pagina heeft geen stijl voor .visually-hidden");
    for (const declaration of ["position:absolute", "width:1px", "height:1px", "overflow:hidden", "clip-path:inset(50%)", "white-space:nowrap"]) {
      assert.ok(rule.split(";").includes(declaration), `${declaration} ontbreekt in: ${rule}`);
    }
    assert.doesNotMatch(rule, /display\s*:|visibility\s*:/);
  }
});

test("ALG: een puzzelpagina laadt het entrypunt van de browsercode als module, één keer, na het bord, het dossier en de gegevens", () => {
  const html = renderPuzzlePage("feest-6x6", golden("feest-6x6"), goldenSolution("feest-6x6"));
  assert.equal(html.split(ENTRY_SCRIPT).length - 1, 1);
  const entry = html.indexOf(ENTRY_SCRIPT);
  for (const before of ['<section class="dossier"', 'id="puzzle-data"', 'id="solution-data"']) {
    const at = html.indexOf(before);
    assert.ok(at > 0 && at < entry, `${before} staat niet vóór het entrypunt`);
  }
  // De startpagina's laden de browsercode van de startpagina, niet die van een testpuzzel (UI-DAILY).
  for (const start of [renderPage(), renderPreviewStartPage(["feest-6x6"])]) assert.ok(!start.includes(ENTRY_SCRIPT));
});

test('UI-RULES: elke puzzelpagina heeft precies één link, "Spelregels", in de kop, en die wijst vanaf de pagina naar de pagina met de spelregels, met of zonder oplossing', () => {
  for (const name of GOLDEN_NAMES) {
    for (const html of [renderPuzzlePage(name, golden(name)), renderPuzzlePage(name, golden(name), goldenSolution(name))]) {
      const found = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[1] ?? "", match[2] ?? ""]);
      assert.equal(html.split("<a ").length - 1, 1, `${name}: verwacht precies één link`);
      assert.deepEqual(found, [["../spelregels/", RULES_LINK_TEXT]], name);
      assert.equal(RULES_LINK_TEXT, "Spelregels");
      // Het adres is relatief: vanaf de pagina van de puzzel komt het uit bij de map van de spelregels.
      const [[href = ""] = []] = found;
      assert.equal(`${posix.normalize(posix.join(posix.dirname(testPuzzlePath(name)), href))}index.html`, RULES_PAGE_PATH);
      // De link staat in de kop, vóór het bord.
      const head = html.slice(html.indexOf('<header class="page-head">'), html.indexOf("</header>"));
      assert.ok(head.includes(`>${RULES_LINK_TEXT}</a>`), `${name}: de link staat niet in de kop`);
    }
  }
});

test("UI-CLUE-ERROR: voor een puzzel met een C-ROOM over een kamer buiten de kamerlijst komt er geen pagina, maar een fout met regel-ID T-4", () => {
  const puzzle = golden("landhuis-6x6");
  const room = puzzle.rooms[0];
  assert.ok(room !== undefined);
  const zolder: Puzzle = {
    ...puzzle,
    rooms: [{ ...room, name: "Zolder" }, ...puzzle.rooms.slice(1)],
    persons: puzzle.persons.map((person) =>
      person.role === "suspect" ? { ...person, clues: [...person.clues, { type: "C-ROOM", room: room.id, negated: true }] } : person,
    ),
  };
  assert.throws(
    () => renderPuzzlePage("zolder", zolder),
    (error) => error instanceof ClueSentenceError && error.ruleId === "T-4",
  );
});

/**
 * Elke pagina van site.ts, met het relatieve pad van die pagina naar de map van de site ("" of
 * "../") en de CSS-selector van haar titel.
 */
function allPages(): Array<[page: string, toRoot: string, title: string]> {
  const names = GOLDEN_NAMES;
  return [
    [renderPage(), "", ".puzzle-title"],
    [renderPreviewStartPage(["feest-6x6", "tuinhuis-4x4"]), "", ".puzzle-title"],
    ...names.map((name): [string, string, string] => [renderPuzzlePage(name, golden(name)), "../", ".puzzle-title"]),
    ...names.map((name): [string, string, string] => [renderPuzzlePage(name, golden(name), goldenSolution(name)), "../", ".puzzle-title"]),
  ];
}

test("UI-FONTS: een pagina verwijst nergens naar een andere herkomst: geen stylesheet, afbeelding, import of url() buiten de eigen fonts, en als enige bestand het eigen entrypunt van de browsercode", () => {
  for (const [page, toRoot] of allPages()) {
    // De gegevens voor de browser zijn geen verwijzing: een script met JSON, zonder adres.
    const withoutData = page.replace(/<script type="application\/json" id="[\w-]+">[\s\S]*?<\/script>/g, "");
    // De andere bestanden zijn de fonts van de eigen site (fonts.ts), met een relatief adres
    // vanaf de pagina, en het entrypunt van de browsercode van de pagina (op de startpagina dat
    // van de puzzel van de dag, UI-DAILY), met een relatief adres binnen de site.
    const fonts = fontFaceCss(toRoot);
    assert.equal(withoutData.split(fonts).length, 2, "de pagina heeft precies één keer de @font-face-regels van fonts.ts");
    const html = withoutData.replace(fonts, "").replace(toRoot === "" ? DAILY_ENTRY_SCRIPT : ENTRY_SCRIPT, "");
    assert.doesNotMatch(html, /<(script|link|img|iframe|object|embed|video|audio|source|form)\b/i);
    assert.doesNotMatch(html, /\bsrc\s*=|@import|@font-face|url\s*\(/i);
    assert.doesNotMatch(page, /https?:|\/\//i);
    // De enige adressen zijn de links van het overzicht, de link naar de spelregels op elke pagina
    // (UI-RULES) en op de startpagina de graadkiezer (UI-LEVEL), en die blijven binnen de site.
    const allowed = [`${toRoot}spelregels/`, ...(toRoot === "" ? ["./", "gemiddeld/"] : [])];
    for (const [, href] of html.matchAll(/\bhref\s*=\s*"([^"]*)"/g)) {
      assert.ok(/^testpuzzels\/[^/:]+\.html$/.test(href ?? "") || allowed.includes(href ?? ""), href);
    }
    assert.doesNotMatch(html, /\bhref\s*=\s*[^"]/);
  }
});

/** De declaraties van elke CSS-regel in `<style>` van `page` waarvan de selectorlijst `selector` bevat. */
function declarationsFor(page: string, selector: string): string[] {
  const css = /<style>([\s\S]*?)<\/style>/.exec(page)?.[1] ?? "";
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => (selectors ?? "").split(",").some((part) => part.trim() === selector))
    .map(([, , declarations]) => declarations ?? "");
}

test("UI-FONTS: de titel van elke pagina staat in de zelf gehoste schreefletter Fraunces, de tekst in Inter (UI-STYLE)", () => {
  for (const [page, , title] of allPages()) {
    assert.ok(declarationsFor(page, "body").some((rule) => rule.includes(`font-family:${SANS_FONT}`)), "body staat niet in Inter");
    assert.equal(page.match(/<h1\b/g)?.length, 1);
    if (title !== "h1") assert.match(page, new RegExp(`<h1 class="${title.slice(1)}">`));
    assert.ok(declarationsFor(page, title).some((rule) => rule.includes(`font-family:${SERIF_FONT}`)), "de titel staat niet in Fraunces");
  }
  const puzzlePage = renderPuzzlePage("feest-6x6", golden("feest-6x6"));
  for (const selector of [".dossier-title", ".person-name"]) {
    assert.ok(declarationsFor(puzzlePage, selector).some((rule) => rule.includes(`font-family:${SERIF_FONT}`)), `${selector} staat niet in Fraunces`);
  }
});

test("UI-STYLE: elke pagina, ook gemiddeld/ en de spelregels, heeft dezelfde basisstijl, en alleen die zet de papieren achtergrond en de kleur van tekst en links (besluit V88)", () => {
  for (const page of [...allPages().map(([html]) => html), renderMediumPage(), renderRulesPage()]) {
    assert.equal(page.split(BASE_CSS).length, 2, "de basisstijl staat er niet precies één keer");
    const colors = declarationsFor(page, "body").flatMap((rule) => rule.split(";").filter((part) => /^(color|background)/.test(part)));
    assert.deepEqual(colors, [`color:${INK}`, `background-color:${PAPER}`]);
    assert.deepEqual(declarationsFor(page, "a"), [`color:${LINK}`]);
  }
});

test("ALG: renderPuzzlePage wijzigt de puzzel en de oplossing niet en geeft twee keer dezelfde pagina", () => {
  const puzzle = golden("landhuis-6x6");
  const solution = goldenSolution("landhuis-6x6");
  const before = JSON.stringify(puzzle);
  const solutionBefore = JSON.stringify(solution);
  const first = renderPuzzlePage("landhuis-6x6", puzzle);
  const firstWithSolution = renderPuzzlePage("landhuis-6x6", puzzle, solution);
  assert.equal(JSON.stringify(puzzle), before);
  assert.equal(JSON.stringify(solution), solutionBefore);
  assert.equal(renderPuzzlePage("landhuis-6x6", puzzle), first);
  assert.equal(renderPuzzlePage("landhuis-6x6", puzzle, solution), firstWithSolution);
});

// --- UI-DAILY: de puzzels van de dag als gegevens op de startpagina (story F6a) -----------

/** De gegevens in het ene `#daily-puzzles` van een pagina, of `undefined` als dat er niet is. */
function dailyScript(html: string): string | undefined {
  const matches = [...html.matchAll(/<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/g)];
  assert.ok(matches.length <= 1, "meer dan één #daily-puzzles");
  return matches[0]?.[1];
}

test("UI-DAILY: de startpagina zet de puzzels van de dag als één JSON-object op de pagina, per datum de puzzel in het puzzelformaat, in de volgorde van de datums, zonder oplossing (G-4, G-5)", () => {
  const daily = [
    { date: "2026-12-21", puzzle: golden("landhuis-6x6") },
    { date: "2026-12-22", puzzle: golden("feest-6x6") },
  ];
  for (const html of [renderPage(daily), renderPreviewStartPage(["feest-6x6"], [], daily)]) {
    const data = dailyScript(html);
    assert.ok(data !== undefined, "geen #daily-puzzles");
    const parsed = JSON.parse(data) as Record<string, Puzzle>;
    assert.deepEqual(Object.keys(parsed), ["2026-12-21", "2026-12-22"]);
    assert.deepEqual(parsed["2026-12-21"], golden("landhuis-6x6"));
    assert.deepEqual(parsed["2026-12-22"], golden("feest-6x6"));
    assert.doesNotMatch(html, /placements|solution-data|Toon oplossing|Begin opnieuw/);
    // De gegevens staan na <main>, als eigen regel: de pagina toont ze niet.
    assert.ok(html.indexOf("</main>") < html.indexOf('id="daily-puzzles"'));
  }
});

test("UI-DAILY: een < in een naam van een puzzel van de dag kan het script-element niet sluiten; JSON.parse leest de naam ongewijzigd terug", () => {
  const puzzle = golden("landhuis-6x6");
  const room = puzzle.rooms[0] ?? assert.fail();
  room.name = "</script><b>Hal";
  const data = dailyScript(renderPage([{ date: "2026-12-21", puzzle }])) ?? assert.fail("geen #daily-puzzles");
  assert.ok(!data.includes("<"));
  assert.equal((JSON.parse(data) as Record<string, Puzzle>)["2026-12-21"]?.rooms[0]?.name, "</script><b>Hal");
});

test("ALG: zonder puzzels van de dag heeft de startpagina geen element #daily-puzzles", () => {
  assert.equal(dailyScript(renderPage()), undefined);
  assert.equal(dailyScript(renderPreviewStartPage(["feest-6x6"])), undefined);
});
