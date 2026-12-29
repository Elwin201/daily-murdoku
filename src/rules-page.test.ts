import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG, type ObjectType } from "./model/catalog.js";
import { DIRECTIONS, type UncheckedClue } from "./model/clue.js";
import { PERSON_NAMES, ROOM_NAMES } from "./model/names.js";
import type { Puzzle } from "./model/puzzle.js";
import { RULES_HREF_FROM_PUZZLE, RULES_LINK_TEXT, RULES_PAGE_PATH, renderRulesPage } from "./rules-page.js";
import { clueSentence } from "./ui/clue-sentence.js";
import { SANS_FONT, SERIF_FONT, fontFaceCss } from "./ui/fonts.js";
import { OBJECT_NAMES } from "./ui/object-names.js";

/*
 * De pagina met de spelregels (spec UI-RULES). De tests lezen de HTML als tekst: de koppen,
 * de tekst onder een kop en de voorbeeldzinnen. Dat elke puzzelpagina naar deze pagina linkt,
 * staat in site.test.ts; dat ze in elke build staat, in site-builder.test.ts.
 */
const PAGE = renderRulesPage();

/** HTML naar leesbare tekst: zonder elementen, met de tekens van de entiteiten en enkele spaties. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** De koppen van niveau 2, in de volgorde van de pagina. */
function headings(html: string): string[] {
  return [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((match) => textOf(match[1] ?? ""));
}

/** De tekst onder de kop `heading`, tot de volgende kop of het eind van `<main>`. */
function sectionText(html: string, heading: string): string {
  const parts = html.split(/<h2\b[^>]*>/).slice(1);
  const found = parts.filter((part) => textOf(part.split("</h2>")[0] ?? "") === heading);
  assert.equal(found.length, 1, `verwacht precies één kop "${heading}"`);
  const body = (found[0] ?? "").split("</h2>").slice(1).join("</h2>");
  return textOf(body.split("</main>")[0] ?? "");
}

/** De voorbeeldzinnen van de pagina: de tekst van elk element met class "clue-example". */
function examples(html: string): string[] {
  return [...html.matchAll(/<span class="clue-example">([^<]*)<\/span>/g)].map((match) => textOf(match[1] ?? ""));
}

// De koppen die de developer koos (story F5): één per onderwerp uit de story, met de regel uit de spec.
const TOPICS: Array<[heading: string, spec: string]> = [
  ["Eén persoon per rij en per kolom", "R-PLACE-1, R-PLACE-2"],
  ["Blokkerende objecten", "R-OBJ-1"],
  ["Het slachtoffer en de moordenaar", "R-KILL-1, R-KILL-2"],
  ["Naast", "§4.1"],
  ["Boven, onder, links en rechts van", "§4.1, V3"],
  ["Alleen, samen met en alleen met", "§4.1"],
  ["Muur en hoek van een kamer", "§4.1"],
  ["“Niet” in een clue", "R-CLUE-4"],
  ["Hint", "UI-HINT, V87"],
  ["Potlood", "UI-PENCIL, UI-NOTE, V90"],
];

for (const [heading, spec] of TOPICS) {
  test(`UI-RULES: de spelregels hebben precies één kop "${heading}", met tekst eronder (${spec})`, () => {
    assert.equal(headings(PAGE).filter((found) => found === heading).length, 1);
    assert.notEqual(sectionText(PAGE, heading), "");
  });
}

test("UI-RULES: de spelregels hebben geen andere koppen dan die van de onderwerpen, in de volgorde van de story, onder één hoofdkop", () => {
  assert.deepEqual(
    headings(PAGE),
    TOPICS.map(([heading]) => heading),
  );
  assert.deepEqual(
    [...PAGE.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((match) => textOf(match[1] ?? "")),
    ["Spelregels"],
  );
  assert.doesNotMatch(PAGE, /<h[3-6]\b/);
});

test("UI-RULES: bij de plaatsingsregel staat dat in elke rij en in elke kolom precies één persoon staat en dat het slachtoffer meetelt (R-PLACE-1, R-PLACE-2)", () => {
  const text = sectionText(PAGE, "Eén persoon per rij en per kolom");
  assert.match(text, /In elke rij staat precies één persoon/);
  assert.match(text, /in elke kolom/);
  assert.match(text, /Het slachtoffer telt mee/);
});

test("UI-RULES: bij blokkerende objecten staat dat daar niemand kan staan; de voorbeelden zijn blokkerend in de catalogus, en de voorbeelden waar wel iemand kan staan zijn bezetbaar (R-OBJ-1, R-OBJ-CAT)", () => {
  const text = sectionText(PAGE, "Blokkerende objecten");
  assert.match(text, /kan niemand staan/);
  // Elk objecttype dat de tekst noemt, staat aan de goede kant van de zin "Op andere objecten kan wel ...".
  const [blocking = "", occupiable = ""] = text.split("Op andere objecten");
  assert.notEqual(occupiable, "", 'de tekst noemt ook objecten waar wel iemand kan staan ("Op andere objecten ...")');
  const named = (part: string): ObjectType[] =>
    (Object.keys(OBJECT_NAMES) as ObjectType[]).filter((type) => new RegExp(`\\been ${OBJECT_NAMES[type]}\\b`).test(part));
  assert.ok(named(blocking).length >= 1, "minstens één voorbeeld van een blokkerend object");
  assert.ok(named(occupiable).length >= 1, "minstens één voorbeeld van een bezetbaar object");
  for (const type of named(blocking)) assert.equal(OBJECT_CATALOG[type], "blocking", `${type} is niet blokkerend`);
  for (const type of named(occupiable)) assert.equal(OBJECT_CATALOG[type], "occupiable", `${type} is niet bezetbaar`);
});

test("UI-RULES: bij het slachtoffer en de moordenaar staat dat in de kamer van het slachtoffer precies twee personen staan, het slachtoffer en één verdachte, en dat die verdachte de moordenaar is (R-KILL-1, R-KILL-2)", () => {
  const text = sectionText(PAGE, "Het slachtoffer en de moordenaar");
  assert.match(text, /In de kamer van het slachtoffer staan precies twee personen: het slachtoffer en één verdachte/);
  assert.match(text, /Die verdachte is de moordenaar/);
  assert.ok(text.includes("“Was alleen met de moordenaar.”"), "de clue van het slachtoffer staat er als voorbeeldzin");
});

test('UI-RULES: bij "naast" staat dat diagonaal niet telt en dat een cel aan de andere kant van een muur niet naast iemand ligt (§4.1)', () => {
  const text = sectionText(PAGE, "Naast");
  assert.match(text, /Diagonaal telt niet/);
  assert.match(text, /Een cel aan de andere kant van een muur ligt niet naast/);
  assert.match(text, /in dezelfde kamer/);
  assert.ok(text.includes("“Stond naast een plant.”"));
});

test("UI-RULES: bij boven en onder staat dat alleen de rij telt en de kolom niet uitmaakt, en bij links en rechts dat alleen de kolom telt en de rij niet uitmaakt (V3)", () => {
  const text = sectionText(PAGE, "Boven, onder, links en rechts van");
  assert.match(text, /alleen de rij telt; de kolom maakt niet uit/i);
  assert.match(text, /alleen de kolom telt; de rij maakt niet uit/i);
  for (const example of ["“Stond boven Anna.”", "“Stond onder Anna.”", "“Stond links van Anna.”", "“Stond rechts van Anna.”"]) {
    assert.ok(text.includes(example), `${example} staat bij de uitleg`);
  }
});

test('UI-RULES: bij alleen, samen met en alleen met staat dat er bij "samen met" nog iemand anders in de kamer mag zijn en bij "alleen met" niemand anders (§4.1)', () => {
  const text = sectionText(PAGE, "Alleen, samen met en alleen met");
  assert.match(text, /“Was alleen\.”[^“]*niemand anders in dezelfde kamer/);
  assert.match(text, /“Was samen met Bas\.”[^“]*in dezelfde kamer[^“]*mag nog iemand anders[^“]*maar dat hoeft niet/);
  assert.match(text, /“Was alleen met Bas\.”[^“]*in dezelfde kamer[^“]*niemand anders/);
});

test("UI-RULES: bij muur en hoek staat dat een muur de grens is tussen twee cellen van verschillende kamers, dat objecten geen muur zijn, en wat een hoek is, met de drie gevallen uit de spec (§4.1, besluit V18)", () => {
  const text = sectionText(PAGE, "Muur en hoek van een kamer");
  assert.match(text, /Een muur is de grens tussen twee cellen[^.]*verschillende kamers/);
  assert.match(text, /Objecten zijn geen muur/);
  assert.match(text, /Een hoek van een kamer is een cel met/);
  assert.match(text, /een muur of de rand van het bord/);
  assert.match(text, /kamer van één cel/);
  assert.match(text, /doodlopende eind van een gang/);
  assert.match(text, /alleen diagonaal aan een andere kamer grenst[^.]*is geen hoek/);
});

test('UI-RULES: bij "niet" staat het voorbeeld dat "Was niet samen met een vrouw." ook waar is als iemand alleen was (R-CLUE-4)', () => {
  const text = sectionText(PAGE, "“Niet” in een clue");
  assert.match(text, /“Was niet samen met een vrouw\.” is ook waar als [^.“]*alleen was/);
});

test('UI-RULES: bij "niet" staan ook de andere twee gevolgen van R-CLUE-4: "niet alleen met" bij verschillende kamers, en "niet boven" is "onder"', () => {
  const text = sectionText(PAGE, "“Niet” in een clue");
  assert.match(text, /“Was niet alleen met Bas\.” is ook waar als [^.“]*in verschillende kamers/);
  assert.match(text, /“Stond niet boven Anna\.” betekent hetzelfde als “Stond onder Anna\.”/);
});

// --- De hint (UI-HINT, besluit V87) ----------------------------------------------------

/** De alinea's onder de kop "Hint", letterlijk uit story #165. */
const HINT_PARAGRAPHS = [
  "Met “Geef een hint” wijst de puzzel je op clues die je nu verder helpen, en zegt hij wat je eraan hebt. Een vak is een cel van de plattegrond.",
  "Klik nog eens voor meer hulp: eerst welke vakken overblijven of afvallen, of in welke rij iemand stond. De laatste klik noemt het vak van die persoon.",
  "De hint kijkt naar wat er op het bord staat. Staat er iemand verkeerd, of is er een vak ten onrechte doorgestreept, dan zegt hij dat eerst.",
];

test('UI-RULES: onder de kop "Hint" staan precies de drie alinea\'s die de hint uitleggen, in deze volgorde (UI-HINT, V87)', () => {
  const section = PAGE.split("<h2>Hint</h2>")[1]?.split(/<h2\b|<\/main>/)[0] ?? "";
  assert.deepEqual(
    [...section.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((match) => textOf(match[1] ?? "")),
    HINT_PARAGRAPHS,
  );
  // Buiten de alinea's staat er niets onder de kop.
  assert.equal(textOf(section), HINT_PARAGRAPHS.join(" "));
});

test("G-4: de uitleg van de hint noemt geen persoon, geen kamer en geen vak van een puzzel (UI-RULES)", () => {
  const text = sectionText(PAGE, "Hint");
  // Een puzzel van de dag gebruikt alleen namen uit deze lijsten (R-NAME-2) en noemt een cel "Rij r, kolom c" (UI-COORD).
  for (const { name } of [...PERSON_NAMES, ...ROOM_NAMES]) {
    assert.doesNotMatch(text, new RegExp(`\\b${name}\\b`, "i"), `de uitleg noemt "${name}"`);
  }
  assert.doesNotMatch(text, /\d/);
});

// --- Het potlood (UI-PENCIL, UI-NOTE, besluit V90) ---------------------------------------

test('UI-RULES: onder de kop "Potlood" staat hoe je noteert, dat een notitie niemand plaatst en niets doorstreept, wanneer notities uit beeld gaan en terugkomen, en hoe je ziet wie er genoteerd is (UI-PENCIL, UI-NOTE, V90)', () => {
  const text = sectionText(PAGE, "Potlood");
  assert.match(text, /Met “Potlood” aan [^.]*kies een persoon in het dossier en klik op de vakken/);
  assert.match(text, /notitie [^.]*plaatst niemand en streept niets door/);
  assert.match(text, /Zet je iemand op het bord, dan gaan [^.]*uit beeld/);
  assert.match(text, /Streep je een vak door, dan gaan [^.]*uit beeld/);
  assert.match(text, /weer weg, dan komen ze terug/);
  assert.match(text, /niemand gekozen[^.]*klik met het potlood aan op het vak[^.]*namen/);
  assert.match(text, /“Wis het bord” haalt ook alle notities weg/);
});

// --- Voorbeeldzinnen: letterlijk uit de vertaaltabel ------------------------------------

/** Een bord met de personen en kamers van de voorbeeldzinnen. Alleen de namen en de grootte doen ertoe. */
const EXAMPLE_PUZZLE: Puzzle = {
  formatVersion: 1,
  size: 6,
  difficulty: "makkelijk",
  rooms: [
    { id: "keuken", name: "Keuken" },
    { id: "bar", name: "Bar" },
  ],
  roomGrid: Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, () => (row < 3 ? "keuken" : "bar"))),
  objects: [],
  persons: [
    { name: "Eva", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
    { name: "Anna", gender: "v", role: "suspect", clues: [{ type: "C-ALONE" }] },
    { name: "Bas", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
    { name: "Tim", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
    { name: "Iris", gender: "v", role: "suspect", clues: [{ type: "C-ALONE" }] },
    { name: "Koen", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
  ],
  globalClues: [],
};

/** Elke zin die de vertaaltabel (§4.3) geeft voor een clue van Tim over Anna, Bas, een object, een rij of een kolom, positief en ontkend. */
function tableSentences(): Set<string> {
  const others = ["Anna", "Bas"];
  const types = Object.keys(OBJECT_CATALOG) as ObjectType[];
  const numbers = [0, 1, 2, 3, 4, 5];
  const clues: UncheckedClue[] = [
    ...EXAMPLE_PUZZLE.rooms.map((room) => ({ type: "C-ROOM", room: room.id })),
    ...types.filter((type) => OBJECT_CATALOG[type] === "occupiable").map((object) => ({ type: "C-ON", object })),
    ...types.map((object) => ({ type: "C-BESIDE", object })),
    ...numbers.flatMap((k) => [
      { type: "C-ROW", k },
      { type: "C-COL", k },
    ]),
    { type: "C-ROOM-CORNER" },
    { type: "C-ALONE" },
    ...others.flatMap((person) => [
      { type: "C-WITH", person },
      { type: "C-ALONE-WITH", person },
      ...DIRECTIONS.flatMap((direction) => [
        { type: "C-DIR", direction, person },
        ...numbers.slice(1).map((k) => ({ type: "C-OFFSET", direction, person, k })),
      ]),
    ]),
    { type: "C-WITH-GENDER", gender: "m" },
    { type: "C-WITH-GENDER", gender: "v" },
  ];
  const sentences = clues.flatMap((clue) => [clueSentence(clue, "Tim", EXAMPLE_PUZZLE), clueSentence({ ...clue, negated: true }, "Tim", EXAMPLE_PUZZLE)]);
  return new Set([...sentences, clueSentence({ type: "R-KILL-1" }, "Eva", EXAMPLE_PUZZLE)]);
}

test("UI-RULES: elke voorbeeldzin in de spelregels is letterlijk een zin uit de vertaaltabel van §4.3 (T-1)", () => {
  const table = tableSentences();
  const found = examples(PAGE);
  assert.ok(found.length >= 10, `verwacht minstens tien voorbeeldzinnen, gevonden: ${found.length}`);
  for (const example of found) assert.ok(table.has(example), `"${example}" is geen zin uit de vertaaltabel`);
});

test("UI-RULES: elke tekst tussen aanhalingstekens die op een punt eindigt, is als voorbeeldzin gemarkeerd, en elke voorbeeldzin staat tussen aanhalingstekens (T-1)", () => {
  // Zo ontsnapt geen clue-zin aan de controle tegen de vertaaltabel hierboven.
  const quoted = [...textOf(PAGE).matchAll(/“([^”]*\.)”/g)].map((match) => match[1] ?? "");
  assert.deepEqual(quoted, examples(PAGE));
  assert.equal(PAGE.split('“<span class="clue-example">').length - 1, examples(PAGE).length);
  assert.equal(PAGE.split('<span class="clue-example">').length - 1, examples(PAGE).length);
});

// --- De pagina zelf --------------------------------------------------------------------

test("UI-RULES: de spelregels staan op een eigen pagina, spelregels/index.html, met een eigen titel en de linktekst Spelregels", () => {
  assert.equal(RULES_PAGE_PATH, "spelregels/index.html");
  assert.equal(RULES_HREF_FROM_PUZZLE, "../spelregels/");
  assert.equal(RULES_LINK_TEXT, "Spelregels");
  assert.ok(PAGE.startsWith("<!DOCTYPE html>\n"));
  assert.match(PAGE, /<html lang="nl">/);
  assert.match(PAGE, /<meta charset="utf-8" \/>/);
  assert.match(PAGE, /<meta name="viewport" content="width=device-width, initial-scale=1" \/>/);
  assert.match(PAGE, /<title>Spelregels · Daily Murdoku<\/title>/);
  assert.equal(PAGE.split("<main").length - 1, 1);
});

test("G-4: de spelregelpagina bevat geen puzzel en geen oplossing: geen script, geen gegevens voor de browser en geen bord of dossier", () => {
  assert.doesNotMatch(PAGE, /<script\b/i);
  assert.doesNotMatch(PAGE, /puzzle-data|solution-data|placements|roomGrid|formatVersion/);
  assert.doesNotMatch(PAGE, /class="(board|dossier|person-card)\b/);
  assert.doesNotMatch(PAGE, /<button\b|Toon oplossing|alleen preview/i);
});

test("UI-FONTS: de spelregelpagina verwijst nergens naar een ander bestand of een andere herkomst dan de eigen fonts: geen script, stylesheet, afbeelding, url() of link", () => {
  // De enige bestanden zijn de fonts van de eigen site (fonts.ts), vanaf spelregels/ één map omhoog.
  const fonts = fontFaceCss("../");
  assert.equal(PAGE.split(fonts).length, 2, "de pagina heeft precies één keer de @font-face-regels van fonts.ts");
  const rest = PAGE.replace(fonts, "");
  assert.doesNotMatch(rest, /<(script|link|img|iframe|object|embed|video|audio|source|form|a)\b/i);
  assert.doesNotMatch(rest, /\b(src|href)\s*=|@import|@font-face|url\s*\(/i);
  assert.doesNotMatch(PAGE, /https?:|\/\//i);
});

test("UI-FONTS: de koppen van de spelregels staan in de zelf gehoste schreefletter Fraunces, de tekst in Inter (UI-STYLE)", () => {
  const css = /<style>([\s\S]*?)<\/style>/.exec(PAGE)?.[1] ?? "";
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, declarations]) => ({
    selectors: (selectors ?? "").split(",").map((part) => part.trim()),
    declarations: declarations ?? "",
  }));
  const fontOf = (selector: string): boolean | undefined =>
    rules.some((rule) => rule.selectors.includes(selector) && rule.declarations.includes(`font-family:${SERIF_FONT}`));
  assert.ok(rules.some((rule) => rule.selectors.includes("body") && rule.declarations.includes(`font-family:${SANS_FONT}`)));
  assert.ok(fontOf(".rules h1"), "de hoofdkop staat niet in Fraunces");
  assert.ok(fontOf(".rules h2"), "de koppen staan niet in Fraunces");
});

test("ALG: renderRulesPage geeft twee keer dezelfde pagina", () => {
  assert.equal(renderRulesPage(), PAGE);
});
