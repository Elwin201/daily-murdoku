# Specificatie: Murdoku-regels voor Daily Murdoku

| | |
|---|---|
| Status | **v1.0**: review-opmerkingen en besluiten (§8) verwerkt |
| Versie | 1.9 |
| Datum | 2026-12-14 |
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
- **R-GRID-2**: In v1 is `N = 6` (besluit V1). Grotere rasters komen later; de code MOET `N` als parameter behandelen en geen 6 hardcoderen. Het puzzelformaat, de structurele validatie en de verifier accepteren elke `N ≥ 2`, zodat tests ook kleine rasters kunnen gebruiken. De generator dwingt in v1 `N = 6` af (besluit V8), en bij publicatie controleert de verifier dat de puzzel de rastergrootte van v1 heeft (G-3, besluit V26).
- **R-GRID-3**: Een cel heeft coördinaten `(r, c)` met `0 ≤ r, c < N`. Rij 0 is de bovenste rij en kolom 0 de linkerkolom. In de UI tonen we 1-gebaseerd `R1C1`, net als de officiële errata.

### 2.2 Kamers
- **R-ROOM-1**: Elke cel hoort bij precies één kamer.
- **R-ROOM-2**: Elke kamer is orthogonaal samenhangend: elke cel van de kamer is te bereiken via buurcellen boven, onder, links of rechts binnen dezelfde kamer (*Keuze*).
- **R-ROOM-3**: Elke kamer heeft een unieke naam. Uniek is hoofdlettergevoelig: "Bar" en "bar" zijn verschillende namen (besluit V11).
- **R-ROOM-4**: Er zijn minstens 2 kamers.
- **R-ROOM-5**: Elke kamer bevat minstens één cel (besluit V11).

### 2.3 Objecten
- **R-OBJ-0**: Een cel bevat nul of één object.

Elk objecttype is ofwel **bezetbaar** (een persoon mag erop zitten, liggen of staan) ofwel **blokkerend** (geen persoon mogelijk).

- **R-OBJ-1**: Een persoon MAG NIET in een cel met een blokkerend object staan.
- **R-OBJ-2**: Een persoon MAG in een lege cel of in een cel met een bezetbaar object staan.
- **R-OBJ-3**: Een object is een instantie van een objecttype en beslaat één of meer cellen (bijvoorbeeld een tafel van 2 cellen). Het puzzelformaat legt per object de lijst van zijn cellen vast, zodat twee aangrenzende objecten van hetzelfde type te onderscheiden zijn (besluit V24). De cellen van één object liggen in dezelfde kamer en zijn orthogonaal samenhangend. Elk objecttype mag één of meer cellen beslaan (besluit V10).

- **R-OBJ-CAT**: Elk object heeft een type uit catalogus v1 hieronder (*Keuze*, gebaseerd op errata, fjmartincampo en jwag789). In het puzzelformaat staat de Engelse identifier; de Nederlandse naam komt uit de vertaaltabel (V7). Kast en boekenplank zijn twee typen (besluit V9).

| Bezetbaar | Blokkerend |
|---|---|
| stoel `chair`, fauteuil `armchair`, bank `sofa`, kruk `stool`, bed `bed`, tapijt `rug`, plas `puddle` | tafel `table`, plant `plant`, cactus `cactus`, kast `cabinet`, boekenplank `bookshelf`, tv `tv`, piano `piano`, haard `fireplace`, standbeeld `statue`, ton `barrel`, bureau `desk` |

### 2.4 Personen
- **R-PERS-1**: Een puzzel heeft precies `N` personen: **1 slachtoffer** en **`N − 1` verdachten**.
- **R-PERS-2**: Elke persoon heeft een unieke naam (hoofdlettergevoelig, besluit V11), een geslacht (`m` of `v`) en een rol (`victim` of `suspect`). Het geslacht is nodig voor clues als "met een vrouw".

---

### 2.5 Namen
Namen van personen en kamers zijn zinvol en leesbaar: "Ben in de Woonkamer", niet "dfkjshd" (besluit V28).

- **R-NAME-1**: Een naam van een persoon of kamer is niet leeg en begint of eindigt niet met witruimte (spatie, tab, regeleinde of andere witruimte): de naam verandert niet als je de witruimte aan begin en eind weghaalt. Witruimte is hier precies wat `String.prototype.trim` van JavaScript weghaalt (besluit V32): dat zijn de 25 tekens U+0009 tot en met U+000D, U+0020, U+00A0, U+1680, U+2000 tot en met U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 en U+FEFF. Een harde spatie (U+00A0) en een BOM (U+FEFF) tellen dus mee; NEL (U+0085) en zero-width space (U+200B) niet. Een naam van alleen onzichtbare tekens die hier niet onder vallen, is structureel geldig; R-NAME-2 weigert hem bij publicatie. Deze regel geldt altijd (V-STRUCT).
- **R-NAME-2**: Bij publicatie komt elke persoonsnaam uit de namenlijst hieronder, met het geslacht dat daar staat, en elke kamernaam uit de kamerlijst. De vergelijking is exact en hoofdlettergevoelig ("Keuken", niet "keuken"); hoe een naam in een clue-zin wordt geschreven, regelt de vertaaltabel (V7). Deze regel is een **publicatiepoort** (G-3, besluit V29), geen geldigheidseis uit §5: puzzels in tests mogen andere namen gebruiken.
- **R-NAME-3**: De namen- en kamerlijst horen bij het gedeelde puzzelformaat (S-2), net als de objectcatalogus (R-OBJ-CAT), en hebben een eigen test tegen de tabellen hieronder. Zo hoeft de verifier de lijsten niet van de generator over te nemen (besluit V30).

