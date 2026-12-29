# Golden fixtures voor de verifier

Handgemaakte puzzels met een bekende oplossing en een bekende moordenaar (spec §7, "Golden"). Ze zijn de vaste
regressieset van de onafhankelijke verifier (spec §6.3): de verifier moet bij elke puzzel precies de bekende
oplossing en de bekende moordenaar vinden. De tests staan in `src/verifier/golden.test.ts`; ze lezen de fixtures in
met `src/verifier/golden-fixtures.ts`.

`villa-6x6` is niet helemaal met de hand gemaakt: het bord en de clues komen uit een kandidaat van een prototype van
de generator, en de deductie en de alternatieve oplossing zijn daarna stap voor stap nagelopen (zie `villa-6x6.md`).

Dit zijn **data**, geen gedeelde code. De code van generator en solver gebruikt deze map niet (spec S-2). De
tests van de deductie-solver (`src/solver/solve.test.ts` en `solve-kruiscontrole.test.ts`) lezen dezelfde fixtures
wel in: solver en verifier moeten exact dezelfde oplossing vinden (spec §7, "Golden"; S-3). De tests van de
generator (`src/generator/*.test.ts`) gebruiken het bord en de oplossing van elke fixture als invoer voor de
kandidaatclues.

De golden fixtures zijn ook de **testpuzzels van de preview-site** (spec UI-PREVIEW): een preview-build maakt van
elke `<naam>.puzzle.json` in deze map een pagina met bord en dossier, en zet een link ernaar op de startpagina
(UI-INDEX). Zie "Op de preview-site" hieronder.

## Waar deze set wel en niet voor is

- **Wel:** V-STRUCT, V-CLUE-WELLFORMED, V-CLUE-PER-PERSON, V-CLUE-NO-REVEAL, V-SOLVABLE, V-UNIQUE, V-KILLER,
  V-CLUE-TRUE en V-CLUE-INFORMATIVE. Samen dekken de fixtures elk clue-type uit de catalogus (spec §4.2), met
  ontkende en globale clues.
- **Ook:** V-LOGIC, V-DIFFICULTY en V-MINIMAL voor de graden `makkelijk` en `gemiddeld`, met fixtures die slagen en
  één die als `makkelijk` zakt (zie hieronder).

### Het veld `difficulty` beweert iets

Elke fixture heeft `difficulty: "makkelijk"`, behalve `villa-6x6`: die is `gemiddeld`. De verifier beoordeelt de graad
met zijn eigen denkstappen (spec §6.2, S-4):

- een puzzel is `makkelijk` als denkstappen van hoogstens **twee** clues (`k = 2`), plus de rij- en kolomstappen, hem
  volledig oplossen (D-3). Dan haalt hij V-LOGIC en V-DIFFICULTY; anders haalt hij ze allebei niet. Er is geen lagere
  graad dan `makkelijk` (D-5): een puzzel die al met één clue per stap op te lossen is, haalt V-DIFFICULTY ook;
- een puzzel is `gemiddeld` als denkstappen van hoogstens **drie** clues (`k = 3`) hem volledig oplossen, en die van
  hoogstens twee niet (D-6). Lossen drie clues hem op, dan haalt hij V-LOGIC; lossen twee clues hem ook al op, dan haalt
  hij V-DIFFICULTY niet (D-5).

| Fixture | `difficulty` | Opgelost met `k = 1` | Opgelost met `k = 2` | Opgelost met `k = 3` | V-LOGIC en V-DIFFICULTY | V-MINIMAL |
|---|---|---|---|---|---|---|
| `tuinhuis-4x4` | `makkelijk` | ja | ja | ja | `passed` | `passed` |
| `landhuis-6x6` | `makkelijk` | ja | ja | ja | `passed` | `passed` |
| `feest-6x6` | `makkelijk` | nee | ja | ja | `passed`: de fixture die precies `k = 2` vraagt | `passed` |
| `atelier-6x6` | `makkelijk` | nee | nee | ja | **`failed`**: de negatieve fixture | `notChecked` |
| `villa-6x6` | `gemiddeld` | nee | nee | ja | `passed`: de gemiddelde fixture | `passed` |

`atelier-6x6` blijft `makkelijk` heten, maar is het niet: hij heeft een denkstap met drie clues nodig. Zo bewijst de
set ook dat de verifier een te moeilijke puzzel afkeurt (spec §7, Moeilijkheid). De negatieve gevallen voor
`gemiddeld` (te makkelijk, te moeilijk, een overbodige clue) staan in `src/verifier/verify-gemiddeld.test.ts`. Er is
geen fixture voor `moeilijk`: die graad beoordeelt de verifier nog niet (S-4, D-4).

Per fixture staan de denkstappen in `<naam>.md`, onder **"Denkstappen (k = 2)"**, en bij `villa-6x6` onder
**"Denkstappen (k = 3)"**:

