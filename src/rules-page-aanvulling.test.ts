import { test } from "node:test";
import assert from "node:assert/strict";
import { renderRulesPage } from "./rules-page.js";

/*
 * Aanvulling op src/rules-page.test.ts (spec UI-RULES), uit het testontwerp van de tester:
 * - de gevolgen en tegenovergestelden die de spec uitsluit (de uitleg mag de spec niet
 *   tegenspreken: assen niet verwisseld, "samen met" en "alleen met" niet omgewisseld);
 * - de zinnen die rules-page.test.ts niet vastlegt (C-WITH-GENDER, R-KILL-2, R-KILL-3, R-PLACE-3,
 *   R-OBJ-2, de regel van R-CLUE-4, de hoek);
 * - een onafhankelijk orakel voor de voorbeeldzinnen: reguliere expressies uit de vertaaltabel
 *   van §4.3, zonder `clueSentence` uit de code (T-1).
 */
const PAGE = renderRulesPage();

function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** De tekst van elke alinea en elk lijstitem onder de kop `heading` (alleen koppen van niveau 2). */
function blocksUnder(heading: string): string[] {
  const parts = PAGE.split(/<h2\b[^>]*>/).slice(1);
  const found = parts.filter((part) => textOf(part.split("</h2>")[0] ?? "") === heading);
  assert.equal(found.length, 1, `verwacht precies één kop "${heading}"`);
  const body = (found[0] ?? "").split("</h2>").slice(1).join("</h2>").split("</main>")[0] ?? "";
  return [...body.matchAll(/<(p|li)>([\s\S]*?)<\/\1>/g)].map((match) => textOf(match[2] ?? ""));
}

/** Het ene blok onder `heading` dat `needle` bevat. */
function blockWith(heading: string, needle: string): string {
  const found = blocksUnder(heading).filter((block) => block.includes(needle));
  assert.equal(found.length, 1, `verwacht precies één alinea met "${needle}" onder "${heading}"`);
  return found[0] ?? "";
}

/** Zinnen van een tekst, gesplitst na een punt, uitroep- of vraagteken. De punt in een voorbeeldzin tussen aanhalingstekens sluit de zin van de uitleg niet af. */
function sentences(text: string): string[] {
  return text.split(/(?<![”])(?<=[.!?])\s+/).filter((sentence) => sentence !== "");
}

const H_PLACE = "Eén persoon per rij en per kolom";
const H_OBJ = "Blokkerende objecten";
const H_KILL = "Het slachtoffer en de moordenaar";
const H_BESIDE = "Naast";
const H_DIR = "Boven, onder, links en rechts van";
const H_ALONE = "Alleen, samen met en alleen met";
const H_WALL = "Muur en hoek van een kamer";
const H_NOT = "“Niet” in een clue";

// --- R-PLACE ---------------------------------------------------------------------------

test("UI-RULES: de spelregels zeggen dat twee personen nooit in dezelfde rij, kolom of cel staan (R-PLACE-3)", () => {
  const text = blocksUnder(H_PLACE).join(" ");
  assert.match(text, /Twee personen staan dus nooit in dezelfde rij, in dezelfde kolom of in dezelfde cel/);
});

test("UI-RULES: de plaatsingsregel zegt niet 'maximaal' of 'meerdere' (het is precies één) en laat het slachtoffer niet buiten de regel (R-PLACE-1)", () => {
  const text = blocksUnder(H_PLACE).join(" ");
  assert.doesNotMatch(text, /maximaal|hooguit|meerdere|\bmag\b|telt niet mee|buiten/i);
  assert.match(text, /Het slachtoffer telt mee\./);
});

// --- R-OBJ -----------------------------------------------------------------------------

// De catalogus van de spec (R-OBJ-CAT), met de Nederlandse namen, los van de code.
const BLOCKING = ["tafel", "plant", "cactus", "kast", "boekenplank", "tv", "piano", "haard", "standbeeld", "ton", "bureau"];
const OCCUPIABLE = ["stoel", "fauteuil", "bank", "kruk", "bed", "tapijt", "plas"];

