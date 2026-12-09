# Specificatie: Murdoku-regels voor Daily Murdoku

| | |
|---|---|
| Status | **Concept**: ter review, nog niet goedgekeurd |
| Versie | 0.1 |
| Datum | 2026-12-09 |
| Doel | Eenduidige, testbare definitie van een geldige Murdoku-puzzel, zodat generator, solver en tests hetzelfde contract delen |

Elke regel heeft een ID (bijvoorbeeld `R-PLACE-1`). Code en tests verwijzen naar die ID's, zodat je per regel kunt nagaan waar hij is geïmplementeerd en getest. De woorden MOET, MAG en MAG NIET hebben hun gewone, strikte betekenis.

---

## 1. Achtergrond en bronnen

Murdoku is een logische puzzel van Manuel Garand: sudoku-plaatsingslogica in een moordmysterie. De speler plaatst een slachtoffer en een aantal verdachten op een plattegrond met kamers en objecten. Dat gebeurt op basis van één plaatsingsregel en een set aanwijzingen (clues). Wie uiteindelijk alleen met het slachtoffer in een kamer staat, is de moordenaar.

Er bestaat geen openbare officiële regeltekst. De officiële site citeert alleen de plaatsingsregel. De overige regels zijn afgeleid uit secundaire bronnen die het onderling eens zijn. Waar bronnen verschillen, maakt deze spec een **expliciete keuze** (gemarkeerd met *Keuze*).