Namenlijst v1 (*Keuze*):

| Geslacht | Namen |
|---|---|
| `m` | Ben, Bas, Daan, Sem, Lucas, Milan, Thijs, Ruben, Jeroen, Tim, Lars, Bram, Koen, Joost, Pieter, Wouter, Henk, Kees, Frank, Victor |
| `v` | Anna, Eva, Emma, Julia, Sophie, Lotte, Sanne, Fleur, Iris, Noor, Lisa, Femke, Marieke, Ingrid, Petra, Esther, Karin, Maud, Tess, Roos |

Kamerlijst v1 (*Keuze*), met het lidwoord voor de clue-zinnen (V7):

| Lidwoord | Kamers |
|---|---|
| de | Woonkamer, Keuken, Eetkamer, Slaapkamer, Badkamer, Hal, Bibliotheek, Speelkamer, Kelder, Wijnkelder, Serre, Garage, Werkkamer, Logeerkamer, Bar, Biljartkamer, Balzaal |
| het | Kantoor, Atelier, Washok |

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

Clues horen bij een persoon. Daarnaast kunnen er **globale clues** zijn, die niet aan één persoon hangen. Een clue is een predicaat over de oplossing en MOET waar zijn in de oplossing.

- **R-CLUE-0**: Elke persoon heeft **minstens één** clue.
  - Een **verdachte** heeft minstens één clue uit de catalogus (§4.2).
  - Het **slachtoffer** heeft **precies één** clue: de moordregel R-KILL-1 ("was alleen met de moordenaar"). Die telt als zijn clue. Het slachtoffer krijgt geen andere clues.
- **R-CLUE-1**: Elke clue in een puzzel is waar in de (enige) oplossing.
- **R-CLUE-2**: Elke clue heeft een formele definitie (hieronder) én een vaste Nederlandse zin. Er is geen vrije tekst: tekst en logica komen uit dezelfde definitie.
- **R-CLUE-3**: Een clue MAG NIET per definitie onvervulbaar zijn. Zo is "X staat naast persoon Y" onmogelijk door R-PLACE-1/2 en dus verboden. "Per definitie" betekent: los van de plattegrond van deze puzzel. Een clue die alleen op dit bord niet te vervullen is (bijvoorbeeld "naast een plant" op een bord zonder plant), is geen schending van R-CLUE-3 maar laat de puzzel zakken op V-SOLVABLE (besluit V14). De lijst van clues die per definitie onvervulbaar zijn is gesloten (besluit V23):
  - C-ON met een blokkerend objecttype (niet ontkend).

  Clues over de eigen persoon en parameters buiten het bereik zijn los daarvan verboden, door R-CLUE-5 en R-CLUE-8, ongeacht of ze onvervulbaar of altijd waar zijn.
- **R-CLUE-4**: De ontkende vorm van een clue is de logische negatie `¬P` van zijn formele predicaat (besluit V12). Gevolgen:
  - "Was niet samen met een vrouw" is ook waar als `p` alleen is.
  - "Was niet alleen met Bas" is ook waar als `p` en Bas in verschillende kamers staan.
  - "Stond niet boven Anna" is door R-PLACE-1 gelijk aan "stond onder Anna"; analoog voor links en rechts.
- **R-CLUE-5**: Een clue MAG NIET naar zijn eigen persoon verwijzen. C-WITH, C-ALONE-WITH, C-DIR en C-OFFSET met `q = p` zijn verboden, ook in de ontkende vorm (besluit V15).
- **R-CLUE-6**: Een clue MAG NIET per definitie altijd waar zijn (besluit V16). Net als bij R-CLUE-3 betekent "per definitie": los van de plattegrond van deze puzzel. De lijst is gesloten (besluit V23):
  - C-ON met een blokkerend objecttype, ontkend ("zat niet op een tafel").

  Een clue die alleen op dit bord altijd waar is, valt onder V-CLUE-INFORMATIVE.
- **R-CLUE-7**: Clues uit de catalogus met een ID dat begint met `C-` horen altijd bij een verdachte. Clues met een ID dat begint met `G-` zijn altijd globaal. Een globale clue telt niet mee voor de "minstens één clue" van een verdachte (R-CLUE-0) (besluit V13).
- **R-CLUE-8**: De parameters van een clue liggen binnen dit bereik, ook in de ontkende vorm (besluit V17):
  - C-ROW en C-COL: `0 ≤ k ≤ N − 1`. "Eerste of laatste, of een rangtelwoord" gaat alleen over de formulering van de zin, niet over welke `k` mag.
  - C-OFFSET: `1 ≤ k ≤ N − 1`.
  - G-COUNT-ROOM: `0 ≤ k ≤ max(2, N − 2)`. Door R-KILL-1 bevat de kamer van het slachtoffer precies 2 personen en elke andere kamer hooguit `N − 2` (besluit V22). Bij `N = 6` is dat 0 tot en met 4.
- **R-CLUE-9**: Heeft persoon `p` de clue C-WITH-GENDER met geslacht `g`, ook in de ontkende vorm, dan zijn er behalve `p` minstens **twee** andere personen met geslacht `g`. Het slachtoffer telt daarbij mee. Anders kan de clue maar naar één persoon wijzen; is dat het slachtoffer, dan zegt de clue "was (niet) samen met het slachtoffer" en verraadt hij de moordenaar, net als bij V20 (besluiten V19 en V27).

### 4.1 Begrippen