test("UI-RULES: elk voorbeeld bij 'blokkerende objecten' is volgens de catalogus van de spec blokkerend, en elk voorbeeld bij 'andere objecten' bezetbaar (R-OBJ-CAT)", () => {
  const blocks = blocksUnder(H_OBJ);
  const blockingBlock = blocks.find((block) => block.startsWith("Op sommige objecten")) ?? "";
  const occupiableBlock = blocks.find((block) => block.startsWith("Op andere objecten")) ?? "";
  assert.notEqual(blockingBlock, "");
  assert.notEqual(occupiableBlock, "");
  const named = (block: string): string[] => [...BLOCKING, ...OCCUPIABLE].filter((name) => new RegExp(`\\b${name}\\b`).test(block));
  const onBlockingSide = named(blockingBlock);
  const onOccupiableSide = named(occupiableBlock);
  assert.ok(onBlockingSide.length >= 1);
  assert.ok(onOccupiableSide.length >= 1);
  for (const name of onBlockingSide) assert.ok(BLOCKING.includes(name), `"${name}" is in de catalogus bezetbaar, niet blokkerend`);
  for (const name of onOccupiableSide) assert.ok(OCCUPIABLE.includes(name), `"${name}" is in de catalogus blokkerend, niet bezetbaar`);
});

test("UI-RULES: bij een blokkerend object staat dat daar nooit een persoon staat (R-OBJ-1)", () => {
  const block = blockWith(H_OBJ, "gearceerd");
  assert.match(block, /blokkerend object/);
  assert.match(block, /daar staat nooit een persoon/);
});

test("UI-RULES: de spelregels zeggen dat iemand wel op een bezetbaar object en in een cel zonder object kan staan (R-OBJ-2)", () => {
  const block = blockWith(H_OBJ, "Op andere objecten");
  assert.match(block, /Op andere objecten kan wel iemand zitten, liggen of staan/);
  assert.match(block, /Ook in een cel zonder object kan iemand staan/);
});

// --- R-KILL ----------------------------------------------------------------------------

test("UI-RULES: het slachtoffer heeft als enige clue de moordregel, en de zin is die van de vertaaltabel (R-KILL-1)", () => {
  const block = blockWith(H_KILL, "Daarom heeft het slachtoffer");
  assert.match(block, /Daarom heeft het slachtoffer als enige clue “Was alleen met de moordenaar\.”$/);
});

test("UI-RULES: de spelregels zeggen dat de moordenaar niet in het dossier staat maar uit de oplossing volgt (R-KILL-2)", () => {
  const block = blockWith(H_KILL, "Wie de moordenaar is");
  assert.match(block, /^Wie de moordenaar is, staat nergens in het dossier: dat volgt uit de oplossing\./);
});

test("UI-RULES: de spelregels zeggen dat in de andere kamers elk aantal personen mag staan, ook niemand, tenzij een clue iets anders zegt (R-KILL-3)", () => {
  const block = blockWith(H_KILL, "In de andere kamers");
  assert.match(block, /In de andere kamers mag elk aantal personen staan, ook niemand, tenzij een clue iets anders zegt\./);
});

test("UI-RULES: elke zin over de kamer van het slachtoffer noemt dat er precies twee personen staan, en nergens staat dat de moordenaar 'bij' hem staat zonder 'alleen' of 'precies' (R-KILL-1)", () => {
  const text = blocksUnder(H_KILL).join(" ");
  for (const sentence of sentences(text)) {
    if (/kamer van het slachtoffer/.test(sentence)) assert.match(sentence, /precies twee personen/, sentence);
  }
  assert.doesNotMatch(text, /meer dan twee|drie personen|alle verdachten/i);
});

// --- Naast, muur en hoek (§4.1) --------------------------------------------------------

