import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { renderBoard } from "./board.js";
import {
  NO_DAILY_PUZZLE_TEXT,
  NO_SCRIPT_TEXT,
  RULES_HREF_FROM_START,
  SITE_NAME,
  dailyDocumentTitle,
  dailyLinks,
  renderDailyScreen,
  renderNoDailyPuzzle,
  renderNoScriptScreen,
} from "./daily-screen.js";
import { renderDossier } from "./dossier.js";

/*
 * Het speelscherm van de puzzel van de dag op de startpagina (spec UI-DAILY, UI-HEAD, UI-RULES,
 * UI-PREVIEW; besluit V76), als HTML. De browser tekent het met deze functies; de
 * E2E-tests in e2e/puzzel-van-de-dag.spec.ts bekijken het in de browser.
 */

/** Een golden fixture. `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ui/ terug naar src/. */
function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`../../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

const TITLE = "Puzzel van 21 december 2026";

/** De link naar de spelregels zoals het speelscherm van de dag hem in de kop zet (UI-RULES). */
const RULES_LINK_HTML = '<a href="spelregels/">Spelregels</a>';

/** De tekst van de elementen met deze tag, in volgorde. */
function texts(html: string, tag: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g"))].map((match) => match[1] ?? "");
}

test("UI-DAILY: de sitenaam en de teksten zonder puzzel en zonder JavaScript zijn letterlijk die van de spec", () => {
  assert.equal(SITE_NAME, "Daily Murdoku");
  assert.equal(NO_DAILY_PUZZLE_TEXT, "Er is nog geen puzzel voor vandaag.");
  assert.equal(NO_SCRIPT_TEXT, "Zet JavaScript aan om de puzzel te spelen.");
});

test('UI-DAILY: de documenttitel van de puzzel van de dag is "{titel} · {graad} · Daily Murdoku", met de graad zoals in de kop (UI-HEAD, besluit V86)', () => {
  assert.equal(dailyDocumentTitle(TITLE, golden("landhuis-6x6")), "Puzzel van 21 december 2026 · Makkelijk · Daily Murdoku");
  assert.equal(dailyDocumentTitle(TITLE, golden("villa-6x6")), "Puzzel van 21 december 2026 · Gemiddeld · Daily Murdoku");
});

test('UI-DAILY: boven de kop staat de sitenaam "Daily Murdoku" als gewone tekstregel, en de kop (h1) is de titel van de puzzel (UI-HEAD)', () => {
  const html = renderDailyScreen(TITLE, golden("landhuis-6x6"));
  assert.deepEqual(texts(html, "h1"), [TITLE]);
  const siteName = html.indexOf(`<p class="site-name">${SITE_NAME}</p>`);
  assert.ok(siteName >= 0, "de sitenaam staat er niet als tekstregel");
  assert.ok(siteName < html.indexOf("<h1"), "de sitenaam staat niet boven de kop");
  assert.equal(html.split(SITE_NAME).length - 1, 1, "de sitenaam staat er precies één keer");
  // Geen kop: de sitenaam staat niet in een h-element.
  for (const level of [1, 2, 3, 4, 5, 6]) {
    for (const heading of texts(html, `h${level}`)) assert.ok(!heading.includes(SITE_NAME), `de sitenaam staat in een h${level}`);
  }
});

test('UI-HEAD: de kop van de puzzel van de dag toont de graad "Makkelijk" en de rastergrootte "6 × 6", in de header', () => {
  const html = renderDailyScreen(TITLE, golden("landhuis-6x6"));
  const header = /<header class="page-head">([\s\S]*?)<\/header>/.exec(html)?.[1] ?? assert.fail("geen header");
  assert.match(header, /<span class="puzzle-difficulty">Makkelijk<\/span>/);
  assert.match(header, /<span class="puzzle-size">6 × 6<\/span>/);
  assert.match(header, /<h1 class="puzzle-title">Puzzel van 21 december 2026<\/h1>/);
});

test("UI-RULES: het speelscherm op de startpagina linkt in de kop naar de spelregels, met een adres vanaf de root van de site", () => {
  const html = renderDailyScreen(TITLE, golden("landhuis-6x6"));
  assert.equal(RULES_HREF_FROM_START, "spelregels/");
  const found = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[1], match[2]]);
  assert.deepEqual(found, [["./", "Makkelijk"], ["gemiddeld/", "Gemiddeld"], ["spelregels/", "Spelregels"]]);
  const header = /<header class="page-head">[\s\S]*?<\/header>/.exec(html)?.[0] ?? "";
  assert.ok(header.includes('<a href="spelregels/">Spelregels</a>'));
});

for (const name of ["landhuis-6x6", "feest-6x6", "tuinhuis-4x4"]) {
  test(`UI-DAILY: het speelscherm van de dag met ${name} bevat het bord van renderBoard en het dossier van renderDossier, het bord vóór het dossier (UI-BOARD, UI-DOSSIER)`, () => {
    const puzzle = golden(name);
    const html = renderDailyScreen(TITLE, puzzle);
    const board = html.indexOf(renderBoard(puzzle).trimEnd());
    const dossier = html.indexOf(renderDossier(puzzle).trimEnd());
    assert.ok(board > 0, "het bord ontbreekt");
    assert.ok(dossier > board, "het dossier staat niet na het bord");
    assert.equal(html.split('<main class="play">').length - 1, 1);
  });
}

test('UI-DAILY: het speelscherm van de dag heeft de knoppen "Controleer oplossing" en "Wis het bord", de statusregio en de verborgen live-regio, en niet de knoppen van de preview (UI-PREVIEW)', () => {
  const html = renderDailyScreen(TITLE, golden("landhuis-6x6"));
  assert.equal(html.split('<button type="button" class="check-placement">Controleer oplossing</button>').length - 1, 1);
  assert.equal(html.split('<button type="button" class="clear-board">Wis het bord</button>').length - 1, 1);
  assert.equal(html.split('<p class="message" role="status" aria-live="polite"></p>').length - 1, 1);
  assert.equal(html.split('<p class="announcement visually-hidden" aria-live="polite"></p>').length - 1, 1);
  assert.doesNotMatch(html, /Toon oplossing|Begin opnieuw|show-solution|restart-puzzle|preview-tools/);
});

test("G-4: het speelscherm van de dag bevat geen oplossing en geen puzzelgegevens: het bord begint leeg", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderDailyScreen(TITLE, puzzle);
  assert.doesNotMatch(html, /placements|solution|<script\b/i);
  assert.doesNotMatch(html, /class="chip\b/, "er staat niemand op het bord");
  assert.equal(html.match(/<svg class="portrait"/g)?.length, puzzle.persons.length, "alleen de portretten in het dossier");
});

test("UI-DAILY: de titel van de puzzel staat veilig in de kop, ook met tekens die in HTML iets betekenen", () => {
  const html = renderDailyScreen(`<b>"x" & y</b>`, golden("tuinhuis-4x4"));
  assert.ok(html.includes("<h1 class=\"puzzle-title\">&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;</h1>"));
  assert.ok(!html.includes("<b>"));
});

test('UI-DAILY: zonder puzzel voor vandaag is de kop (h1) "Daily Murdoku", zonder aparte regel met de sitenaam, met de tekst "Er is nog geen puzzel voor vandaag." en zonder bord, dossier of knop', () => {
  const html = renderNoDailyPuzzle();
  assert.deepEqual(texts(html, "h1"), [SITE_NAME]);
  assert.equal(html.split(SITE_NAME).length - 1, 1);
  assert.doesNotMatch(html, /site-name|<button|<main|board|dossier|<noscript/);
  assert.deepEqual(texts(html, "p"), [RULES_LINK_HTML, NO_DAILY_PUZZLE_TEXT]);
});

test('UI-DAILY: het scherm zonder JavaScript heeft de kop (h1) "Daily Murdoku", zonder aparte regel met de sitenaam, en alleen binnen <noscript> de tekst "Zet JavaScript aan om de puzzel te spelen."', () => {
  const html = renderNoScriptScreen();
  assert.deepEqual(texts(html, "h1"), [SITE_NAME]);
  assert.equal(html.split(SITE_NAME).length - 1, 1);
  assert.doesNotMatch(html, /site-name|<button|<main|board|dossier/);
  assert.deepEqual(texts(html, "noscript"), [`<p class="daily-note">${NO_SCRIPT_TEXT}</p>`]);
  assert.ok(!html.includes(NO_DAILY_PUZZLE_TEXT));
});

/** De alinea met de link naar de spelregels in de kop van `html`. */
function rulesLinkParagraph(html: string): string {
  const header = /<header class="page-head">[\s\S]*?<\/header>/.exec(html)?.[0] ?? assert.fail("geen header");
  return /<p class="page-links">[\s\S]*?<\/p>/.exec(header)?.[0] ?? assert.fail("geen link naar de spelregels in de kop");
}

for (const [name, render] of [
  ["zonder puzzel voor vandaag", renderNoDailyPuzzle],
  ["zonder JavaScript", renderNoScriptScreen],
] as const) {
  test(`UI-RULES: ${name} linkt de startpagina in de kop naar de spelregels, met hetzelfde adres en dezelfde opmaak als op het speelscherm van de dag`, () => {
    const html = render();
    const found = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[1], match[2]]);
    assert.deepEqual(found, [["./", "Makkelijk"], ["gemiddeld/", "Gemiddeld"], [RULES_HREF_FROM_START, "Spelregels"]]);
    assert.equal(rulesLinkParagraph(html), rulesLinkParagraph(renderDailyScreen(TITLE, golden("landhuis-6x6"))));
    // De link staat buiten <noscript>: hij is er ook met JavaScript aan, tot de browser het scherm vervangt.
    assert.ok(!texts(html, "noscript").some((text) => text.includes("<a")), "de link staat in een noscript");
  });
}

test("ALG: renderDailyScreen wijzigt de puzzel niet en geeft twee keer hetzelfde", () => {
  const puzzle = golden("landhuis-6x6");
  const before = JSON.stringify(puzzle);
  const first = renderDailyScreen(TITLE, puzzle);
  assert.equal(JSON.stringify(puzzle), before);
  assert.equal(renderDailyScreen(TITLE, puzzle), first);
});

// --- De pagina van de gemiddelde puzzel, één map diep (story #147) ------------------------------

test('UI-HEAD: het speelscherm van de gemiddelde puzzel heeft dezelfde titel, met de graad "Gemiddeld" en "6 × 6", zonder knoppen van de preview (UI-DAILY, UI-PREVIEW, besluit V86)', () => {
  const html = renderDailyScreen(TITLE, golden("villa-6x6"), dailyLinks("gemiddeld"));
  assert.deepEqual(texts(html, "h1"), [TITLE]);
  assert.match(html, /<span class="puzzle-difficulty">Gemiddeld<\/span>/);
  assert.match(html, /<span class="puzzle-size">6 × 6<\/span>/);
  assert.doesNotMatch(html, /Toon oplossing|Begin opnieuw/);
});

test("UI-RULES: elk scherm van de gemiddelde puzzel linkt naar de adressen van zijn eigen map: de graadkiezer en de spelregels (UI-LEVEL, UI-BUILD, UI-DAILY)", () => {
  for (const html of [renderDailyScreen(TITLE, golden("villa-6x6"), dailyLinks("gemiddeld")), renderNoDailyPuzzle(dailyLinks("gemiddeld")), renderNoScriptScreen(dailyLinks("gemiddeld"))]) {
    assert.deepEqual([...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((match) => match[1]), ["../", "./", "../spelregels/"]);
  }
});

// --- De graadkiezer (story #148) ----------------------------------------------------------------

for (const [level, screens] of [
  ["makkelijk", [renderDailyScreen(TITLE, golden("landhuis-6x6")), renderNoDailyPuzzle(), renderNoScriptScreen()]],
  ["gemiddeld", [renderDailyScreen(TITLE, golden("villa-6x6"), dailyLinks("gemiddeld")), renderNoDailyPuzzle(dailyLinks("gemiddeld")), renderNoScriptScreen(dailyLinks("gemiddeld"))]],
] as const) {
  test(`UI-LEVEL: op elk scherm van ${level} staat de graadkiezer boven de kop (h1), en op het speelscherm direct na de sitenaam, in dezelfde regel (UI-DAILY, besluit V88)`, () => {
    const nav = dailyLinks(level).levelPicker;
    assert.match(nav, /^<nav class="level-picker" aria-label="Graad">\n(<a [^>]*>(Makkelijk|Gemiddeld)<\/a>\n){2}<\/nav>$/);
    const [play = "", ...withoutPuzzle] = screens;
    assert.ok(play.includes(`<header class="page-head">\n<div class="site-bar">\n<p class="site-name">${SITE_NAME}</p>\n${nav}\n</div>\n<h1 class="puzzle-title">${TITLE}</h1>`));
    for (const html of withoutPuzzle) assert.ok(html.includes(`<header class="page-head">\n<div class="site-bar">\n${nav}\n</div>\n<h1 class="puzzle-title">${SITE_NAME}</h1>`));
    for (const html of screens) assert.equal(html.split("<nav").length - 1, 1);
  });
}