| Begrip | Definitie |
|---|---|
| `room(p)` | De kamer van de cel van persoon `p` |
| `orthNeighbours(cel)` | De cellen direct boven, onder, links en rechts |
| **naast** (beside) | Cel `b` ligt naast cel `a` als `b ∈ orthNeighbours(a)` **én** `room(b) = room(a)`. Diagonaal telt niet (*Keuze*, conform allthings.how en jwag789) |
| **boven X** | `rij(p) < rij(X)`, kolom maakt niet uit (besluit V3). Analoog: **onder** `rij(p) > rij(X)`, **links van** `kol(p) < kol(X)`, **rechts van** `kol(p) > kol(X)`, ongeacht de rij |
| **alleen** | De persoon is de enige in zijn kamer |
| **samen met X** | De persoon en X staan in dezelfde kamer. Er **mag** nog iemand anders in die kamer zijn, maar dat hoeft niet |
| **alleen met X** | De persoon en X staan in dezelfde kamer en er is **niemand anders**: de kamer bevat precies deze twee |
| **muur** | De grens tussen twee orthogonaal aangrenzende cellen van verschillende kamers. Objecten zijn geen muur |
| **hoek van een kamer** | Een cel met aan **minstens** één verticale en één horizontale zijde een muur of de rand van het raster (jwag789, besluit V18). Een kamer van één cel en het doodlopende eind van een gang zijn dus hoeken. Een cel die alleen diagonaal aan een andere kamer grenst (de binnenhoek van een L-vormige kamer) is geen hoek |

### 4.2 Clue-catalogus v1

`p` = de persoon bij wie de clue hoort. Elke clue heeft ook een ontkende vorm ("niet …"), tenzij anders vermeld.

| ID | Type | Formeel | Voorbeeldzin |
|---|---|---|---|
| C-ROOM | In kamer | `room(p) = K` | "Was in de keuken." |
| C-ON | Op object | `object(cel(p)) = O` (O bezetbaar) | "Zat in een fauteuil." |
| C-BESIDE | Naast object | `∃ cel b naast cel(p)` met `object(b) = O`. Het gaat om het objecttype, niet om de instantie: staat `p` op een cel van een object van meer cellen, dan telt een andere cel van datzelfde object mee als die naast `cel(p)` ligt (§4.1) (besluit V33) | "Stond naast een plant." |
| C-ROW / C-COL | Vaste rij/kolom | `rij(p) = k`, analoog `kol(p) = k`, met `k` binnen het bereik van R-CLUE-8. De zin noemt de rij met "bovenste", "onderste" of een rangtelwoord | "Stond in de onderste rij." |
| C-ROOM-CORNER | Hoek van de kamer | `cel(p)` is een hoek van `room(p)` | "Stond in een hoek van de kamer." |
| C-ALONE | Alleen | `#personen in room(p) = 1` | "Was alleen." |
| C-WITH | Samen met persoon | `room(p) = room(q)` (anderen mogen erbij zijn) | "Was samen met Bas." |
| C-ALONE-WITH | Alleen met persoon | `room(p) = room(q)` en `#personen in room(p) = 2` | "Was alleen met Bas." |
| C-WITH-GENDER | Samen met geslacht | `∃ q ≠ p`: `room(q) = room(p)` en `geslacht(q) = g`. Het slachtoffer telt mee | "Was samen met een vrouw." |
| C-DIR | Richting | boven: `rij(p) < rij(q)`; onder: `rij(p) > rij(q)`; links: `kol(p) < kol(q)`; rechts: `kol(p) > kol(q)` | "Stond boven Anna." / "Stond links van Anna." |
| C-OFFSET | Exacte afstand | boven/onder: `|rij(p) − rij(q)| = k` met de juiste richting; links/rechts analoog met kolommen | "Stond precies twee rijen boven Anna." |
| G-COUNT-ROOM | Globaal: aantal in kamer | `#personen in K = k` | "Er waren precies twee mensen in de bar." |
| G-EMPTY-ROOM | Globaal: lege kamer | `#personen in K = 0` | "Niemand was in de garage." |
| G-NO-EMPTY | Globaal: geen lege kamer | `∀ K: #personen in K ≥ 1` (geen ontkende vorm) | "Er was geen lege kamer." |

De enige clue van het slachtoffer is de moordregel R-KILL-1 ("was alleen met de moordenaar", zie R-CLUE-0). De clues hierboven zijn dus alleen voor verdachten.

Een clue van een verdachte MAG het slachtoffer noemen in C-DIR en C-OFFSET ("stond boven het slachtoffer"). Hij MAG het slachtoffer NIET noemen in C-WITH of C-ALONE-WITH, ook niet in de ontkende vorm (besluit V20). Samen in een kamer zijn met het slachtoffer betekent volgens R-KILL-1 dat je de moordenaar bent, en dan zou de clue de oplossing verraden. C-WITH-GENDER noemt geen persoon en MAG bij elke verdachte staan, ook bij de moordenaar. Het slachtoffer telt daarbij mee. R-CLUE-9 voorkomt dat zo'n clue, positief of ontkend, toch precies het slachtoffer aanwijst (besluiten V19 en V27).

---

## 5. Geldigheid van een puzzel

Een puzzel is **geldig** als en alleen als aan alle onderstaande eisen is voldaan. Dit zijn de eisen die de tests afdwingen.