test("UI-RULES: de uitleg van 'naast' noemt een zijde in dezelfde kamer, en elke zin over 'diagonaal' of een 'muur' bij 'naast' bevat een ontkenning (§4.1)", () => {
  const blocks = blocksUnder(H_BESIDE);
  const text = blocks.join(" ");
  assert.match(text, /met een zijde aan elkaar grenzen \(boven, onder, links of rechts\) en in dezelfde kamer liggen/);
  for (const sentence of sentences(text)) {
    if (/diagonaal/i.test(sentence)) assert.match(sentence, /\bniet\b|\bgeen\b/, sentence);
    if (/\bmuur\b/.test(sentence)) assert.match(sentence, /\bniet\b/, sentence);
  }
  assert.match(blockWith(H_BESIDE, "“Stond naast een plant.”"), /betekent dus: in een cel direct boven, onder, links of rechts van die persoon, in dezelfde kamer, staat een plant\.$/);
});

test("UI-RULES: een muur is de grens tussen cellen van verschillende kamers, niet van dezelfde kamer (§4.1)", () => {
  const text = blocksUnder(H_WALL).join(" ");
  const definition = sentences(text).find((sentence) => sentence.startsWith("Een muur is")) ?? "";
  assert.match(definition, /^Een muur is de grens tussen twee cellen die aan elkaar grenzen en in verschillende kamers liggen\.$/);
  assert.doesNotMatch(definition, /dezelfde kamer/);
  assert.match(text, /Objecten zijn geen muur\./);
});

test("UI-RULES: een hoek heeft een muur of de rand aan een verticale én een horizontale zijde; een kamer van één cel en het eind van een gang zijn hoeken, een binnenhoek niet (V18)", () => {
  const text = blocksUnder(H_WALL).join(" ");
  const sentenceList = sentences(text);
  const definition = sentenceList.find((sentence) => sentence.startsWith("Een hoek van een kamer is")) ?? "";
  assert.match(definition, /aan de linker- of rechterkant én aan de boven- of onderkant een muur of de rand van het bord\.$/);
  const cases = sentenceList.find((sentence) => sentence.startsWith("Een kamer van één cel")) ?? "";
  assert.match(cases, /^Een kamer van één cel is dus een hoek, en het doodlopende eind van een gang ook\.$/);
  const inner = sentenceList.find((sentence) => /binnenhoek/.test(sentence)) ?? "";
  assert.match(inner, /^Een cel die alleen diagonaal aan een andere kamer grenst, zoals de binnenhoek van een L-vormige kamer, is geen hoek\.$/);
  // Een zin met "binnenhoek" of "diagonaal" noemt nooit dat dit wel een hoek is.
  for (const sentence of sentenceList) {
    if (/binnenhoek|diagonaal/i.test(sentence)) assert.doesNotMatch(sentence, /\bis (dus )?een hoek\b/, sentence);
  }
});

test("UI-RULES: de zin over de hoek gaat over de kamer waarin de persoon zelf stond (C-ROOM-CORNER)", () => {
  const block = blockWith(H_WALL, "“Stond in een hoek van de kamer.”");
  assert.match(block, /gaat over de kamer waarin de persoon zelf stond\.$/);
});

// --- Boven, onder, links, rechts (V3) --------------------------------------------------

const DIRECTION_CASES: Array<[direction: string, example: string, explanation: RegExp]> = [
  ["boven", "Stond boven Anna.", /is waar voor iedereen in een rij boven die van Anna, in welke kolom dan ook\./],
  ["onder", "Stond onder Anna.", /is waar voor iedereen in een rij onder die van Anna\./],
  ["links", "Stond links van Anna.", /is waar voor iedereen in een kolom links van die van Anna, in welke rij dan ook\./],
  ["rechts", "Stond rechts van Anna.", /is waar voor iedereen in een kolom rechts van die van Anna\./],
];

for (const [direction, example, explanation] of DIRECTION_CASES) {
  test(`UI-RULES: de uitleg bij "${direction}" telt alleen de ${direction === "boven" || direction === "onder" ? "rij" : "kolom"} van de ander, niet de directe buur (V3)`, () => {
    const block = blockWith(H_DIR, `“${example}”`);
    assert.match(block, new RegExp(`“${example.replaceAll(".", "\\.")}” ${explanation.source}`));
  });
}

