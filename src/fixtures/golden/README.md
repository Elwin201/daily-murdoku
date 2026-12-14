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
- **Niet:** V-LOGIC, V-DIFFICULTY en V-MINIMAL. Daar stelt deze set geen eis aan.

### Het veld `difficulty` beweert hier niets

Elke fixture heeft `difficulty: "makkelijk"`, omdat het formaat een waarde verplicht (D-1) en `makkelijk` de enige
waarde is die v1 publiceert. De waarde **zegt niets over de werkelijke moeilijkheid** van de puzzel: V-DIFFICULTY
wordt voor deze set niet gecontroleerd, en geen fixture is met de denkstappen van een graad (spec §6.2, §6.4)
nagerekend.

**Gebruik deze set dus niet als bewijs van moeilijkheid**, en ook niet als de golden set per graad. Die stelt de
story van de deductie-solver apart samen.

De deductie bij elke fixture is een redenering van een mens die laat zien dat de oplossing uniek is. Ze gebruikt
vrij telwerk over kamers en ketens van gevolgtrekkingen, en is dus óók geen bewijs dat de puzzel `makkelijk` is.

### Geen eis op minimaliteit

Een clue mag overbodig zijn. Elke verdachte heeft minstens één clue (R-CLUE-0), ook als de rest van de puzzel zijn
plek al vastlegt. Per fixture is wel van **één** clue vastgelegd dat hij nodig is (zie hieronder).

## Bestanden per fixture

| Bestand | Inhoud |
|---|---|
| `<naam>.puzzle.json` | De puzzel, in het puzzelformaat (spec §6.5) |
| `<naam>.solution.json` | De bekende oplossing, in het oplossingsformaat (spec §6.5) |
| `<naam>.golden.json` | De bekende moordenaar en de twee mutaties (zie hieronder) |
| `<naam>.md` | Plattegrond, clues als zin, oplossing en de handgeschreven deductie |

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
3. Draai `npm test`: de tests in `src/verifier/golden.test.ts` lopen vanzelf over elke `*.puzzle.json` in deze map.
4. Werk de tabel hierboven bij.