- **V-STRUCT**: Het raster, de kamers, de objecten en de personen voldoen aan R-GRID, R-ROOM, R-OBJ, R-PERS en R-NAME-1.
- **V-SOLVABLE**: Er bestaat minstens één oplossing die voldoet aan R-PLACE, R-KILL en alle clues.
- **V-UNIQUE**: Er bestaat **precies één** zo'n oplossing.
- **V-KILLER**: In die oplossing is de moordenaar eenduidig bepaald. Dit volgt uit V-UNIQUE en R-KILL, maar wordt apart getest.
- **V-LOGIC**: De oplossing is te vinden met **alleen deductie, zonder gokken**. De denkstappen van §6.2 lossen de puzzel volledig op, met hoogstens zoveel gecombineerde clues als zijn graad toestaat (§6.4). Bij `makkelijk` volgt V-LOGIC dus uit V-DIFFICULTY, maar wordt hij apart gerapporteerd (besluit V36). Alle secundaire bronnen noemen dit als kenmerk van een goede Murdoku.
- **V-CLUE-TRUE**: Elke clue is waar in de oplossing (R-CLUE-1).
- **V-CLUE-WELLFORMED**: Elke clue verwijst naar een bestaande persoon, kamer of objecttype en voldoet aan R-CLUE-3, R-CLUE-5, R-CLUE-6 en R-CLUE-8. "Bestaand objecttype" betekent: in de catalogus (R-OBJ-CAT), niet per se op dit bord (besluit V14). Daaronder vallen ook een onbekend clue-type, een ontbrekende of verkeerd getypeerde parameter en `negated: true` bij een type zonder ontkende vorm (G-5, §6.5).
- **V-CLUE-PER-PERSON**: Elke verdachte heeft minstens één clue uit de catalogus. Het slachtoffer heeft er precies één: R-KILL-1 (R-CLUE-0). C-clues staan bij een verdachte en G-clues zijn globaal (R-CLUE-7).
- **V-CLUE-NO-REVEAL**: Geen clue verraadt de moordenaar rechtstreeks (zie §4.2, regel onder de catalogus). Dat omvat het verbod op het noemen van het slachtoffer en R-CLUE-9. Beide zijn structureel te controleren, zonder de oplossing.
- **V-CLUE-INFORMATIVE** (besluit V23): Geen clue is waar in **elke** plaatsing op dit bord die voldoet aan R-PLACE en R-KILL. Zo'n clue geeft de speler geen informatie, bijvoorbeeld "stond niet naast een plant" op een bord zonder plant. Dit geldt voor clues van verdachten en voor globale clues.
- **V-MINIMAL** (besluiten V4 en V25): als je één clue van een verdachte of één globale clue weglaat, is de puzzel niet meer uniek of niet meer oplosbaar op de gevraagde moeilijkheid. Er zijn dus geen overbodige clues. Uitzondering: de **enige** clue van een verdachte blijft altijd staan, omdat R-CLUE-0 voorgaat. De moordregel van het slachtoffer valt hier buiten, want die is een vaste regel. Een clue is overbodig als de puzzel zonder die clue met de denkstappen van zijn graad (§6.2, §6.4) nog volledig op te lossen is; is hij dat niet, dan is de clue nodig. V-MINIMAL wordt alleen beoordeeld als V-DIFFICULTY gehaald is (besluit V36).
- **V-DIFFICULTY**: De puzzel is oplosbaar op het niveau dat hij als `difficulty` aangeeft (§6.4). Dat in v1 alleen `makkelijk` wordt gepubliceerd, is geen V-eis maar een publicatiepoort (D-1, G-3, besluit V35). Ontbreekt `difficulty` of is het geen van de waarden uit D-1, dan haalt de puzzel V-DIFFICULTY niet (besluit V34).

---

## 6. Generator en solver: contract

### 6.1 Generator
- **G-1**: De generator is **deterministisch**: `generate(seed)` geeft voor dezelfde seed en dezelfde versie altijd dezelfde puzzel.
- **G-2**: De dagelijkse seed wordt afgeleid van de datum: `seed = "daily-murdoku:" + YYYY-MM-DD`. De datum is de **lokale datum in `Europe/Amsterdam`** (besluit V2): de puzzel wisselt om 00:00 Amsterdamse tijd, ook rond zomer- en wintertijd.
- **G-3**: De generator publiceert alleen een puzzel die door de **onafhankelijke verifier** (§6.3) als geldig is beoordeeld. Bij afkeuring probeert hij een afgeleide seed (`seed + ":" + poging`), tot een maximum aantal pogingen. Lukt het dan nog niet, dan faalt hij hard en publiceert hij niets. Bij publicatie controleert de verifier zelf ook dat `N = 6` (R-GRID-2, besluit V26), dat de namen uit de lijsten komen (R-NAME-2, besluit V29) en dat `difficulty` `makkelijk` is (D-1, besluit V35); hij vertrouwt daarvoor niet op de generator.
- **G-4**: De puzzel en zijn oplossing worden opgeslagen in een versie-gebonden, serialiseerbaar formaat (JSON met schema). De client krijgt de oplossing **niet** mee; controle gebeurt op de server of met een hash.
- **G-5**: Het formaat is **gesloten** (besluit V31). De velden die het formaat kent, staan in §6.5. Bij het inlezen is elk ander veld, op welk niveau ook, een formaatfout met regel-ID `G-5`. Bij een clue met een bekend type zijn alleen `type`, `negated` en de parameters van dat type toegestaan. Bij een clue met een onbekend type controleert G-5 geen velden naast `type` en `negated`, want zonder bekend type ligt niet vast welke parameters erbij horen; de clue faalt dan alleen op V-CLUE-WELLFORMED (onbekend type). Serialiseren schrijft alleen de velden uit §6.5 weg. Zo kan er geen vrije tekst (R-CLUE-2) of oplossing (G-4) ongemerkt meelopen naar de client.

### 6.2 Deductie-solver en denkstappen (V-LOGIC)
De solver werkt alleen met domeinreductie: hij houdt per persoon de verzameling mogelijke cellen bij en streept cellen weg met **denkstappen** (besluit V37). In het begin zijn de mogelijke cellen alle cellen zonder blokkerend object (R-OBJ-1).