- bij een fixture die slaagt een genummerde lijst denkstappen tot elke persoon één cel heeft. Elke stap noemt de
  gebruikte clues (hoogstens de `k` van de graad) of de ene rij of kolom. Zo'n lijst is een bewijs dat de puzzel met
  die `k` op te lossen is: een denkstap streept alleen weg en blijft geldig als er later meer weg is, dus wat de
  verifier aan het eind overhoudt, is hoogstens wat de lijst overhoudt;
- bij `atelier-6x6` en `villa-6x6` de mogelijke cellen waarop `k = 2` vastloopt, en de stap met drie clues die verder
  komt. De test vergelijkt die tabel met de uitkomst van de verifier.

De sectie "Deductie" bij elke fixture is iets anders: een redenering in gewone taal die laat zien dat de oplossing
uniek is. Ze gebruikt vrij telwerk over kamers en ketens van gevolgtrekkingen, en is dus geen bewijs van de graad.

### De fixtures die hun graad halen zijn minimaal

De verifier beoordeelt V-MINIMAL met dezelfde denkstappen (spec §5, S-4): een clue is overbodig als de puzzel
zonder die clue met de `k` van zijn graad nog volledig op te lossen is. Hij laat daarvoor elke clue van een
verdachte met minstens twee clues en elke globale clue één voor één weg. De enige clue van een verdachte blijft altijd staan
(R-CLUE-0), ook als de rest van de puzzel zijn plek al vastlegt, en de moordregel ook. V-MINIMAL wordt alleen
beoordeeld als V-DIFFICULTY gehaald is (besluit V36).

| Fixture | Clues die mogen worden weggelaten | Zonder die clue | V-MINIMAL |
|---|---|---|---|
| `tuinhuis-4x4` | Bram 0 en 1 | elk: twee oplossingen | `passed` |
| `landhuis-6x6` | globaal 0 en 1 | elk: twee oplossingen | `passed` |
| `feest-6x6` | Ruben 0 en 1, globaal 0 | elk: twee oplossingen | `passed` |
| `atelier-6x6` | Daan 0 en 1, Karin 0 en 1 | elk: twee oplossingen | `notChecked`: hij zakt op V-DIFFICULTY |
| `villa-6x6` | Esther 0 en 1, Noor 0 en 1, globaal 0 | elk: meer dan één oplossing | `passed` |

Elke clue die mag worden weggelaten, is in deze fixtures zelfs nodig voor de **uniciteit**: zonder die clue vindt
de zoektocht van de verifier (S-1) een tweede oplossing, en dan kunnen de denkstappen de puzzel nooit oplossen. Het
oordeel `passed` hangt hier dus niet af van de juistheid van de denkstappen. De tests staan in
`src/verifier/verify-minimal.test.ts`.

Een puzzel met een overbodige clue is geen aparte golden fixture. Zulke gevallen zijn mutaties in de tests: een
fixture met een clue erbij (een dubbele clue, een tweede globale clue of een nietszeggende clue).

## Bestanden per fixture

| Bestand | Inhoud |
|---|---|
| `<naam>.puzzle.json` | De puzzel, in het puzzelformaat (spec §6.5) |
| `<naam>.solution.json` | De bekende oplossing, in het oplossingsformaat (spec §6.5) |
| `<naam>.golden.json` | De bekende moordenaar en de twee mutaties (zie hieronder) |
| `<naam>.md` | Plattegrond, clues als zin, oplossing, de deductie en de denkstappen met de `k` van de graad |

`<naam>.golden.json` heeft vier velden:

| Veld | Betekenis |
|---|---|
| `killer` | De naam van de bekende moordenaar (R-KILL-2) |
| `neededClue` | Een clue die nodig is voor de uniciteit. Zonder die clue heeft de puzzel meer dan één oplossing |
| `alternativeSolution` | Een tweede oplossing die geldt zodra `neededClue` wegvalt: met de hand uitgewerkt, of bij `villa-6x6` uit het prototype en met de hand nagelopen. In de puzzel zelf is `neededClue` de enige clue die haar afkeurt |
| `flippedClue` | Een niet-ontkende clue van een verdachte. Vervang je hem door zijn ontkende vorm (R-CLUE-4), dan is de bekende oplossing niet meer de oplossing van de puzzel |

Een clue wordt aangewezen zoals `failingClues` dat doet: `{ "scope": "person", "person": "<naam>", "index": <i> }`
voor clue `i` van die persoon, of `{ "scope": "global", "index": <i> }` voor globale clue `i`. De index telt vanaf 0.

Beide mutaties laten de puzzel structureel geldig. `neededClue` is daarom nooit de enige clue van een verdachte
(R-CLUE-0).

## De fixtures