test("UI-RULES: boven en onder gaan over de rij en links en rechts over de kolom, niet andersom, en niets heet 'direct', 'recht' of 'dezelfde' (V3)", () => {
  const blocks = blocksUnder(H_DIR);
  const vertical = blocks.find((block) => block.startsWith("Bij “boven” en “onder”")) ?? "";
  const horizontal = blocks.find((block) => block.startsWith("Bij “links van” en “rechts van”")) ?? "";
  assert.match(vertical, /^Bij “boven” en “onder” geldt: alleen de rij telt; de kolom maakt niet uit\./);
  assert.match(horizontal, /^Bij “links van” en “rechts van” geldt: alleen de kolom telt; de rij maakt niet uit\./);
  assert.doesNotMatch(vertical, /kolom telt|rij maakt niet uit/);
  assert.doesNotMatch(horizontal, /rij telt|kolom maakt niet uit/);
  const text = blocks.join(" ");
  assert.doesNotMatch(text, /\b(direct|vlak|net|recht|rechtstreeks)\s+(boven|onder|links|rechts)\b/i);
  assert.doesNotMatch(text, /dezelfde (rij|kolom)/);
});

test("UI-RULES: bij een aantal klopt ook de afstand, in rijen, nog steeds in welke kolom dan ook (C-OFFSET)", () => {
  const block = blockWith(H_DIR, "“Stond precies twee rijen boven Anna.”");
  assert.match(block, /^Staat er een aantal bij, dan klopt ook de afstand\. “Stond precies twee rijen boven Anna\.” betekent: precies twee rijen boven die van Anna, nog steeds in welke kolom dan ook\.$/);
});

test("UI-RULES: de spelregels gebruiken geen windrichtingen, maar boven, onder, links en rechts (§4.1)", () => {
  assert.doesNotMatch(textOf(PAGE), /\b(noord|zuid|oost|west|noorden|zuiden|oosten|westen)\w*/i);
});

// --- Alleen, samen met, alleen met (§4.1) ----------------------------------------------

test("UI-RULES: 'samen met' laat anderen toe en 'alleen met' niet, en 'alleen' noemt geen tweede persoon (§4.1)", () => {
  const alone = blockWith(H_ALONE, "“Was alleen.”");
  const with_ = blockWith(H_ALONE, "“Was samen met Bas.”");
  const aloneWith = blockWith(H_ALONE, "“Was alleen met Bas.”");
  assert.match(alone, /^“Was alleen\.” betekent: er stond niemand anders in dezelfde kamer\.$/);
  assert.match(with_, /^“Was samen met Bas\.” betekent: de persoon en Bas stonden in dezelfde kamer\. Er mag nog iemand anders in die kamer zijn, maar dat hoeft niet\.$/);
  assert.match(aloneWith, /^“Was alleen met Bas\.” betekent: de persoon en Bas stonden in dezelfde kamer en er was niemand anders\. In die kamer stonden precies deze twee\.$/);
  // Niet omgewisseld: bij "samen met" staat niet dat er niemand anders is, bij "alleen met" niet dat er iemand bij mag.
  assert.doesNotMatch(with_, /niemand anders|precies deze twee|precies twee/);
  assert.doesNotMatch(aloneWith, /mag nog iemand|hoeft niet|kunnen anderen/);
  assert.doesNotMatch(alone, /Bas|samen/);
});

test("UI-RULES: 'samen met een vrouw' telt de persoon zelf niet mee en het slachtoffer wel, en 'een man' werkt hetzelfde (C-WITH-GENDER)", () => {
  const block = blockWith(H_ALONE, "“Was samen met een vrouw.”");
  assert.match(block, /^“Was samen met een vrouw\.” betekent: in dezelfde kamer stond minstens één vrouw, de persoon zelf niet meegeteld\. Het slachtoffer telt mee\. Voor “Was samen met een man\.” geldt hetzelfde\.$/);
});

// --- "Niet" in een clue (R-CLUE-4) -----------------------------------------------------