- **Clue**: elke clue van een verdachte, elke globale clue en de moordregel R-KILL-1 telt als één clue.
- **Genoemde personen** van een clue: bij een clue van een verdachte de verdachte zelf, plus de persoon die de clue noemt (C-WITH, C-ALONE-WITH, C-DIR, C-OFFSET); bij R-KILL-1 het slachtoffer. Een globale clue noemt geen persoon.
- **Denkstap met clues**: kies hoogstens `k` willekeurige clues, van wie ook. Bekijk plaatsingen waarin **elke** persoon op een mogelijke cel van zichzelf staat. Daarbij geldt R-PLACE (verschillende rijen, kolommen en cellen) alleen tussen de genoemde personen van de gekozen clues; voor de andere personen telt alleen waar ze nog kunnen staan. Een cel valt weg voor een persoon als er **geen** zo'n plaatsing bestaat die aan de gekozen clues voldoet met die persoon in die cel. Voorbeeld met `k = 2`: een clue van Anna zelf en een clue van Bas samen laten voor Anna nog maar één cel over. Voorbeeld met `k = 1`: staat het slachtoffer vast in de keuken en kan verder alleen Bas nog in de keuken staan, dan staat Bas in de keuken (R-KILL-1). Zo werkt een clue die over iedereen in een kamer gaat als één eenvoudige stap, en niet als een zoektocht over alle rijen en kolommen (besluit V37).
- **Denkstap met een rij of kolom**: de regel "in deze rij (kolom) staat precies één persoon" mag per rij of kolom worden toegepast, zonder clue en zonder dat hij meetelt voor `k`. Kan geen ander dan Anna nog in rij `r` staan, dan vallen Anna's mogelijke cellen buiten rij `r` weg. Liggen alle mogelijke cellen van een persoon in rij `r`, dan valt rij `r` af voor alle anderen. Analoog voor kolommen. Twee of meer rijen of kolommen tegelijk combineren (bijvoorbeeld twee personen die samen alleen nog rij 2 en 3 kunnen vullen) is geen denkstap van deze soort. Binnen een denkstap met clues mag dat wel, als het volgt uit R-PLACE tussen de genoemde personen van de gekozen clues: dan telt het als een stap met die clues.
- **Volgorde**: een denkstap streept alleen cellen weg en blijft geldig als er later meer weg is. De uitkomst is daarom het punt waarop geen denkstap nog iets wegstreept, ongeacht de volgorde waarin ze worden gezet. Twee implementaties die dezelfde `k` gebruiken, komen zo op hetzelfde uit.
- **Opgelost**: de puzzel is opgelost als elke persoon precies één mogelijke cel heeft en die plaatsing aan R-PLACE, R-KILL en alle clues voldoet. Heeft een persoon geen mogelijke cel meer, of voldoet de plaatsing niet, dan is de puzzel niet opgelost.

Lost hij de puzzel met de `k` van zijn graad niet volledig op, dan is V-LOGIC niet gehaald.

De solver krijgt `k` als parameter. Zo bepaalt dezelfde solver ook de moeilijkheidsgraad (§6.4). Elke stap die hij zet, logt hij met de gebruikte clues of de gebruikte rij of kolom. Die log is later bruikbaar als hint-functie en maakt in tests zichtbaar waarom een puzzel een bepaalde graad heeft.

### 6.3 Onafhankelijke verifier (V-UNIQUE)
- **S-1**: Een **tweede, zo eenvoudig mogelijke** implementatie: backtracking die personen één voor één op een bezetbare cel in een nog vrije rij en kolom zet. Pas bij een volledige plaatsing controleert hij R-KILL en alle clues. Hij telt de oplossingen en stopt bij 2. Hij doorzoekt alleen een puzzel zonder formaatfouten (G-4, G-5) en zonder validatiefouten (V-STRUCT, V-CLUE-WELLFORMED, V-CLUE-PER-PERSON, V-CLUE-NO-REVEAL, en een ontbrekende of ongeldige `difficulty`, besluit V34); bij zo'n fout worden de eisen die een doorzoeking vragen niet beoordeeld. Een geldige `gemiddeld`- of `moeilijk`-puzzel wordt wel doorzocht: de publicatiepoort van D-1 (besluit V35) speelt hier geen rol.
- **S-2**: De verifier deelt **geen** code met de generator of de deductie-solver. Alleen het puzzelformaat en de clue-predicaten mogen gedeeld zijn, en die hebben hun eigen tests. Tot het puzzelformaat horen ook de objectcatalogus en de namen- en kamerlijst (R-NAME-3). Tot het puzzelformaat horen ook de structurele validatie (V-STRUCT, V-CLUE-WELLFORMED, V-CLUE-PER-PERSON en V-CLUE-NO-REVEAL) en de controle van R-PLACE bij een oplossing (besluit V21). Zo kan een bug in de generator zichzelf niet goedkeuren.
- **S-4**: De verifier beoordeelt V-DIFFICULTY, V-LOGIC en V-MINIMAL met een **eigen** implementatie van de denkstappen (§6.2), los van de deductie-solver (S-2). In v1 doet hij dat alleen voor `makkelijk`; bij `gemiddeld` en `moeilijk` blijven deze eisen niet beoordeeld tot D-4 beslist is (besluit V36).
- **S-3**: Is de deductie-oplossing niet gelijk aan de oplossing van de verifier, dan is dat een fout en wordt de puzzel afgekeurd.

### 6.4 Moeilijkheidsgraad
In v1 genereren we alleen **makkelijke** puzzels. Het ontwerp moet wel klaar zijn voor meer graden, zonder dat het model of het formaat later hoeft te veranderen.