| Fixture | `N` | Moordenaar | Clue-typen |
|---|---|---|---|
| `tuinhuis-4x4` | 4 | Bram | C-BESIDE, C-WITH-GENDER, C-ROOM-CORNER (ontkend), C-OFFSET |
| `landhuis-6x6` | 6 | Lucas | C-BESIDE, C-ROOM, C-ON, C-COL, G-EMPTY-ROOM, G-COUNT-ROOM |
| `feest-6x6` | 6 | Joost | C-ON, C-BESIDE, C-WITH-GENDER (ontkend), C-ALONE-WITH, C-ROW, C-ROOM-CORNER, G-NO-EMPTY |
| `atelier-6x6` | 6 | Anna | C-OFFSET, C-DIR (ook ontkend), C-ALONE, C-WITH, C-ALONE-WITH (ontkend) |
| `villa-6x6` | 6 | Noor | C-ROOM, C-DIR (ontkend), C-ROW, C-ON, C-WITH-GENDER (ontkend), C-ROOM-CORNER (ontkend), C-ALONE-WITH (ontkend), G-EMPTY-ROOM (ontkend) |

Elke fixture heeft daarnaast de moordregel R-KILL-1 als enige clue van het slachtoffer (R-CLUE-0).

De namen van personen en kamers komen uit de lijsten van spec §2.5, en elke persoon heeft het geslacht dat de
namenlijst noemt. Voor de golden fixtures is dat een **eis** (UI-PREVIEW): het zijn de testpuzzels van de preview-site,
en alleen een kamer uit de kamerlijst heeft een lidwoord voor de clue-zinnen (T-4). R-NAME-2 zelf blijft een
publicatiepoort en geldt niet voor andere fixtures. De test staat in `src/test-puzzles.test.ts`. Cellen staan overal
als `[r, c]`, vanaf 0 geteld, met rij 0 bovenaan en kolom 0 links (R-GRID-3).

## Op de preview-site

Een preview-build (`VERCEL_ENV=preview`, spec UI-BUILD) leest deze map met `src/test-puzzles.ts` en maakt per fixture
de pagina `testpuzzels/<naam>.html`; de naam van de fixture is de titel (UI-HEAD). Een productiebuild leest deze map
niet en bevat geen testpuzzel en geen oplossing (G-4). Lokaal bekijk je de pagina's met `npm run build:preview` en
`npm run serve`.

De build leest elke puzzel en oplossing in met `parsePuzzle` en `parseSolution` en controleert ze met `validatePuzzle`
en `validateSolution`. Is een fixture niet in te lezen of niet geldig, ontbreekt zijn oplossing, of is er voor een
clue geen zin te maken (UI-CLUE-ERROR), dan **faalt de preview-build** met de naam van de fixture en het regel-ID. Dat
geldt ook voor een ontbrekende of ongeldige `difficulty` (V-DIFFICULTY, besluit V34). De build verifieert de puzzel
niet: `atelier-6x6`, die als `makkelijk` zakt, staat gewoon op de preview.

Naast de golden fixtures toont de preview de puzzels die de generator uit de testseeds maakt (besluit V58,
`src/generated-test-puzzles.ts`): de seed `preview:1` staat op `testpuzzels/preview-1.html`. Geef een fixture daarom
geen naam die zo'n pagina al heeft, zoals `preview-1` of `snapshot-1`: dan faalt de preview-build.

## Een fixture toevoegen of wijzigen

1. Reken de puzzel eerst met de hand door en schrijf de deductie op in `<naam>.md`.
2. Kies een nodige clue en werk de alternatieve oplossing uit; kies een clue om om te draaien.
3. Reken de denkstappen met de `k` van de graad na (spec §6.2) en schrijf ze op onder "Denkstappen (k = 2)" of
   "Denkstappen (k = 3)" in `<naam>.md`. Zet het kleinste aantal clues per stap waarmee de puzzel op te lossen is in
   `MIN_CLUES` in `src/verifier/golden.test.ts`, en een `gemiddeld`-fixture ook in `MEDIUM` daar. Zakt de fixture als
   `makkelijk`, zet hem dan ook in `NOT_EASY` in `src/verifier/golden-mutaties.test.ts`.
4. Een nieuwe fixture die V-DIFFICULTY haalt, is **minimaal** (V-MINIMAL): ga van elke clue van een verdachte met
   minstens twee clues en van elke globale clue na dat de puzzel zonder die clue niet meer met de `k` van de graad op
   te lossen is. Zet de fixture in `ON_LEVEL_GOLDEN` en zijn weglaatbare clues in `GOLDEN_OMITTABLE` in
   `src/verifier/verify-minimal.test.ts`. Een negatief geval voor V-MINIMAL is een mutatie in de tests, geen
   golden fixture.
5. Draai `npm test`: de tests in `src/verifier/golden.test.ts` lopen vanzelf over elke `*.puzzle.json` in deze map.
6. Werk de tabellen hierboven bij.
7. De fixture krijgt vanzelf een pagina op de preview-site. Gebruik alleen namen uit de lijsten van spec §2.5 en
   bekijk de pagina met `npm run build:preview` en `npm run serve`.