| Bron | Type | Gebruikt voor |
|---|---|---|
| [murdoku.com/book](https://murdoku.com/book) | Officieel | "there's only one person per row and per column", 9×9-raster, kamers en objecten |
| [murdoku.com/print](https://murdoku.com/print) | Officieel | Rastergroottes 6×6 tot en met 16×16 |
| [murdoku.com/errata](https://murdoku.com/errata) | Officieel | Sommige objecten (plant, piano, cactus) zijn niet te bezetten; "beside a window" = "in front of a window" |
| [murdokuonline.org/how-to-play](https://murdokuonline.org/how-to-play/) | Secundair | Slachtoffer telt mee in de rij/kolom-regel; N personen op N×N; de kamer van het slachtoffer bevat precies twee personen |
| [allthings.how](https://allthings.how/murdoku-explained-how-the-murder-mystery-sudoku-puzzle-works/) | Secundair | "Beside" = orthogonaal en in dezelfde kamer |
| [fjmartincampo.com](https://www.fjmartincampo.com/blog/2026/murdoku/) | Secundair | Lijst van te bezetten en blokkerende objecten |
| [sudokumurder.com](https://sudokumurder.com/murdoku/) | Secundair | Moordenaarsregel; een goede puzzel heeft één oplossing |
| [github.com/jwag789/murdoku](https://github.com/jwag789/murdoku) | Onafhankelijke implementatie | Referentiemodel voor objecten, clue-typen en een solver met alleen deductie |

---

## 2. Domeinmodel

### 2.1 Raster
- **R-GRID-1**: Het raster is vierkant: `N × N` cellen.
- **R-GRID-2**: Toegestane `N` voor Daily Murdoku: `6 ≤ N ≤ 9` (*Keuze*: zie open vraag V1).
- **R-GRID-3**: Een cel heeft coördinaten `(r, c)` met `0 ≤ r, c < N`. Rij 0 is de bovenste rij (noord) en kolom 0 de linkerkolom (west). In de UI tonen we 1-gebaseerd `R1C1`, net als de officiële errata.

### 2.2 Kamers
- **R-ROOM-1**: Elke cel hoort bij precies één kamer.
- **R-ROOM-2**: Elke kamer is orthogonaal samenhangend: elke cel van de kamer is te bereiken via buurcellen boven, onder, links of rechts binnen dezelfde kamer (*Keuze*).
- **R-ROOM-3**: Elke kamer heeft een unieke naam.
- **R-ROOM-4**: Er zijn minstens 2 kamers.

### 2.3 Objecten
Een cel bevat nul of één object. Elk objecttype is ofwel **bezetbaar** (een persoon mag erop zitten, liggen of staan) ofwel **blokkerend** (geen persoon mogelijk).

- **R-OBJ-1**: Een persoon MAG NIET in een cel met een blokkerend object staan.
- **R-OBJ-2**: Een persoon MAG in een lege cel of in een cel met een bezetbaar object staan.
- **R-OBJ-3**: Een object dat meerdere cellen beslaat (bijvoorbeeld een tafel van 2 cellen) wordt per cel vastgelegd. Al die cellen liggen in dezelfde kamer.

Catalogus v1 (*Keuze*, gebaseerd op errata, fjmartincampo en jwag789):

| Bezetbaar | Blokkerend |
|---|---|
| stoel, fauteuil, bank, kruk, bed, tapijt, plas | tafel, plant, cactus, kast/boekenplank, tv, piano, haard, standbeeld, ton, bureau |

### 2.4 Personen
- **R-PERS-1**: Een puzzel heeft precies `N` personen: **1 slachtoffer** en **`N − 1` verdachten**.
- **R-PERS-2**: Elke persoon heeft een unieke naam, een geslacht (`m` of `v`) en een rol (`victim` of `suspect`). Het geslacht is nodig voor clues als "met een vrouw".

---

## 3. Oplossingsregels

Een **oplossing** is een toewijzing van precies één cel aan elke persoon.

- **R-PLACE-1**: Elke rij bevat precies één persoon. Het slachtoffer telt mee.
- **R-PLACE-2**: Elke kolom bevat precies één persoon. Het slachtoffer telt mee.
- **R-PLACE-3**: Twee personen staan nooit in dezelfde cel. Dit volgt uit R-PLACE-1 en R-PLACE-2, maar wordt apart getest.
- **R-PLACE-4**: Elke persoon staat in een bezetbare cel (R-OBJ-1).

Bronnen zeggen "maximaal één per rij/kolom". Met `N` personen op `N` rijen betekent dat volgens het duivenhokprincipe precies één. Gevolg: twee personen zijn nooit orthogonale buren, alleen diagonale.

- **R-KILL-1**: De kamer van het slachtoffer bevat **precies twee personen**: het slachtoffer en één verdachte.
- **R-KILL-2**: Die verdachte is **de moordenaar**. De moordenaar wordt dus niet vooraf gegeven, maar volgt uit de oplossing.
- **R-KILL-3**: Andere kamers MOGEN elk aantal personen bevatten, ook nul, tenzij een clue iets anders zegt.

---

## 4. Clues

Elke persoon heeft nul of meer clues. Daarnaast kunnen er **globale clues** zijn, die niet aan één persoon hangen. Een clue is een predicaat over de oplossing en MOET waar zijn in de oplossing.

- **R-CLUE-1**: Elke clue in een puzzel is waar in de (enige) oplossing.
- **R-CLUE-2**: Elke clue heeft een formele definitie (hieronder) én een vaste Nederlandse zin. Er is geen vrije tekst: tekst en logica komen uit dezelfde definitie.
- **R-CLUE-3**: Een clue MAG NIET per definitie onvervulbaar zijn. Zo is "X staat naast persoon Y" onmogelijk door R-PLACE-1/2 en dus verboden.

### 4.1 Begrippen

| Begrip | Definitie |
|---|---|
| `room(p)` | De kamer van de cel van persoon `p` |
| `orthNeighbours(cel)` | De cellen direct boven, onder, links en rechts |
| **naast** (beside) | Cel `b` ligt naast cel `a` als `b ∈ orthNeighbours(a)` **én** `room(b) = room(a)`. Diagonaal telt niet (*Keuze*, conform allthings.how en jwag789) |
| **noord van** | Rijindex strikt kleiner, kolom maakt niet uit. Zuid, oost en west werken analoog (*Keuze*: zie V3) |
| **alleen** | De persoon is de enige in zijn kamer |
| **met X** | De persoon en X staan in dezelfde kamer |
| **hoek van een kamer** | Een cel met aan één verticale en één horizontale zijde een muur of de rand van het raster (jwag789) |

### 4.2 Clue-catalogus v1

`p` = de persoon bij wie de clue hoort. Elke clue heeft ook een ontkende vorm ("niet …"), tenzij anders vermeld.

| ID | Type | Formeel | Voorbeeldzin |
|---|---|---|---|
| C-ROOM | In kamer | `room(p) = K` | "Was in de keuken." |
| C-ON | Op object | `object(cel(p)) = O` (O bezetbaar) | "Zat in een fauteuil." |
| C-BESIDE | Naast object | `∃ cel b naast cel(p)` met `object(b) = O` | "Stond naast een plant." |
| C-ROW / C-COL | Vaste rij/kolom | `rij(p) = k` (alleen eerste of laatste, of een rangtelwoord) | "Stond in de onderste rij." |
| C-ROOM-CORNER | Hoek van de kamer | `cel(p)` is een hoek van `room(p)` | "Stond in een hoek van de kamer." |
| C-ALONE | Alleen | `#personen in room(p) = 1` | "Was alleen." |
| C-WITH | Met persoon | `room(p) = room(q)` | "Was met Bas." |
| C-WITH-GENDER | Met geslacht | `∃ q ≠ p`: `room(q) = room(p)` en `geslacht(q) = g` | "Was met een vrouw." |
| C-DIR | Richting | `rij(p) < rij(q)` (noord), enzovoort | "Stond noordelijk van Anna." |
| C-OFFSET | Exacte afstand | `rij(q) − rij(p) = k` of `kol(q) − kol(p) = k` | "Stond precies twee rijen noordelijk van Anna." |
| G-COUNT-ROOM | Globaal: aantal in kamer | `#personen in K = k` | "Er waren precies twee mensen in de bar." |
| G-EMPTY-ROOM | Globaal: lege kamer | `#personen in K = 0` | "Niemand was in de garage." |
| G-NO-EMPTY | Globaal: geen lege kamer | `∀ K: #personen in K ≥ 1` (geen ontkende vorm) | "Er was geen lege kamer." |

Het slachtoffer heeft zelf altijd de impliciete clue R-KILL-1 ("was alleen met de moordenaar"). Het MAG daarnaast gewone clues hebben.

---

## 5. Geldigheid van een puzzel

Een puzzel is **geldig** als en alleen als aan alle onderstaande eisen is voldaan. Dit zijn de eisen die de tests afdwingen.

- **V-STRUCT**: Het raster, de kamers, de objecten en de personen voldoen aan R-GRID, R-ROOM, R-OBJ en R-PERS.
- **V-SOLVABLE**: Er bestaat minstens één oplossing die voldoet aan R-PLACE, R-KILL en alle clues.
- **V-UNIQUE**: Er bestaat **precies één** zo'n oplossing.
- **V-KILLER**: In die oplossing is de moordenaar eenduidig bepaald. Dit volgt uit V-UNIQUE en R-KILL, maar wordt apart getest.
- **V-LOGIC**: De oplossing is te vinden met **alleen deductie, zonder gokken**. Een vastgelegde set deductieregels (§6.2) lost de puzzel volledig op. Alle secundaire bronnen noemen dit als kenmerk van een goede Murdoku.
- **V-CLUE-TRUE**: Elke clue is waar in de oplossing (R-CLUE-1).
- **V-CLUE-WELLFORMED**: Elke clue verwijst naar een bestaande persoon, kamer of objecttype en is niet per definitie onvervulbaar (R-CLUE-3).

Wenselijk maar niet verplicht:
- **V-MINIMAL** (*Keuze*: zie V4): als je één willekeurige clue weglaat, is de oplossing niet meer uniek. Er zijn dus geen overbodige clues.

---

## 6. Generator en solver: contract

### 6.1 Generator
- **G-1**: De generator is **deterministisch**: `generate(seed)` geeft voor dezelfde seed en dezelfde versie altijd dezelfde puzzel.
- **G-2**: De dagelijkse seed wordt afgeleid van de datum: `seed = "daily-murdoku:" + YYYY-MM-DD` (tijdzone: zie V2).
- **G-3**: De generator publiceert alleen een puzzel die door de **onafhankelijke verifier** (§6.3) als geldig is beoordeeld. Bij afkeuring probeert hij een afgeleide seed (`seed + ":" + poging`), tot een maximum aantal pogingen. Lukt het dan nog niet, dan faalt hij hard en publiceert hij niets.
- **G-4**: De puzzel en zijn oplossing worden opgeslagen in een versie-gebonden, serialiseerbaar formaat (JSON met schema). De client krijgt de oplossing **niet** mee; controle gebeurt op de server of met een hash.

### 6.2 Deductie-solver (V-LOGIC)
Deze solver werkt alleen met domeinreductie: hij houdt per persoon de verzameling mogelijke cellen bij en strept cellen weg met vaste regels:
1. Blokkerende cellen eruit (R-OBJ-1).
2. Unaire clues: per persoon cellen eruit die de clue schenden.
3. Rij/kolom: staat een persoon vast, dan gaat zijn rij en kolom weg bij alle anderen.
4. Verborgen enkelvoud: kan een rij of kolom nog maar door één persoon gevuld worden, dan staat die persoon in die rij of kolom.
5. Relationele clues: een cel blijft alleen over als er een compatibele cel bij de partner bestaat (arc consistency).
6. Kamertellingen: R-KILL-1, G-COUNT-ROOM en verwante clues als telbeperkingen.

Lost hij de puzzel niet volledig op, dan geldt de puzzel als "vereist gokken" en is V-LOGIC niet gehaald. De set deductieregels heeft een versie: een strengere of ruimere set verandert het moeilijkheidsniveau.

### 6.3 Onafhankelijke verifier (V-UNIQUE)
- **S-1**: Een **tweede, zo eenvoudig mogelijke** implementatie: backtracking die personen één voor één op een bezetbare cel in een nog vrije rij en kolom zet. Pas bij een volledige plaatsing controleert hij R-KILL en alle clues. Hij telt de oplossingen en stopt bij 2.
- **S-2**: De verifier deelt **geen** code met de generator of de deductie-solver. Alleen het puzzelformaat en de clue-predicaten mogen gedeeld zijn, en die hebben hun eigen tests. Zo kan een bug in de generator zichzelf niet goedkeuren.
- **S-3**: Is de deductie-oplossing niet gelijk aan de oplossing van de verifier, dan is dat een fout en wordt de puzzel afgekeurd.

---

## 7. Teststrategie

| Niveau | Wat | Hoe |
|---|---|---|
| Unit | Elk clue-predicaat (C-*, G-*) in waar, onwaar en randgevallen; begrippen uit §4.1 (naast over een kamermuur, hoeken, randen) | `node:test`, tabelgedreven per regel-ID |
| Unit | Validatie: elke R- en V-regel heeft minstens één **ongeldige** fixture die precies die regel schendt | Handgemaakte puzzel-fixtures in JSON |
| Golden | Een set handgemaakte puzzels met bekende oplossing en moordenaar | Solver en verifier moeten exact die oplossing vinden |
| Property-based | Voor ≥ 1000 willekeurige seeds per `N`: de gegenereerde puzzel haalt alle V-eisen | `fast-check`; seeds van mislukte runs worden golden fixtures |
| Kruiscontrole | Deductie-solver en brute-force verifier geven dezelfde oplossing | Onderdeel van de property-test |
| Determinisme | Dezelfde seed geeft een bytegelijke puzzel; vaste snapshots voor een paar datums | Snapshottest |
| Mutatie | Een willekeurige clue weglaten of omdraaien moet uniciteit of geldigheid detecteerbaar breken | Bewijst dat de tests werkelijk iets controleren |
| Pipeline-poort | De puzzels voor de komende 30 dagen worden in CI gegenereerd en geverifieerd vóór een deploy | Job in `pipeline.yml` |
| E2E | Een speler kan de puzzel van vandaag oplossen in de browser; een foute plaatsing wordt niet als opgelost gemeld | Playwright tegen de preview-URL |

---

## 8. Open vragen (beslissing nodig)

| # | Vraag | Voorstel |
|---|---|---|
| V1 | Welke rastergroottes? Vast per dag of per weekdag oplopend (ma 6×6 … zo 9×9)? | Begin met **vast 6×6**, daarna oplopend |
| V2 | Welke tijdzone bepaalt de "dag"? | **Europe/Amsterdam** |
| V3 | Betekent "noord van" "in een hogere rij, elke kolom" of "recht erboven"? | Elke kolom (jwag789), en dit expliciet uitleggen in de spelregels van de app |
| V4 | Is V-MINIMAL (geen overbodige clues) verplicht? | **Ja**: het maakt puzzels eleganter en is goed te testen |
| V5 | Moeten puzzels zonder gokken oplosbaar zijn (V-LOGIC), of is uniciteit genoeg? | **Ja, verplicht**: dat is waar een speler op rekent |
| V6 | Variantregels uit de boeken (bijvoorbeeld rollen, meerdere rasters, "voor/achter")? | **Niet in v1**; later als uitbreiding met eigen regel-ID's |
| V7 | Taal van de app en de clues? | Nederlands, met clue-teksten uit één vertaaltabel zodat Engels later kan |

---

## 9. Buiten scope v1
- Variantregels (§8 V6), meerdere rasters per zaak, kenmerken als hoed of bril.
- Clues over ramen en deuren (de errata noemt "in front of a window", maar zonder definitie).
- Moeilijkheidsgraden anders dan via `N` en de set deductieregels.