- **D-1**: Elke puzzel heeft een veld `difficulty`. Mogelijke waarden: `makkelijk`, `gemiddeld`, `moeilijk`, exact en hoofdlettergevoelig. Een ontbrekende of andere waarde schendt V-DIFFICULTY (besluit V34). In v1 wordt alleen `makkelijk` gegenereerd en gepubliceerd. Dat laatste is een publicatiepoort (G-3, besluit V35): een geldige puzzel met `gemiddeld` of `moeilijk` haalt V-DIFFICULTY als hij op dat niveau klopt, maar wordt in v1 niet gepubliceerd.
- **D-2**: De graad wordt bepaald door **hoeveel clues je in één denkstap moet combineren** (§6.2) om de puzzel op te lossen, niet door een gevoel of door het aantal clues in de puzzel. Hoe meer clues je moet combineren, hoe moeilijker. Een puzzel heeft graad X als hij met de denkstappen van graad X volledig oplosbaar is, en niet met die van een lagere graad (besluit V37).
- **D-3**: **Makkelijk** = volledig op te lossen met denkstappen van hoogstens **twee** clues (`k = 2`), bijvoorbeeld een clue van een persoon zelf samen met een clue van een ander, plus de rij- en kolomstappen van §6.2. Alle clue-typen mogen voorkomen. Aannames of uitproberen ("stel dat Anna hier staat") zijn nooit nodig (besluit V37).
- **D-4**: Welke `k` bij `gemiddeld` en `moeilijk` hoort, en of daar ook andere technieken bij mogen (zoals twee rijen of kolommen combineren als losse stap, zonder clue), beslissen we later met speeltests. De graad gaat in de eerste plaats over het aantal gecombineerde clues (D-2). Andere knoppen die de graad beïnvloeden (rastergrootte, aantal en soort clues) zijn generatorparameters, geen hardgecodeerde waarden.
- **D-5**: `generate(seed, difficulty)` krijgt de graad als parameter. De verifier controleert V-DIFFICULTY: hij weigert een puzzel die met de denkstappen van zijn graad niet oplosbaar is, en ook een puzzel die al met die van een lagere graad oplosbaar is. Bij `makkelijk` is er geen lagere graad.

### 6.5 Puzzelformaat (G-4, G-5)
Dit zijn alle velden van formaatversie 1. Een veld dat hier niet staat, is onbekend (G-5). De sleutels van `placements` in de oplossing zijn persoonsnamen: dat zijn gegevens, geen velden.

| Niveau | Velden |
|---|---|
| Puzzel | `formatVersion` (1), `size` (`N`), `difficulty` (D-1), `rooms`, `roomGrid` (`roomGrid[r][c]` is het kamer-id van cel `(r, c)`), `objects`, `persons`, `globalClues` |
| Kamer | `id`, `name` |
| Object | `type` (identifier uit R-OBJ-CAT), `cells` (lijst van `[r, c]`, R-OBJ-3) |
| Persoon | `name`, `gender` (`m` of `v`), `role` (`victim` of `suspect`), `clues` |
| Clue | `type`, `negated` (optioneel, boolean), plus de parameters van dat type hieronder |
| Oplossing | `formatVersion` (1), `placements` (persoonsnaam → `[r, c]`) |

Parameters per clue-type. `negated` mag bij elk type staan; `negated: true` bij een type zonder ontkende vorm (G-NO-EMPTY, R-KILL-1) is een schending van V-CLUE-WELLFORMED, geen onbekend veld.

| Clue-type | Parameters |
|---|---|
| C-ROOM, G-EMPTY-ROOM | `room` (kamer-id) |
| C-ON, C-BESIDE | `object` (identifier uit R-OBJ-CAT) |
| C-ROW, C-COL | `k` |
| C-ROOM-CORNER, C-ALONE, G-NO-EMPTY, R-KILL-1 | geen |
| C-WITH, C-ALONE-WITH | `person` (persoonsnaam) |
| C-WITH-GENDER | `gender` (`m` of `v`) |
| C-DIR | `direction` (`boven`, `onder`, `links` of `rechts`), `person` |
| C-OFFSET | `direction`, `person`, `k` |
| G-COUNT-ROOM | `room`, `k` |

Een ontbrekende of verkeerd getypeerde parameter is geen formaatfout maar een schending van V-CLUE-WELLFORMED. Evenzo is een ontbrekende of ongeldige `difficulty` geen formaatfout maar een schending van V-DIFFICULTY (D-1, besluit V34).

---

## 7. Teststrategie