test('UI-RULES: de regel zegt dat een clue met "niet" waar is waar dezelfde clue zonder "niet" onwaar is (R-CLUE-4)', () => {
  const rule = blockWith(H_NOT, "Een clue met");
  assert.match(rule, /^Een clue met “niet” is waar in elk geval waarin dezelfde clue zonder “niet” niet waar is\./);
});

test('UI-RULES: "niet samen met een vrouw" wordt niet uitgelegd als "samen met een man", en "niet alleen met" niet als "samen met" (R-CLUE-4)', () => {
  const woman = blockWith(H_NOT, "“Was niet samen met een vrouw.”");
  const aloneWith = blockWith(H_NOT, "“Was niet alleen met Bas.”");
  assert.match(woman, /^“Was niet samen met een vrouw\.” is ook waar als de persoon alleen was\.$/);
  assert.match(aloneWith, /^“Was niet alleen met Bas\.” is ook waar als de persoon en Bas in verschillende kamers stonden\.$/);
  assert.doesNotMatch(woman, /\bman\b/);
  assert.doesNotMatch(aloneWith, /samen met|zonder Bas/);
});

test('UI-RULES: "niet boven" is "onder" omdat twee personen nooit in dezelfde rij staan, en voor links en rechts geldt hetzelfde met kolommen (R-CLUE-4)', () => {
  const block = blockWith(H_NOT, "“Stond niet boven Anna.”");
  assert.match(
    block,
    /^“Stond niet boven Anna\.” betekent hetzelfde als “Stond onder Anna\.”, want twee personen staan nooit in dezelfde rij\. Voor links en rechts geldt hetzelfde, met kolommen\.$/,
  );
  const beforeLinks = block.split("Voor links")[0] ?? "";
  assert.doesNotMatch(beforeLinks, /naast|links|rechts|dezelfde kolom/);
});

// --- Inleiding -------------------------------------------------------------------------

test("UI-RULES: de inleiding zegt dat elke puzzel precies één oplossing heeft en zonder gokken op te lossen is (V-UNIQUE, V-LOGIC)", () => {
  const intro = textOf(PAGE.split("<h2")[0] ?? "");
  assert.match(intro, /Elke puzzel heeft precies één oplossing, en die vind je zonder te gokken\./);
  assert.match(intro, /Staat iedereen goed, dan weet je wie de moordenaar is\./);
});

// --- T-1: onafhankelijk orakel voor de voorbeeldzinnen ---------------------------------

// Letterlijk uit de vertaaltabel van §4.3 en de lijsten van §2.5, zonder de code van de site.
const NAMES = [
  "Ben", "Bas", "Daan", "Sem", "Lucas", "Milan", "Thijs", "Ruben", "Jeroen", "Tim", "Lars", "Bram", "Koen", "Joost", "Pieter", "Wouter", "Henk", "Kees", "Frank", "Victor",
  "Anna", "Eva", "Emma", "Julia", "Sophie", "Lotte", "Sanne", "Fleur", "Iris", "Noor", "Lisa", "Femke", "Marieke", "Ingrid", "Petra", "Esther", "Karin", "Maud", "Tess", "Roos",
];
const ROOMS_DE = ["Woonkamer", "Keuken", "Eetkamer", "Slaapkamer", "Badkamer", "Hal", "Bibliotheek", "Speelkamer", "Kelder", "Wijnkelder", "Serre", "Garage", "Werkkamer", "Logeerkamer", "Bar", "Biljartkamer", "Balzaal"];
const ROOMS_HET = ["Kantoor", "Atelier", "Washok"];
const name = `(?:${NAMES.join("|")})`;
const room = `(?:de (?:${ROOMS_DE.join("|")})|het (?:${ROOMS_HET.join("|")}))`;
const objects = `(?:${[...BLOCKING, ...OCCUPIABLE].join("|")})`;
const rank = "(?:bovenste|onderste|tweede|derde|vierde|vijfde|zesde|zevende|achtste|negende|tiende)";
const count = "(?:één|twee|drie|vier|vijf|zes|zeven|acht|negen|tien)";
const n = "(?: niet)?";

