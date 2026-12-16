import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "./model/puzzle.js";
import { renderPage, renderPreviewStartPage, renderPuzzlePage, testPuzzlePath } from "./site.js";
import { BOARD_CSS } from "./ui/board-css.js";
import { renderBoard } from "./ui/board.js";
import { CHIP_CSS } from "./ui/chip-css.js";
import { ClueSentenceError } from "./ui/clue-sentence.js";
import { DOSSIER_CSS } from "./ui/dossier-css.js";
import { renderDossier } from "./ui/dossier.js";

/** Een golden fixture. `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ terug naar src/. */
function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

/** De tekst van het ene element met deze class; faalt als het er niet precies één keer is. */
function textOf(html: string, className: string): string {
  const matches = [...html.matchAll(new RegExp(`<(\\w+) class="${className}"[^>]*>([^<]*)</\\1>`, "g"))];
  assert.equal(matches.length, 1, `verwacht precies één element met class ${className}`);
  return matches[0]?.[2] ?? "";
}

/** De links van een pagina, als [href, tekst]. */
function links(html: string): Array<[href: string, text: string]> {
  return [...html.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((match) => [match[1] ?? "", match[2] ?? ""]);
}

// De startpagina zoals ze vóór story F2c was, byte voor byte.
const START_PAGE_BEFORE = `<!DOCTYPE html>
<html lang="nl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Daily Murdoku</title>
  </head>
  <body>
    <main>
      <h1 data-testid="greeting">Hallo, wereld!</h1>
    </main>
  </body>
</html>
`;

test("ALG: renderPage toont de begroeting", () => {
  const html = renderPage();
  assert.match(html, /<h1 data-testid="greeting">Hallo, wereld!<\/h1>/);
  assert.match(html, /<title>Daily Murdoku<\/title>/);
});

test("ALG: renderPage escapet HTML in het bericht", () => {
  const html = renderPage("<script>alert('x')</script>");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;"));
});

test("UI-INDEX: de startpagina van een productiebuild is byte voor byte de pagina van vóór story F2c, zonder lijst en zonder link", () => {
  assert.equal(renderPage(), START_PAGE_BEFORE);
  assert.deepEqual(links(renderPage()), []);
  assert.doesNotMatch(renderPage(), /<ul|<li|testpuzzel/i);
});

test("UI-INDEX: de startpagina van een preview-build toont een link per testpuzzel, in de gegeven volgorde, met de titel als linktekst", () => {
  const html = renderPreviewStartPage(["atelier-6x6", "feest-6x6", "tuinhuis-4x4"]);
  assert.deepEqual(links(html), [
    ["testpuzzels/atelier-6x6.html", "atelier-6x6"],
    ["testpuzzels/feest-6x6.html", "feest-6x6"],
    ["testpuzzels/tuinhuis-4x4.html", "tuinhuis-4x4"],
  ]);
  // Elke link is een punt van één lijst.
  assert.equal(html.match(/<ul/g)?.length, 1);
  assert.equal(html.match(/<li>/g)?.length, 3);
  assert.match(html, /<title>Daily Murdoku<\/title>/);
});

test("UI-INDEX: de startpagina van een preview-build is de startpagina van productie met de lijst erbij", () => {
  const html = renderPreviewStartPage(["feest-6x6"]);
  const [before, after] = START_PAGE_BEFORE.split("    </main>\n");
  assert.ok(before !== undefined && after !== undefined);
  assert.ok(html.startsWith(before), "het begin van de pagina wijkt af van de startpagina van productie");
  assert.ok(html.endsWith(`    </main>\n${after}`), "het eind van de pagina wijkt af van de startpagina van productie");
});

test("ALG: een titel met tekens die in HTML of in een URL iets betekenen, staat veilig in de linktekst en in het adres", () => {
  const title = `a&b <c> "d" #1?x=y z%`;
  const html = renderPreviewStartPage([title]);
  assert.deepEqual(links(html), [
    ["testpuzzels/a%26b%20%3Cc%3E%20%22d%22%20%231%3Fx%3Dy%20z%25.html", "a&amp;b &lt;c&gt; &quot;d&quot; #1?x=y z%"],
  ]);
  // Het adres wijst, gedecodeerd, naar het bestand van de pagina.
  assert.equal(decodeURIComponent(links(html)[0]?.[0] ?? ""), testPuzzlePath(title));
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

for (const name of ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4"]) {
  test(`UI-BOARD: de pagina van ${name} bevat de plattegrond en het dossier van de puzzel, het bord vóór het dossier, met hun stijl (UI-DOSSIER)`, () => {
    const puzzle = golden(name);
    const html = renderPuzzlePage(name, puzzle);
    const board = html.indexOf(renderBoard(puzzle));
    const dossier = html.indexOf(renderDossier(puzzle));
    assert.ok(board > 0, "de plattegrond staat niet op de pagina");
    assert.ok(dossier > board, "het dossier staat niet na de plattegrond");
    for (const css of [BOARD_CSS, CHIP_CSS, DOSSIER_CSS]) assert.ok(html.includes(css), "een deel van de stijl ontbreekt");
    assert.equal(html.match(/<button type="button" class="cell /g)?.length, puzzle.size * puzzle.size);
    assert.equal(html.match(/<li class="person-card"/g)?.length, puzzle.persons.length);
  });
}

test("UI-BOARD: de pagina van feest-6x6 heeft 36 celknoppen, de rij- en kolomnummers, de legenda en zes kaarten (UI-AXIS, UI-BLOCK, UI-DOSSIER)", () => {
  const html = renderPuzzlePage("feest-6x6", golden("feest-6x6"));
  assert.equal(html.match(/<button /g)?.length, 36);
  const numbers = "<span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span>";
  assert.ok(html.includes(`<div class="axis axis-cols" aria-hidden="true">${numbers}</div>`));
  assert.ok(html.includes(`<div class="axis axis-rows" aria-hidden="true">${numbers}</div>`));
  assert.match(html, /<ul class="legend">[\s\S]*Hier kan niemand staan[\s\S]*Muur tussen kamers[\s\S]*<\/ul>/);
  assert.equal(html.match(/<li class="person-card"/g)?.length, 6);
});

test("G-4: de pagina van een testpuzzel bevat de oplossing niet: die komt pas met \"Toon oplossing\" (story F3a)", () => {
  const html = renderPuzzlePage("feest-6x6", golden("feest-6x6"));
  assert.doesNotMatch(html, /placements|solution|oplossing/i);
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

test("UI-FONTS: een pagina verwijst nergens naar een ander bestand of een andere herkomst: geen script, stylesheet, afbeelding, font of url()", () => {
  const pages = [
    renderPage(),
    renderPreviewStartPage(["feest-6x6", "tuinhuis-4x4"]),
    ...["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4"].map((name) => renderPuzzlePage(name, golden(name))),
  ];
  for (const html of pages) {
    assert.doesNotMatch(html, /<(script|link|img|iframe|object|embed|video|audio|source|form)\b/i);
    assert.doesNotMatch(html, /\bsrc\s*=|@import|@font-face|url\s*\(/i);
    assert.doesNotMatch(html, /https?:|\/\//i);
    // De enige adressen zijn de links van het overzicht, en die blijven binnen de site.
    for (const [, href] of html.matchAll(/\bhref\s*=\s*"([^"]*)"/g)) {
      assert.match(href ?? "", /^testpuzzels\/[^/:]+\.html$/);
    }
    assert.doesNotMatch(html, /\bhref\s*=\s*[^"]/);
  }
});

test("ALG: renderPuzzlePage wijzigt de puzzel niet en geeft twee keer dezelfde pagina", () => {
  const puzzle = golden("landhuis-6x6");
  const before = JSON.stringify(puzzle);
  const first = renderPuzzlePage("landhuis-6x6", puzzle);
  assert.equal(JSON.stringify(puzzle), before);
  assert.equal(renderPuzzlePage("landhuis-6x6", puzzle), first);
});