| Niveau | Wat | Hoe |
|---|---|---|
| Unit | Elk clue-predicaat (C-*, G-*) in waar, onwaar en randgevallen; begrippen uit §4.1 (naast over een kamermuur, hoeken, randen) | `node:test`, tabelgedreven per regel-ID |
| Unit | Validatie: elke R- en V-regel heeft minstens één **ongeldige** fixture die precies die regel schendt. Een R-regel schendt daarbij altijd ook de V-eis waar hij onder valt. Uitzondering zijn de publicatiepoorten (`N = 6` uit R-GRID-2, R-NAME-2 en alleen `makkelijk` uit D-1): die vallen onder geen V-eis en worden getest met de publicatiecontrole van G-3, niet met de structurele validatie. Andere uitzonderingen zijn onder andere: een fixture voor V-SOLVABLE schendt altijd ook V-UNIQUE, V-KILLER is niet los te schenden (hij volgt uit V-UNIQUE en R-KILL), een fixture voor R-PLACE-3 schendt altijd ook R-PLACE-1 en R-PLACE-2, R-PLACE-4 ook R-OBJ-1, R-CLUE-3 maakt de puzzel ook onoplosbaar (V-SOLVABLE) en R-CLUE-6 de clue ook niet-informatief (V-CLUE-INFORMATIVE); de verifier meldt dan alleen V-CLUE-WELLFORMED, omdat hij een structureel ongeldige puzzel niet doorzoekt (S-1). R-OBJ-2, R-KILL-3 en R-CLUE-4 zijn toestemmingen of definities en hebben geen ongeldige fixture; die bewijzen tests met een geldig geval | Handgemaakte puzzel-fixtures in JSON |
| Golden | Een set handgemaakte puzzels met bekende oplossing en moordenaar | Solver en verifier moeten exact die oplossing vinden |
| Property-based | Voor ≥ 1000 willekeurige seeds per `N`: de gegenereerde puzzel haalt alle V-eisen | `fast-check`; seeds van mislukte runs worden golden fixtures |
| Kruiscontrole | Deductie-solver en brute-force verifier geven dezelfde oplossing (S-3); deductie-solver en de denkstappen van de verifier (S-4) geven dezelfde uitkomst (opgelost ja of nee, en dezelfde mogelijke cellen aan het eind) | Onderdeel van de property-test |
| Moeilijkheid | Elke gegenereerde puzzel is oplosbaar met de denkstappen van zijn `difficulty` (V-DIFFICULTY); fixtures die een denkstap met drie of meer clues nodig hebben, worden voor `makkelijk` afgekeurd | Golden fixtures per graad, plus de stappenlog van de solver |
| Determinisme | Dezelfde seed geeft een bytegelijke puzzel; vaste snapshots voor een paar datums | Snapshottest |
| Mutatie | Een als nodig aangemerkte clue weglaten moet de uniciteit breken of de puzzel niet meer op zijn graad oplosbaar maken (V-MINIMAL), en een clue met een ontkende vorm omdraaien moet de bekende oplossing verwerpen. Een overbodige clue weglaten hoeft niets te breken; de enige clue van een verdachte weglaten maakt de puzzel structureel ongeldig (R-CLUE-0) | Bewijst dat de tests werkelijk iets controleren |
| Pipeline-poort | De puzzels voor de komende 30 dagen worden in CI gegenereerd en geverifieerd vóór een deploy | Job in `pipeline.yml` |
| E2E | Een speler kan de puzzel van vandaag oplossen in de browser; een foute plaatsing wordt niet als opgelost gemeld | Playwright tegen de preview-URL |

---

## 8. Besluiten

Genomen op 2026-12-09.

| # | Vraag | Besluit |
|---|---|---|
| V1 | Rastergrootte | **6×6** voor v1; later uitbreiden (R-GRID-2) |
| V2 | Tijdzone van "de dag" | **Europe/Amsterdam** (G-2) |
| V3 | Betekenis van "boven/onder/links/rechts van" | **Elke kolom of rij**: alleen de rij- of kolomindex telt (§4.1). In de app's spelregels uitleggen |
| V4 | Geen overbodige clues (V-MINIMAL) | **Verplicht**, met uitzondering voor de enige clue van een persoon (§5) |
| V5 | Zonder gokken oplosbaar (V-LOGIC) | **Verplicht** |
| V6 | Variantregels uit de boeken | **Niet in v1** |
| V7 | Taal | **Nederlands**, clue-teksten uit één vertaaltabel |

Genomen op 2026-12-11, bij de refinement van de eerste engine-stories.

| # | Vraag | Besluit |
|---|---|---|
| V8 | Welke `N` accepteren formaat en verifier? | **Elke `N ≥ 2`**; de generator dwingt in v1 6 af (R-GRID-2) |
| V9 | Objecttypen in het formaat | **Engelse identifiers**, kast en boekenplank apart (R-OBJ-CAT) |
| V10 | Objecten over meerdere cellen | **Orthogonaal samenhangend**, elk type mag het (R-OBJ-3) |
| V11 | Lege kamers en unieke namen | **Kamer heeft minstens één cel**; namen zijn hoofdlettergevoelig uniek (R-ROOM-3, R-ROOM-5, R-PERS-2) |
| V12 | Ontkende vorm | **Logische negatie** van het predicaat (R-CLUE-4) |
| V13 | Globale tegenover persoonsclues | **Strikt gescheiden**; globale clue telt niet voor R-CLUE-0 (R-CLUE-7) |
| V14 | Bestaand objecttype, onvervulbaar door het bord | **In de catalogus**; onvervulbaar op dit bord valt onder V-SOLVABLE (R-CLUE-3) |
| V15 | Clue over jezelf | **Verboden**, ook ontkend (R-CLUE-5) |
| V16 | Clue die per definitie altijd waar is | **Verboden** (R-CLUE-6) |
| V17 | Bereik van parameters | **Vast bereik per type** (R-CLUE-8) |
| V18 | Hoek van een kamer | **Minstens** één verticale en één horizontale muur of rand; binnenhoek van een L telt niet (§4.1) |
| V19 | C-WITH-GENDER bij de moordenaar | **Mag bij iedereen, het slachtoffer telt mee; behalve `p` minstens twee andere personen van dat geslacht** (R-CLUE-9) |
| V20 | Slachtoffer noemen in ontkende vorm | **Ook verboden** (§4.2, V-CLUE-NO-REVEAL) |
| V21 | Wat valt onder "puzzelformaat" in S-2 | **Ook structurele validatie en R-PLACE-controle** (S-2) |
| V22 | Bereik van G-COUNT-ROOM | **`0 ≤ k ≤ max(2, N − 2)`**, door R-KILL-1 (R-CLUE-8) |
| V23 | Wat is "per definitie" onvervulbaar of altijd waar? | **Gesloten lijst** in R-CLUE-3 en R-CLUE-6; altijd waar op dit bord valt onder V-CLUE-INFORMATIVE |
| V24 | Objecten in het formaat | **Instantie met een lijst cellen** (R-OBJ-3) |
| V25 | Overbodige globale clues | **Niet toegestaan** (V-MINIMAL) |
| V26 | `N = 6` bij publicatie | **De verifier controleert het zelf** (G-3) |
| V27 | R-CLUE-9 bij de ontkende vorm | **Geldt ook**, net als V20 (R-CLUE-9) |