const SENTENCE_PATTERNS: Array<[id: string, pattern: RegExp]> = [
  ["C-ROOM", new RegExp(`^Was${n} in ${room}\\.$`)],
  ["C-ON", new RegExp(`^(?:Zat${n} op een (?:stoel|bank|kruk)|Zat${n} in een fauteuil|Lag${n} in een bed|Stond${n} op een tapijt|Stond${n} in een plas)\\.$`)],
  ["C-BESIDE", new RegExp(`^Stond${n} naast een ${objects}\\.$`)],
  ["C-ROW", new RegExp(`^Stond${n} in de ${rank} rij\\.$`)],
  ["C-COL", new RegExp(`^Stond${n} in de (?:linkerkolom|rechterkolom|${rank} kolom)\\.$`)],
  ["C-ROOM-CORNER", new RegExp(`^Stond${n} in een hoek van de kamer\\.$`)],
  ["C-ALONE", new RegExp(`^Was${n} alleen\\.$`)],
  ["C-WITH", new RegExp(`^Was${n} samen met ${name}\\.$`)],
  ["C-ALONE-WITH", new RegExp(`^Was${n} alleen met ${name}\\.$`)],
  ["C-WITH-GENDER", new RegExp(`^Was${n} samen met een (?:man|vrouw)\\.$`)],
  ["C-DIR", new RegExp(`^Stond${n} (?:boven|onder|links van|rechts van) ${name}\\.$`)],
  ["C-OFFSET", new RegExp(`^Stond${n} precies ${count} (?:rij|rijen|kolom|kolommen) (?:boven|onder|links van|rechts van) ${name}\\.$`)],
  ["R-KILL-1", /^Was alleen met de moordenaar\.$/],
];

test("UI-RULES: elke voorbeeldzin past op een rij van de vertaaltabel van §4.3, met namen en kamers uit de lijsten (onafhankelijk orakel, T-1)", () => {
  const examples = [...PAGE.matchAll(/<span class="clue-example">([^<]*)<\/span>/g)].map((match) => match[1] ?? "");
  assert.ok(examples.length >= 10);
  for (const example of examples) {
    assert.ok(
      SENTENCE_PATTERNS.some(([, pattern]) => pattern.test(example)),
      `"${example}" past op geen rij van de vertaaltabel`,
    );
  }
});

test("UI-RULES: het orakel weigert bijna-goede zinnen (bewijs dat de controle iets vangt, T-1)", () => {
  const wrong = [
    "Stond bovenop Anna.",
    "Stond boven Anna",
    "Was niet samen met vrouw.",
    "Stond naast de plant.",
    "Stond naast een stoeltje.",
    "Was samen met Eva en Bas.",
    "Stond in een hoek.",
    "Was in Keuken.",
    "Stond precies 2 rijen boven Anna.",
    "Stond precies twee rijen bij Anna.",
    "Stond in de eerste rij.",
  ];
  for (const sentence of wrong) {
    assert.ok(!SENTENCE_PATTERNS.some(([, pattern]) => pattern.test(sentence)), `"${sentence}" hoort af te vallen`);
  }
});

test("UI-RULES: de voorbeeldzinnen van de pagina raken minstens de rijen C-ALONE, C-WITH, C-ALONE-WITH, C-WITH-GENDER, C-DIR, C-OFFSET, C-BESIDE, C-ROOM-CORNER en R-KILL-1 (T-1)", () => {
  const examples = [...PAGE.matchAll(/<span class="clue-example">([^<]*)<\/span>/g)].map((match) => match[1] ?? "");
  const hit = new Set(SENTENCE_PATTERNS.filter(([, pattern]) => examples.some((example) => pattern.test(example))).map(([id]) => id));
  for (const id of ["C-ALONE", "C-WITH", "C-ALONE-WITH", "C-WITH-GENDER", "C-DIR", "C-OFFSET", "C-BESIDE", "C-ROOM-CORNER", "R-KILL-1"]) {
    assert.ok(hit.has(id), `geen voorbeeldzin voor ${id}`);
  }
});
