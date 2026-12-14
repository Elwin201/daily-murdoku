# Golden fixtures voor de verifier

Handgemaakte puzzels met een bekende oplossing en een bekende moordenaar (spec §7, "Golden"). Ze zijn de vaste
regressieset van de onafhankelijke verifier (spec §6.3): de verifier moet bij elke puzzel precies de bekende
oplossing en de bekende moordenaar vinden. De tests staan in `src/verifier/golden.test.ts`; ze lezen de fixtures in
met `src/verifier/golden-fixtures.ts`.

Dit zijn **data**, geen gedeelde code. Generator en solver gebruiken deze map niet (spec S-2).

## Waar deze set wel en niet voor is

- **Wel:** V-STRUCT, V-CLUE-WELLFORMED, V-CLUE-PER-PERSON, V-CLUE-NO-REVEAL, V-SOLVABLE, V-UNIQUE, V-KILLER,
  V-CLUE-TRUE en V-CLUE-INFORMATIVE. Samen dekken de fixtures elk clue-type uit de catalogus (spec §4.2), met
  ontkende en globale clues.
- **Ook:** V-LOGIC en V-DIFFICULTY voor de graad `makkelijk`, met fixtures die slagen en één die zakt (zie
  hieronder).
- **Niet:** V-MINIMAL. Daar stelt deze set geen eis aan.

### Het veld `difficulty` beweert iets

Elke fixture heeft `difficulty: "makkelijk"`. De verifier beoordeelt die graad met zijn eigen denkstappen (spec
§6.2, S-4): een puzzel is `makkelijk` als denkstappen van hoogstens **twee** clues (`k = 2`), plus de rij- en
kolomstappen, hem volledig oplossen (D-3). Dan haalt hij V-LOGIC en V-DIFFICULTY; anders haalt hij ze allebei niet.
Er is geen lagere graad dan `makkelijk` (D-5): een puzzel die al met één clue per stap op te lossen is, haalt
V-DIFFICULTY ook.

| Fixture | Opgelost met `k = 1` | Opgelost met `k = 2` | Opgelost met `k = 3` | V-LOGIC en V-DIFFICULTY |
|---|---|---|---|---|
| `tuinhuis-4x4` | ja | ja | ja | `passed` |
| `landhuis-6x6` | ja | ja | ja | `passed` |
| `feest-6x6` | nee | ja | ja | `passed`: de fixture die precies `k = 2` vraagt |
| `atelier-6x6` | nee | nee | ja | **`failed`**: de negatieve fixture |

`atelier-6x6` blijft `makkelijk` heten, maar is het niet: hij heeft een denkstap met drie clues nodig. Zo bewijst de
set ook dat de verifier een te moeilijke puzzel afkeurt (spec §7, Moeilijkheid). Er zijn geen fixtures voor
`gemiddeld` en `moeilijk`: die graden beoordeelt de verifier nog niet (S-4, D-4).

Per fixture staan de denkstappen in `<naam>.md`, onder **"Denkstappen (k = 2)"**:

- bij een fixture die slaagt een genummerde lijst denkstappen tot elke persoon één cel heeft. Elke stap noemt de
  gebruikte clues (hoogstens twee) of de ene rij of kolom. Zo'n lijst is een bewijs dat de puzzel `makkelijk` is:
  een denkstap streept alleen weg en blijft geldig als er later meer weg is, dus wat de verifier aan het eind
  overhoudt, is hoogstens wat de lijst overhoudt;
- bij `atelier-6x6` de mogelijke cellen waarop `k = 2` vastloopt, en de stap met drie clues die verder komt. De test
  vergelijkt die tabel met de uitkomst van de verifier.

De sectie "Deductie" bij elke fixture is iets anders: een redenering van een mens die laat zien dat de oplossing
uniek is. Ze gebruikt vrij telwerk over kamers en ketens van gevolgtrekkingen, en is dus geen bewijs dat de puzzel
`makkelijk` is.

### Geen eis op minimaliteit

Een clue mag overbodig zijn. Elke verdachte heeft minstens één clue (R-CLUE-0), ook als de rest van de puzzel zijn
plek al vastlegt. Per fixture is wel van **één** clue vastgelegd dat hij nodig is (zie hieronder).

## Bestanden per fixture

| Bestand | Inhoud |
|---|---|
| `<naam>.puzzle.json` | De puzzel, in het puzzelformaat (spec §6.5) |
| `<naam>.solution.json` | De bekende oplossing, in het oplossingsformaat (spec §6.5) |
| `<naam>.golden.json` | De bekende moordenaar en de twee mutaties (zie hieronder) |
| `<naam>.md` | Plattegrond, clues als zin, oplossing, de handgeschreven deductie en de denkstappen met `k = 2` |

`<naam>.golden.json` heeft vier velden:

| Veld | Betekenis |
|---|---|
| `killer` | De naam van de bekende moordenaar (R-KILL-2) |
| `neededClue` | Een clue die nodig is voor de uniciteit. Zonder die clue heeft de puzzel meer dan één oplossing |
| `alternativeSolution` | Een met de hand uitgewerkte tweede oplossing die geldt zodra `neededClue` wegvalt. In de puzzel zelf is `neededClue` de enige clue die haar afkeurt |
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

Elke fixture heeft daarnaast de moordregel R-KILL-1 als enige clue van het slachtoffer (R-CLUE-0).

De namen van personen en kamers komen uit de lijsten van spec §2.5. Dat is hier een keuze, geen eis: R-NAME-2 is een
publicatiepoort en geldt niet voor fixtures. Cellen staan overal als `[r, c]`, vanaf 0 geteld, met rij 0 bovenaan en
kolom 0 links (R-GRID-3).

## Een fixture toevoegen of wijzigen

1. Reken de puzzel eerst met de hand door en schrijf de deductie op in `<naam>.md`.
2. Kies een nodige clue en werk de alternatieve oplossing uit; kies een clue om om te draaien.
3. Reken de denkstappen met `k = 2` na (spec §6.2) en schrijf ze op onder "Denkstappen (k = 2)" in `<naam>.md`.
   Zet het kleinste aantal clues per stap waarmee de puzzel op te lossen is in `MIN_CLUES` in
   `src/verifier/golden.test.ts`. Zakt de fixture als `makkelijk`, zet hem dan ook in `NOT_EASY` in
   `src/verifier/golden-mutaties.test.ts`.
4. Draai `npm test`: de tests in `src/verifier/golden.test.ts` lopen vanzelf over elke `*.puzzle.json` in deze map.
5. Werk de tabellen hierboven bij.