Genomen op 2026-12-12, bij de review van story 1a.

| # | Vraag | Besluit |
|---|---|---|
| V28 | Welke namen zijn toegestaan? | **Zinvolle, leesbare namen** uit vaste lijsten; nooit leeg of met witruimte aan begin of eind (§2.5) |
| V29 | Waar geldt de namenlijst? | **Alleen bij publicatie**, als publicatiepoort in G-3 net als `N = 6`; R-NAME-1 geldt altijd (R-NAME-2) |
| V30 | Wie beheert de lijsten? | **Gedeelde formaatdata** met een eigen test, zoals de objectcatalogus (R-NAME-3) |

Genomen op 2026-12-12, bij de review van story 1b.

| # | Vraag | Besluit |
|---|---|---|
| V31 | Mag het formaat velden bevatten die het schema niet kent? | **Nee, het formaat is gesloten**: de velden staan in §6.5, een onbekend veld is een formaatfout met regel-ID G-5; bij een onbekend clue-type alleen V-CLUE-WELLFORMED; serialiseren schrijft alleen bekende velden weg (G-5) |

Genomen op 2026-12-13, bij de refinement van de stories 1c en 1d.

| # | Vraag | Besluit |
|---|---|---|
| V32 | Wat is "witruimte" in R-NAME-1? | **Wat `String.prototype.trim` weghaalt**; harde spatie en BOM wel, zero-width space niet (R-NAME-1) |

Genomen op 2026-12-14, bij de review van story 2a.

| # | Vraag | Besluit |
|---|---|---|
| V33 | Telt bij C-BESIDE een andere cel van het object waarop `p` zelf staat? | **Ja**: C-BESIDE kijkt naar het objecttype van de buurcel, niet naar de instantie. Wie op een tapijt van twee cellen staat, stond ook naast een tapijt (C-BESIDE) |

Genomen op 2026-12-14, bij de review van story 3a.

| # | Vraag | Besluit |
|---|---|---|
| V34 | Onder welke V-eis valt een ongeldige of ontbrekende `difficulty`? | **V-DIFFICULTY**: zo'n puzzel haalt V-DIFFICULTY niet, en de verifier doorzoekt hem niet. Het is geen formaatfout (G-4) en valt niet onder V-STRUCT, V-CLUE-WELLFORMED, V-CLUE-PER-PERSON of V-CLUE-NO-REVEAL; die worden los beoordeeld (D-1, V-DIFFICULTY, §6.5) |

Genomen op 2026-12-14, bij de refinement van story 3d.

| # | Vraag | Besluit |
|---|---|---|
| V35 | Is "alleen `makkelijk` publiceren" een publicatiepoort? | **Ja**: naast `N = 6` en de namenlijst controleert de verifier bij publicatie dat `difficulty` `makkelijk` is. Net als de andere poorten valt dit onder geen V-eis (D-1, G-3, §7) |

Genomen op 2026-12-14, bij het uitwerken van het publicatieoordeel.

| # | Vraag | Besluit |
|---|---|---|
| V36 | Wie beoordeelt V-LOGIC, V-MINIMAL en V-DIFFICULTY bij publicatie? | **De verifier, met een eigen implementatie van de denkstappen**, los van de deductie-solver; in v1 alleen voor `makkelijk` (S-4, V-LOGIC, V-MINIMAL) |
| V37 | Hoe wordt de moeilijkheid bepaald? | **Door het aantal clues dat je in één denkstap moet combineren**. `Makkelijk`: hoogstens twee willekeurige clues, alle clue-typen toegestaan; rij- en kolomstappen tellen niet mee en gebruiken één rij of kolom tegelijk; binnen een denkstap met clues mogen rijen of kolommen wel gecombineerd worden, als dat volgt uit R-PLACE tussen de genoemde personen; R-PLACE geldt in een denkstap alleen tussen de genoemde personen van de gekozen clues; of later ook andere technieken een graad bepalen, hoort bij D-4 (§6.2, D-2, D-3, D-4) |

Review-opmerkingen verwerkt in v1.0:
- Richtingen heten "boven / onder / links / rechts" in plaats van windrichtingen.
- "Samen met X" (anderen toegestaan) en "alleen met X" (precies met z'n tweeën) zijn aparte clues: C-WITH en C-ALONE-WITH.
- Elke persoon heeft minstens één clue (R-CLUE-0, V-CLUE-PER-PERSON). Voor het slachtoffer is dat de moordregel, en dat is zijn enige clue.
- Clues van verdachten verraden de moordenaar niet via het slachtoffer (V-CLUE-NO-REVEAL).
- Moeilijkheidsgraden zitten in het ontwerp (§6.4). In v1 alleen `makkelijk`.

---

## 9. Buiten scope v1
- Rastergroottes groter dan 6×6 (§8 V1).
- Variantregels (§8 V6), meerdere rasters per zaak, kenmerken als hoed of bril.
- Clues over ramen en deuren (de errata noemt "in front of a window", maar zonder definitie).
- De graden `gemiddeld` en `moeilijk` en welke denkstappen ze toestaan. Het ontwerp houdt er wel rekening mee (§6.4).
