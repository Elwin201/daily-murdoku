# Specificatie: Murdoku-regels voor Daily Murdoku

| | |
|---|---|
| Status | **v1.0**: review-opmerkingen en besluiten (§8) verwerkt |
| Versie | 1.28 |
| Datum | 2026-12-26 |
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
- **R-GRID-2**: In v1 is `N = 6` (besluit V1). Grotere rasters komen later; de code MOET `N` als parameter behandelen en geen 6 hardcoderen. Het puzzelformaat, de structurele validatie en de verifier accepteren elke `N ≥ 2`, zodat tests ook kleine rasters kunnen gebruiken. De generator bestaat uit twee delen: de **kandidaatgenerator** maakt uit één seed hoogstens één puzzel, en `generate(seed, difficulty)` (G-3) roept hem per poging aan en publiceert alleen wat de verifier goedkeurt. De kandidaatgenerator accepteert in v1 alleen `N = 4` tot en met `N = 6` (besluit V55): zo blijven tests met een klein raster goedkoop en is te toetsen dat hij geen 6 hardcodeert. Bij publicatie geldt `N = 6`: de verifier controleert zelf dat de puzzel de rastergrootte van v1 heeft (G-3, besluit V26).
- **R-GRID-3**: Een cel heeft coördinaten `(r, c)` met `0 ≤ r, c < N`. Rij 0 is de bovenste rij en kolom 0 de linkerkolom. In de UI tonen we een cel 1-gebaseerd als "Rij r, kolom c": cel `(3, 0)` heet "Rij 4, kolom 1" (UI-COORD, besluit V39).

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

- **R-OBJ-CAT**: Elk object heeft een type uit catalogus v1 hieronder (*Keuze*, gebaseerd op errata, fjmartincampo en jwag789). In het puzzelformaat staat de Engelse identifier; de Nederlandse naam staat in de tabel hieronder en wordt in clue-zinnen gebruikt volgens §4.3 (V7). Kast en boekenplank zijn twee typen (besluit V9).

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
- **R-NAME-2**: Bij publicatie komt elke persoonsnaam uit de namenlijst hieronder, met het geslacht dat daar staat, en elke kamernaam uit de kamerlijst. De vergelijking is exact en hoofdlettergevoelig ("Keuken", niet "keuken"); hoe een naam in een clue-zin wordt geschreven, regelt de vertaaltabel (§4.3, V7). Deze regel is een **publicatiepoort** (G-3, besluit V29), geen geldigheidseis uit §5: puzzels in tests mogen andere namen gebruiken.
- **R-NAME-3**: De namen- en kamerlijst horen bij het gedeelde puzzelformaat (S-2), net als de objectcatalogus (R-OBJ-CAT), en hebben een eigen test tegen de tabellen hieronder. Zo hoeft de verifier de lijsten niet van de generator over te nemen (besluit V30).

Namenlijst v1 (*Keuze*):

| Geslacht | Namen |
|---|---|
| `m` | Ben, Bas, Daan, Sem, Lucas, Milan, Thijs, Ruben, Jeroen, Tim, Lars, Bram, Koen, Joost, Pieter, Wouter, Henk, Kees, Frank, Victor |
| `v` | Anna, Eva, Emma, Julia, Sophie, Lotte, Sanne, Fleur, Iris, Noor, Lisa, Femke, Marieke, Ingrid, Petra, Esther, Karin, Maud, Tess, Roos |

Kamerlijst v1 (*Keuze*), met het lidwoord voor de clue-zinnen (§4.3, V7):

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
- **R-CLUE-2**: Elke clue heeft een formele definitie (hieronder) én een vaste Nederlandse zin. Er is geen vrije tekst: tekst en logica komen uit dezelfde definitie. De zinnen staan in de vertaaltabel van §4.3 (V7).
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
  - C-ROW en C-COL: `0 ≤ k ≤ N − 1`. Hoe de zin een rij of kolom noemt ("bovenste", "onderste", "linker-", "rechter-" of een rangtelwoord, T-6), gaat alleen over de formulering, niet over welke `k` mag.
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

`p` = de persoon bij wie de clue hoort. Elke clue heeft ook een ontkende vorm ("niet …"), tenzij anders vermeld. De voorbeeldzinnen volgen de vertaaltabel van §4.3.

| ID | Type | Formeel | Voorbeeldzin |
|---|---|---|---|
| C-ROOM | In kamer | `room(p) = K` | "Was in de Keuken." |
| C-ON | Op object | `object(cel(p)) = O` (O bezetbaar) | "Zat in een fauteuil." |
| C-BESIDE | Naast object | `∃ cel b naast cel(p)` met `object(b) = O`. Het gaat om het objecttype, niet om de instantie: staat `p` op een cel van een object van meer cellen, dan telt een andere cel van datzelfde object mee als die naast `cel(p)` ligt (§4.1) (besluit V33) | "Stond naast een plant." |
| C-ROW / C-COL | Vaste rij/kolom | `rij(p) = k`, analoog `kol(p) = k`, met `k` binnen het bereik van R-CLUE-8. De zin noemt de rij of kolom volgens T-6 | "Stond in de onderste rij." |
| C-ROOM-CORNER | Hoek van de kamer | `cel(p)` is een hoek van `room(p)` | "Stond in een hoek van de kamer." |
| C-ALONE | Alleen | `#personen in room(p) = 1` | "Was alleen." |
| C-WITH | Samen met persoon | `room(p) = room(q)` (anderen mogen erbij zijn) | "Was samen met Bas." |
| C-ALONE-WITH | Alleen met persoon | `room(p) = room(q)` en `#personen in room(p) = 2` | "Was alleen met Bas." |
| C-WITH-GENDER | Samen met geslacht | `∃ q ≠ p`: `room(q) = room(p)` en `geslacht(q) = g`. Het slachtoffer telt mee | "Was samen met een vrouw." |
| C-DIR | Richting | boven: `rij(p) < rij(q)`; onder: `rij(p) > rij(q)`; links: `kol(p) < kol(q)`; rechts: `kol(p) > kol(q)` | "Stond boven Anna." / "Stond links van Anna." |
| C-OFFSET | Exacte afstand | boven/onder: `|rij(p) − rij(q)| = k` met de juiste richting; links/rechts analoog met kolommen | "Stond precies twee rijen boven Anna." |
| G-COUNT-ROOM | Globaal: aantal in kamer | `#personen in K = k` | "Er waren precies twee mensen in de Bar." |
| G-EMPTY-ROOM | Globaal: lege kamer | `#personen in K = 0` | "Niemand was in de Garage." |
| G-NO-EMPTY | Globaal: geen lege kamer | `∀ K: #personen in K ≥ 1` (geen ontkende vorm) | "Er was geen lege kamer." |

De enige clue van het slachtoffer is de moordregel R-KILL-1 ("was alleen met de moordenaar", zie R-CLUE-0). De clues hierboven zijn dus alleen voor verdachten.

Een clue van een verdachte MAG het slachtoffer noemen in C-DIR en C-OFFSET. De zin noemt het slachtoffer dan bij naam, zoals elke andere persoon: "Stond boven Eva." (T-3). Hij MAG het slachtoffer NIET noemen in C-WITH of C-ALONE-WITH, ook niet in de ontkende vorm (besluit V20). Samen in een kamer zijn met het slachtoffer betekent volgens R-KILL-1 dat je de moordenaar bent, en dan zou de clue de oplossing verraden. C-WITH-GENDER noemt geen persoon en MAG bij elke verdachte staan, ook bij de moordenaar. Het slachtoffer telt daarbij mee. R-CLUE-9 voorkomt dat zo'n clue, positief of ontkend, toch precies het slachtoffer aanwijst (besluiten V19 en V27).

### 4.3 Clue-zinnen (vertaaltabel)

Dit is de vertaaltabel van V7 en R-CLUE-2 (besluit V44). Elke clue krijgt zijn zin uit deze tabel; er is geen andere tekst. In de tabel staat `{q}` voor een persoon (T-3), `{kamer}` voor een kamer (T-4), `{object}` voor een objecttype (T-5), `{telwoord(k)}` en `{rangtelwoord(k)}` voor een getal in woorden, en `{rijen}` en `{kolommen}` voor "rij" of "rijen" en "kolom" of "kolommen", enkelvoud alleen bij `k = 1` (T-7).

- **T-1**: De zin van een goedgevormde clue is precies de zin uit de tabel hieronder, ingevuld volgens T-2 tot en met T-7.
- **T-2**: Een zin van een clue van een persoon heeft geen onderwerp: het dossier zet hem onder de naam van de persoon (UI-DOSSIER). Een globale clue heeft wel een onderwerp ("Niemand was in de Garage.", "Er was geen lege kamer."); zijn zin staat volledig in de tabel. Elke zin begint met een hoofdletter en eindigt met een punt. In de ontkende vorm (R-CLUE-4) staat "niet" direct na de persoonsvorm ("Zat niet op een kruk."); bij globale clues staat de ontkende zin in de tabel.
- **T-3**: Een persoon heet in de zin zoals in zijn veld `name`, onveranderd. Dat geldt ook voor het slachtoffer in C-DIR en C-OFFSET: "Stond boven Eva.", niet "Stond boven het slachtoffer.".
- **T-4**: Een kamer heet in de zin `{lidwoord} {naam}`: het lidwoord uit de kamerlijst (§2.5) en de naam letterlijk zoals in het veld `name`, met hoofdletter ("Was in de Keuken.", "Was in het Atelier."). Staat de naam van de kamer niet in de kamerlijst, dan heeft hij geen lidwoord en is er geen zin: het opbouwen van de zin faalt met regel-ID `T-4`. Dat kan alleen in testpuzzels voorkomen (R-NAME-2).
- **T-5**: Een objecttype heet in de zin zoals in de Nederlandse kolom van R-OBJ-CAT, met kleine letter en altijd met "een". Bij C-ON hoort bij elk bezetbaar type een vast werkwoord en voorzetsel (tabel hieronder). C-BESIDE zegt altijd "Stond naast", bij elk type.
- **T-6**: Rijen tellen van boven, kolommen van links, 1-gebaseerd, gelijk aan de nummering op het bord (R-GRID-3, UI-AXIS). Bij C-ROW heet rij `k = 0` "de bovenste rij", rij `k = N − 1` "de onderste rij" en elke andere rij "de {rangtelwoord(k + 1)} rij". Bij C-COL heet kolom `k = 0` "de linkerkolom", kolom `k = N − 1` "de rechterkolom" en elke andere kolom "de {rangtelwoord(k + 1)} kolom".
- **T-7**: Telwoorden en rangtelwoorden staan in letters tot en met twintig: één, twee, drie, vier, vijf, zes, zeven, acht, negen, tien, elf, twaalf, dertien, veertien, vijftien, zestien, zeventien, achttien, negentien, twintig; eerste, tweede, derde, vierde, vijfde, zesde, zevende, achtste, negende, tiende, elfde, twaalfde, dertiende, veertiende, vijftiende, zestiende, zeventiende, achttiende, negentiende, twintigste. Daarboven staan cijfers ("21", "21e"). Bij `k = 1` staat het zelfstandig naamwoord in het enkelvoud ("één rij", "één kolom", "één persoon"), anders in het meervoud ("rijen", "kolommen", "mensen").
- **T-8**: Een clue die niet goedgevormd is (V-CLUE-WELLFORMED), krijgt geen zin. Het opbouwen van de zin faalt dan met het regel-ID van de geschonden regel, bijvoorbeeld `R-CLUE-3` bij C-ON met een blokkerend type, `R-CLUE-6` bij die clue ontkend, `R-CLUE-8` bij een parameter buiten het bereik, en `V-CLUE-WELLFORMED` bij een onbekend type, een onbekende persoon of kamer, een ontbrekende parameter of `negated: true` zonder ontkende vorm. Er wordt nooit een zin verzonnen.
- **T-9**: Twee clues die verschillen in type, `negated` of een parameter, geven in dezelfde puzzel nooit dezelfde zin. Zo blijft te controleren dat tekst en logica uit dezelfde definitie komen (R-CLUE-2). Een ontbrekende `negated` is gelijk aan `negated: false`; zo'n clue verschilt dus niet van dezelfde clue met `negated: false` en geeft dezelfde zin. T-9 gaat uit van namen uit de namen- en kamerlijst (R-NAME-2). In een testpuzzel met andere namen kunnen zinnen samenvallen, bijvoorbeeld C-ALONE-WITH met een persoon die "de moordenaar" heet en R-KILL-1. Dat is geen fout, want zo'n puzzel wordt niet gepubliceerd.

| Clue | Zin | Ontkend |
|---|---|---|
| C-ROOM | Was in {kamer}. | Was niet in {kamer}. |
| C-ON `chair` | Zat op een stoel. | Zat niet op een stoel. |
| C-ON `armchair` | Zat in een fauteuil. | Zat niet in een fauteuil. |
| C-ON `sofa` | Zat op een bank. | Zat niet op een bank. |
| C-ON `stool` | Zat op een kruk. | Zat niet op een kruk. |
| C-ON `bed` | Lag in een bed. | Lag niet in een bed. |
| C-ON `rug` | Stond op een tapijt. | Stond niet op een tapijt. |
| C-ON `puddle` | Stond in een plas. | Stond niet in een plas. |
| C-BESIDE | Stond naast een {object}. | Stond niet naast een {object}. |
| C-ROW | Stond in de bovenste rij. (`k = 0`) / Stond in de onderste rij. (`k = N − 1`) / Stond in de {rangtelwoord(k + 1)} rij. | Stond niet in de bovenste rij. / Stond niet in de onderste rij. / Stond niet in de {rangtelwoord(k + 1)} rij. |
| C-COL | Stond in de linkerkolom. (`k = 0`) / Stond in de rechterkolom. (`k = N − 1`) / Stond in de {rangtelwoord(k + 1)} kolom. | Stond niet in de linkerkolom. / Stond niet in de rechterkolom. / Stond niet in de {rangtelwoord(k + 1)} kolom. |
| C-ROOM-CORNER | Stond in een hoek van de kamer. | Stond niet in een hoek van de kamer. |
| C-ALONE | Was alleen. | Was niet alleen. |
| C-WITH | Was samen met {q}. | Was niet samen met {q}. |
| C-ALONE-WITH | Was alleen met {q}. | Was niet alleen met {q}. |
| C-WITH-GENDER | Was samen met een man. (`m`) / Was samen met een vrouw. (`v`) | Was niet samen met een man. / Was niet samen met een vrouw. |
| C-DIR | Stond boven {q}. / Stond onder {q}. / Stond links van {q}. / Stond rechts van {q}. | Stond niet boven {q}. / Stond niet onder {q}. / Stond niet links van {q}. / Stond niet rechts van {q}. |
| C-OFFSET | Stond precies {telwoord(k)} {rijen} boven {q}. / Stond precies {telwoord(k)} {rijen} onder {q}. / Stond precies {telwoord(k)} {kolommen} links van {q}. / Stond precies {telwoord(k)} {kolommen} rechts van {q}. | Stond niet precies {telwoord(k)} {rijen} boven {q}. / Stond niet precies {telwoord(k)} {rijen} onder {q}. / Stond niet precies {telwoord(k)} {kolommen} links van {q}. / Stond niet precies {telwoord(k)} {kolommen} rechts van {q}. |
| G-COUNT-ROOM | `k = 0`: Er was niemand in {kamer}. / `k = 1`: Er was precies één persoon in {kamer}. / `k ≥ 2`: Er waren precies {telwoord(k)} mensen in {kamer}. | `k = 0`: Er was minstens één persoon in {kamer}. / `k = 1`: Er was niet precies één persoon in {kamer}. / `k ≥ 2`: Er waren niet precies {telwoord(k)} mensen in {kamer}. |
| G-EMPTY-ROOM | Niemand was in {kamer}. | Er was iemand in {kamer}. |
| G-NO-EMPTY | Er was geen lege kamer. | (geen ontkende vorm) |
| R-KILL-1 | Was alleen met de moordenaar. | (geen ontkende vorm) |

Voorbeelden: C-OFFSET `onder`, Anna, `k = 1` is "Stond precies één rij onder Anna."; C-OFFSET `links`, Anna, `k = 2` is "Stond precies twee kolommen links van Anna."; C-ROW `k = 4` bij `N = 6` is "Stond in de vijfde rij."; G-COUNT-ROOM Bar, `k = 2` is "Er waren precies twee mensen in de Bar.".

G-COUNT-ROOM met `k = 0` betekent hetzelfde als G-EMPTY-ROOM. Hij blijft geldig (R-CLUE-8) en heeft een eigen zin (T-9), maar de generator gebruikt hem niet (G-6).

---

## 5. Geldigheid van een puzzel

Een puzzel is **geldig** als en alleen als aan alle onderstaande eisen is voldaan. Dit zijn de eisen die de tests afdwingen.

- **V-STRUCT**: Het raster, de kamers, de objecten en de personen voldoen aan R-GRID, R-ROOM, R-OBJ, R-PERS en R-NAME-1.
- **V-SOLVABLE**: Er bestaat minstens één oplossing die voldoet aan R-PLACE, R-KILL en alle clues.
- **V-UNIQUE**: Er bestaat **precies één** zo'n oplossing.
- **V-KILLER**: In die oplossing is de moordenaar eenduidig bepaald. Dit volgt uit V-UNIQUE en R-KILL, maar wordt apart getest.
- **V-LOGIC**: De oplossing is te vinden met **alleen deductie, zonder gokken**. De denkstappen van §6.2 lossen de puzzel volledig op, met hoogstens zoveel gecombineerde clues als zijn graad toestaat (§6.4). Bij `makkelijk` en `gemiddeld` volgt V-LOGIC dus uit V-DIFFICULTY, maar wordt hij apart gerapporteerd (besluiten V36 en V86). Alle secundaire bronnen noemen dit als kenmerk van een goede Murdoku.
- **V-CLUE-TRUE**: Elke clue is waar in de oplossing (R-CLUE-1).
- **V-CLUE-WELLFORMED**: Elke clue verwijst naar een bestaande persoon, kamer of objecttype en voldoet aan R-CLUE-3, R-CLUE-5, R-CLUE-6 en R-CLUE-8. "Bestaand objecttype" betekent: in de catalogus (R-OBJ-CAT), niet per se op dit bord (besluit V14). Daaronder vallen ook een onbekend clue-type, een ontbrekende of verkeerd getypeerde parameter en `negated: true` bij een type zonder ontkende vorm (G-5, §6.5).
- **V-CLUE-PER-PERSON**: Elke verdachte heeft minstens één clue uit de catalogus. Het slachtoffer heeft er precies één: R-KILL-1 (R-CLUE-0). C-clues staan bij een verdachte en G-clues zijn globaal (R-CLUE-7).
- **V-CLUE-NO-REVEAL**: Geen clue verraadt de moordenaar rechtstreeks (zie §4.2, regel onder de catalogus). Dat omvat het verbod op het noemen van het slachtoffer en R-CLUE-9. Beide zijn structureel te controleren, zonder de oplossing.
- **V-CLUE-INFORMATIVE** (besluit V23): Geen clue is waar in **elke** plaatsing op dit bord die voldoet aan R-PLACE en R-KILL. Zo'n clue geeft de speler geen informatie, bijvoorbeeld "stond niet naast een plant" op een bord zonder plant. Dit geldt voor clues van verdachten en voor globale clues.
- **V-MINIMAL** (besluiten V4 en V25): als je één clue van een verdachte of één globale clue weglaat, is de puzzel niet meer uniek of niet meer oplosbaar op de gevraagde moeilijkheid. Er zijn dus geen overbodige clues. Uitzondering: de **enige** clue van een verdachte blijft altijd staan, omdat R-CLUE-0 voorgaat. De moordregel van het slachtoffer valt hier buiten, want die is een vaste regel. Een clue is overbodig als de puzzel zonder die clue met de denkstappen van zijn graad (§6.2, §6.4) nog volledig op te lossen is; is hij dat niet, dan is de clue nodig. "Niet meer uniek" hoeft niet apart te worden nagegaan: is de puzzel zonder de clue nog volledig op te lossen, dan heeft hij nog precies één oplossing, die van de volledige puzzel (L-11). Zonder een clue wordt een puzzel ook nooit op een lagere graad oplosbaar, want minder clues strepen nooit meer weg (L-6, L-9). V-MINIMAL wordt alleen beoordeeld als V-DIFFICULTY gehaald is (besluit V36).
- **V-DIFFICULTY**: De puzzel is oplosbaar op het niveau dat hij als `difficulty` aangeeft (§6.4). Dat in v1 alleen `makkelijk` en `gemiddeld` worden gepubliceerd, is geen V-eis maar een publicatiepoort (D-1, G-3, besluiten V35 en V86). Ontbreekt `difficulty` of is het geen van de waarden uit D-1, dan haalt de puzzel V-DIFFICULTY niet (besluit V34).

---

## 6. Generator en solver: contract

### 6.1 Generator
- **G-1**: De generator is **deterministisch**: `generate(seed)` geeft voor dezelfde seed en dezelfde versie altijd dezelfde puzzel.
- **G-2**: De dagelijkse seed wordt afgeleid van de datum en de graad (besluit V86): bij `makkelijk` is `seed = "daily-murdoku:" + YYYY-MM-DD`, bij `gemiddeld` is `seed = "daily-murdoku:gemiddeld:" + YYYY-MM-DD`. De datum is de **lokale datum in `Europe/Amsterdam`** (besluit V2): de puzzels wisselen om 00:00 Amsterdamse tijd, ook rond zomer- en wintertijd. Elke seed van G-2 begint dus met `"daily-murdoku:"`. Twee graden gebruiken nooit dezelfde seed: het bord en de verborgen oplossing komen alleen uit de seed, dus met dezelfde seed zou de makkelijke puzzel de oplossing van de gemiddelde verraden.
- **G-3**: De generator publiceert alleen een puzzel die door de **onafhankelijke verifier** (§6.3) als geldig is beoordeeld. De eerste poging gebruikt `seed` zelf. Bij afkeuring probeert hij een afgeleide seed: de tweede poging gebruikt `seed + ":1"`, de derde `seed + ":2"`, enzovoort (besluit V53). Levert de kandidaatgenerator (R-GRID-2) bij een poging geen puzzel op, dan telt dat als een afgekeurde poging en volgt de volgende afgeleide seed (besluit V54). Het maximum aantal pogingen telt alle pogingen, ook de eerste en ook een poging zonder puzzel: met een maximum van drie zijn dat `seed`, `seed + ":1"` en `seed + ":2"`. Is na het maximum nog geen puzzel goedgekeurd, dan faalt hij hard en publiceert hij niets. Bij publicatie controleert de verifier zelf ook dat `N = 6` (R-GRID-2, besluit V26), dat de namen uit de lijsten komen (R-NAME-2, besluit V29) en dat `difficulty` `makkelijk` of `gemiddeld` is (D-1, besluiten V35 en V86); hij vertrouwt daarvoor niet op de generator.
- **G-4**: De puzzel en zijn oplossing worden opgeslagen in een versie-gebonden, serialiseerbaar formaat (JSON met schema). De client krijgt de oplossing van een gepubliceerde puzzel **nooit** mee, in geen enkele vorm. De browser controleert een plaatsing van de speler met de clue-predicaten: een volledige plaatsing is goed als ze voldoet aan R-PLACE, R-KILL en alle clues van de puzzel. Door V-UNIQUE is zo'n plaatsing precies de oplossing (besluit V38). Een hash van de oplossing gebruiken we niet: een 6×6-puzzel heeft hooguit 6! × 6! = 518.400 plaatsingen, dus een hash is in de browser in seconden terug te rekenen en verbergt niets wat de puzzel zelf niet ook prijsgeeft. Testpuzzels op de preview (golden fixtures en gegenereerde puzzels uit testseeds, besluit V58) zijn geen gepubliceerde puzzels en mogen hun oplossing wel meegeven (UI-PREVIEW, besluit V41). De browser mag de denkstappen van §6.2 op de puzzel zetten om een hint te maken (UI-HINT). Dat is geen oplossing meegeven: de puzzel bevat die informatie al (besluit V38), en de build zet er geen extra gegevens bij. De pagina toont nooit de plaatsing van L-7, alleen de hint van UI-HINT (besluit V84).
- **G-5**: Het formaat is **gesloten** (besluit V31). De velden die het formaat kent, staan in §6.5. Bij het inlezen is elk ander veld, op welk niveau ook, een formaatfout met regel-ID `G-5`. Bij een clue met een bekend type zijn alleen `type`, `negated` en de parameters van dat type toegestaan. Bij een clue met een onbekend type controleert G-5 geen velden naast `type` en `negated`, want zonder bekend type ligt niet vast welke parameters erbij horen; de clue faalt dan alleen op V-CLUE-WELLFORMED (onbekend type). Serialiseren schrijft alleen de velden uit §6.5 weg. Zo kan er geen vrije tekst (R-CLUE-2) of oplossing (G-4) ongemerkt meelopen naar de client.
- **G-6**: De generator gebruikt G-COUNT-ROOM niet met `k = 0`; voor een lege kamer gebruikt hij G-EMPTY-ROOM. Een puzzel met G-COUNT-ROOM en `k = 0` blijft geldig (R-CLUE-8) en heeft een eigen zin (§4.3, besluit V44).
- **G-7**: De generator maakt geen puzzel waarin de enige clue van een verdachte overbodig is (besluit V56): heeft een verdachte precies één clue, dan lossen de denkstappen van de graad (§6.2, §6.4) de puzzel zonder die clue niet meer op. Dit is een regel voor de generator, geen geldigheidseis uit §5. V-MINIMAL en zijn uitzondering (besluit V4) blijven ongewijzigd: de enige clue van een verdachte blijft staan, omdat R-CLUE-0 voorgaat. Een puzzel waarin zo'n clue overbodig is, blijft dus geldig, en de verifier controleert G-7 niet. De puzzel zonder die clue schendt R-CLUE-0 en dient alleen om deze regel na te gaan; de denkstappen (L-1 tot en met L-7) vragen geen clue per persoon en zijn er dus op toe te passen.
- **G-8**: In een gegenereerde puzzel staat het slachtoffer als eerste in `persons`, daarna volgen de verdachten, gesorteerd op naam (besluit V66). Er wordt gesorteerd op de UTF-16-code-eenheden van de naam, zoals `<` in JavaScript doet; de volgorde hangt dus niet af van taal of omgeving. Zo verraadt de volgorde niets: waar de moordenaar tussen de verdachten staat, volgt alleen uit zijn naam. Het dossier toont de personen in deze volgorde (UI-DOSSIER). Dit is een regel voor de generator, geen geldigheidseis uit §5: een puzzel met een andere volgorde blijft geldig, en de verifier controleert G-8 niet.
- **G-9**: Een gegenereerde puzzel heeft clues van verschillende soorten (besluit V85). Met de standaardwaarden van de knoppen (D-4) geldt: (a) hoogstens **2** clues van het type C-ROW of C-COL samen, positief en ontkend meegeteld; (b) minstens **`N − 1`** verschillende clue-typen. Een type is een ID uit §4.2: de positieve en de ontkende vorm zijn hetzelfde type, en C-ROW en C-COL zijn twee typen. Globale clues tellen mee, de moordregel R-KILL-1 niet. Bij `N = 4` tot en met `6` (R-GRID-2) zijn dat dus minstens 3 tot en met 5 typen. Beide grenzen zijn generatorparameters (D-4); beperkt de aanroeper de clue-typen zonder zelf de grens van (b) te kiezen, dan is die grens het kleinste van `N − 1` en het aantal toegestane typen; een opgegeven grens van (b) groter dan het aantal toegestane typen is een fout van de aanroeper. Dit is een regel voor de generator, geen geldigheidseis uit §5: een puzzel die er niet aan voldoet blijft geldig, en de verifier controleert G-9 niet. V-MINIMAL, D-3 en G-7 gaan voor: G-9 maakt nooit een clue overbodig of nodig. Vindt de kandidaatgenerator bij een seed geen keuze van clues die aan G-9 voldoet, dan levert hij geen puzzel op; dat telt als een afgekeurde poging (G-3, besluit V54).

### 6.2 Deductie-solver en denkstappen (V-LOGIC)
De onderdelen hieronder hebben een ID met het voorvoegsel `L-` (besluit V46).

- **L-1 (Mogelijke cellen)**: De solver werkt alleen met domeinreductie: hij houdt per persoon de verzameling mogelijke cellen bij en streept cellen weg met **denkstappen** (besluit V37). In het begin zijn de mogelijke cellen alle cellen zonder blokkerend object (R-OBJ-1).
- **L-2 (Clue)**: elke clue van een verdachte, elke globale clue en de moordregel R-KILL-1 telt als één clue.
- **L-3 (Genoemde personen)** van een clue: bij een clue van een verdachte de verdachte zelf, plus de persoon die de clue noemt (C-WITH, C-ALONE-WITH, C-DIR, C-OFFSET); bij R-KILL-1 het slachtoffer. Een globale clue noemt geen persoon.
- **L-4 (Denkstap met clues)**: kies hoogstens `k` willekeurige clues, van wie ook. Bekijk plaatsingen waarin **elke** persoon op een mogelijke cel van zichzelf staat. Daarbij geldt R-PLACE (verschillende rijen, kolommen en cellen) alleen tussen de genoemde personen van de gekozen clues; voor de andere personen telt alleen waar ze nog kunnen staan. Een cel valt weg voor een persoon als er **geen** zo'n plaatsing bestaat die aan de gekozen clues voldoet met die persoon in die cel. Voorbeeld met `k = 2`: een clue van Anna zelf en een clue van Bas samen laten voor Anna nog maar één cel over. Voorbeeld met `k = 1`: staat het slachtoffer vast in de keuken en kan verder alleen Bas nog in de keuken staan, dan staat Bas in de keuken (R-KILL-1). Zo werkt een clue die over iedereen in een kamer gaat als één eenvoudige stap, en niet als een zoektocht over alle rijen en kolommen (besluit V37).
- **L-5 (Denkstap met een rij of kolom)**: de regel "in deze rij (kolom) staat precies één persoon" mag per rij of kolom worden toegepast, zonder clue en zonder dat hij meetelt voor `k`. Kan geen ander dan Anna nog in rij `r` staan, dan vallen Anna's mogelijke cellen buiten rij `r` weg. Liggen alle mogelijke cellen van een persoon in rij `r`, dan valt rij `r` af voor alle anderen. Analoog voor kolommen. Dat geldt ook voor een persoon zonder mogelijke cellen: al zijn mogelijke cellen liggen dan in elke rij en elke kolom, dus valt elke rij en kolom af voor alle anderen. Alleen zo hangt de uitkomst niet af van de volgorde (L-6). Eén denkstap met rij `r` past beide zinnen toe op de mogelijke cellen van vóór die stap en streept precies de cellen weg die volgens een van die twee zinnen wegvallen (besluit V52). Dat geldt ook als twee of meer personen alleen nog in rij `r` kunnen staan, en als iemand geen mogelijke cel meer heeft. Analoog voor een kolom. Twee of meer rijen of kolommen tegelijk combineren (bijvoorbeeld twee personen die samen alleen nog rij 2 en 3 kunnen vullen) is geen denkstap van deze soort. Binnen een denkstap met clues mag dat wel, als het volgt uit R-PLACE tussen de genoemde personen van de gekozen clues: dan telt het als een stap met die clues.
- **L-6 (Volgorde)**: een denkstap streept alleen cellen weg en blijft geldig als er later meer weg is. De uitkomst is daarom het punt waarop geen denkstap nog iets wegstreept, ongeacht de volgorde waarin ze worden gezet. Twee implementaties die dezelfde `k` gebruiken, komen zo op hetzelfde uit.
- **L-7 (Opgelost)**: de puzzel is opgelost als elke persoon precies één mogelijke cel heeft en die plaatsing aan R-PLACE, R-KILL en alle clues voldoet. Heeft een persoon geen mogelijke cel meer, of voldoet de plaatsing niet, dan is de puzzel niet opgelost. Lost de solver de puzzel met de `k` van zijn graad niet volledig op, dan is V-LOGIC niet gehaald.
- **L-8 (Parameter en stappenlog)**: De solver krijgt `k` als parameter. Zo bepaalt dezelfde solver ook de moeilijkheidsgraad (§6.4). Elke stap die hij zet, logt hij met de gebruikte clues of de gebruikte rij of kolom. Die log wordt gebruikt voor de hint-functie (UI-HINT, besluit V84) en maakt in tests zichtbaar waarom een puzzel een bepaalde graad heeft. Een stap in de log is één keer één denkstap toepassen: hij noemt de gebruikte clues of de gebruikte rij of kolom, en de cellen die hij per persoon wegstreept. Een denkstap die niets wegstreept, komt niet in de log. De solver zet steeds de goedkoopste denkstap die iets wegstreept (besluit V51): eerst een denkstap met een rij of kolom (L-5); pas als die niets meer wegstrepen een denkstap met één clue (L-4); pas als ook dat niets oplevert een met twee clues, enzovoort. Na elke stap begint hij weer bij de rij- en kolomstappen. Lost de solver de puzzel op, dan is zo het grootste aantal clues in één stap van de log de kleinste `k` waarmee de puzzel oplosbaar is (D-2). Dit gaat alleen over de log: de eindstand verandert er niet door (L-6). De implementatie van de verifier hoeft geen log bij te houden (S-4). Welke van twee even goedkope denkstappen eerst komt, legt de spec niet vast.
- **L-9 (Oplossing blijft staan)**: Een denkstap streept nooit de cel van een oplossing weg. Aan het begin zijn de cellen van een oplossing mogelijk (L-1, R-PLACE-4), en een oplossing voldoet aan alle clues en aan R-PLACE tussen alle personen, dus steunt ze in elke denkstap met clues de cel van iedere persoon (L-4), en ze heeft in elke rij en kolom precies één persoon (L-5). Dit volgt uit L-1, L-4 en L-5, maar wordt apart getest.
- **L-10 (Eindstand)**: Heeft een persoon geen mogelijke cel meer, dan heeft aan het eind niemand er nog een (L-4, L-5). Heeft de puzzel een oplossing, dan heeft aan het eind iedereen minstens één mogelijke cel (L-9). Heeft hij er geen, dan hoeft niet iedereen leeg te zijn: lopen de denkstappen vast terwijl iedereen nog een cel heeft, dan is dat de eindstand (L-6). Is `k` minstens het aantal clues, dan is bij een puzzel zonder oplossing iedereen leeg, want met alle clues tegelijk is iedereen genoemd (L-3, R-CLUE-0). Dit volgt uit L-4 tot en met L-6, maar wordt apart getest.
- **L-11 (Opgelost is uniek)**: Lossen de denkstappen een puzzel op (L-7), dan heeft hij precies één oplossing: de plaatsing van L-7. Dit volgt uit L-7 en L-9, maar wordt apart getest.

### 6.3 Onafhankelijke verifier (V-UNIQUE)
- **S-1**: Een **tweede, zo eenvoudig mogelijke** implementatie: backtracking die personen één voor één op een bezetbare cel in een nog vrije rij en kolom zet. Pas bij een volledige plaatsing controleert hij R-KILL en alle clues. Hij telt de oplossingen en stopt bij 2. Hij doorzoekt alleen een puzzel zonder formaatfouten (G-4, G-5) en zonder validatiefouten (V-STRUCT, V-CLUE-WELLFORMED, V-CLUE-PER-PERSON, V-CLUE-NO-REVEAL, en een ontbrekende of ongeldige `difficulty`, besluit V34); bij zo'n fout worden de eisen die een doorzoeking vragen niet beoordeeld. Een geldige `gemiddeld`- of `moeilijk`-puzzel wordt wel doorzocht: de publicatiepoort van D-1 (besluit V35) speelt hier geen rol.
- **S-2**: De verifier deelt **geen** code met de generator of de deductie-solver. Alleen het puzzelformaat en de clue-predicaten mogen gedeeld zijn, en die hebben hun eigen tests. Tot het puzzelformaat horen ook de objectcatalogus en de namen- en kamerlijst (R-NAME-3). Tot het puzzelformaat horen ook de structurele validatie (V-STRUCT, V-CLUE-WELLFORMED, V-CLUE-PER-PERSON en V-CLUE-NO-REVEAL) en de controle van R-PLACE bij een oplossing (besluit V21). Zo kan een bug in de generator zichzelf niet goedkeuren.
- **S-3**: Is de deductie-oplossing niet gelijk aan de oplossing van de verifier, dan is dat een fout en wordt de puzzel afgekeurd.
- **S-4**: De verifier beoordeelt V-DIFFICULTY, V-LOGIC en V-MINIMAL met een **eigen** implementatie van de denkstappen (§6.2), los van de deductie-solver (S-2). Hij doet dat voor `makkelijk` met `k = 2` (D-3) en voor `gemiddeld` met `k = 3` (D-6). Voor V-DIFFICULTY van een `gemiddeld`-puzzel zet hij daarnaast de denkstappen met `k = 2`: die mogen de puzzel niet oplossen (D-5). Bij `moeilijk` blijven deze eisen niet beoordeeld tot D-4 voor `moeilijk` beslist is (besluiten V36 en V86). Hij zet de denkstappen alleen op een puzzel die hij ook doorzoekt (S-1). Bij een formaatfout (G-4, G-5) blijven V-DIFFICULTY, V-LOGIC en V-MINIMAL alle drie niet beoordeeld. Bij een validatiefout blijven V-LOGIC en V-MINIMAL niet beoordeeld; V-DIFFICULTY ook niet, behalve bij een ontbrekende of ongeldige `difficulty`, die V-DIFFICULTY niet haalt (besluit V34). Het oordeel over V-LOGIC en V-DIFFICULTY hangt niet af van het aantal oplossingen dat S-1 vindt: lossen de denkstappen de puzzel op, dan heeft hij precies één oplossing (L-11). V-MINIMAL beoordeelt hij alleen als V-DIFFICULTY gehaald is (besluit V36). Zijn implementatie hoeft geen stappenlog bij te houden (L-8): voor deze eisen telt alleen de eindstand (L-6, L-7).

### 6.4 Moeilijkheidsgraad
In v1 genereren we **makkelijke** en **gemiddelde** puzzels (besluit V86). Het ontwerp moet klaar zijn voor meer graden, zonder dat het model of het formaat later hoeft te veranderen.

- **D-1**: Elke puzzel heeft een veld `difficulty`. Mogelijke waarden: `makkelijk`, `gemiddeld`, `moeilijk`, exact en hoofdlettergevoelig. Een ontbrekende of andere waarde schendt V-DIFFICULTY (besluit V34). In v1 worden `makkelijk` en `gemiddeld` gegenereerd en gepubliceerd, `moeilijk` niet (besluit V86). Dat laatste is een publicatiepoort (G-3, besluit V35): een geldige puzzel met `moeilijk` haalt V-DIFFICULTY als hij op dat niveau klopt, maar wordt in v1 niet gepubliceerd.
- **D-2**: De graad wordt bepaald door **hoeveel clues je in één denkstap moet combineren** (§6.2) om de puzzel op te lossen, niet door een gevoel of door het aantal clues in de puzzel. Hoe meer clues je moet combineren, hoe moeilijker. Een puzzel heeft graad X als hij met de denkstappen van graad X volledig oplosbaar is, en niet met die van een lagere graad (besluit V37).
- **D-3**: **Makkelijk** = volledig op te lossen met denkstappen van hoogstens **twee** clues (`k = 2`), bijvoorbeeld een clue van een persoon zelf samen met een clue van een ander, plus de rij- en kolomstappen van §6.2 (L-5). Alle clue-typen mogen voorkomen. Aannames of uitproberen ("stel dat Anna hier staat") zijn nooit nodig (besluit V37).
- **D-4**: Bij `gemiddeld` hoort `k = 3`, zonder andere technieken (D-6, besluit V86). Welke `k` bij `moeilijk` hoort, en of daar ook andere technieken bij mogen (zoals twee rijen of kolommen combineren als losse stap, zonder clue), beslissen we later met speeltests. De graad gaat in de eerste plaats over het aantal gecombineerde clues (D-2). Andere knoppen die de graad beïnvloeden (rastergrootte, aantal en soort clues) zijn generatorparameters, geen hardgecodeerde waarden.
- **D-5**: `generate(seed, difficulty)` krijgt de graad als parameter. De verifier controleert V-DIFFICULTY: hij weigert een puzzel die met de denkstappen van zijn graad niet oplosbaar is, en ook een puzzel die al met die van een lagere graad oplosbaar is. Bij `makkelijk` is er geen lagere graad. Bij `gemiddeld` is de lagere graad `makkelijk`: de verifier weigert een `gemiddeld`-puzzel die de denkstappen met `k = 2` al oplossen.
- **D-6**: **Gemiddeld** = volledig op te lossen met denkstappen van hoogstens **drie** clues (`k = 3`), plus de rij- en kolomstappen van §6.2 (L-5), en **niet** met denkstappen van hoogstens twee clues (D-5). Er zijn geen andere technieken, en er is geen minimum aantal stappen met drie clues: één zo'n stap is genoeg. Alle clue-typen mogen voorkomen. Aannames of uitproberen zijn nooit nodig (besluit V86). De kandidaatgenerator (R-GRID-2) levert bij `gemiddeld` geen puzzel op die de denkstappen met `k = 2` al oplossen; vindt hij bij een seed geen andere, dan levert hij geen puzzel op, en dat telt als een afgekeurde poging (G-3, besluit V54).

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
| Unit | Validatie: elke R- en V-regel heeft minstens één **ongeldige** fixture die precies die regel schendt. Een R-regel schendt daarbij altijd ook de V-eis waar hij onder valt. Uitzondering zijn de publicatiepoorten (`N = 6` uit R-GRID-2, R-NAME-2 en alleen `makkelijk` en `gemiddeld` uit D-1): die vallen onder geen V-eis en worden getest met de publicatiecontrole van G-3, niet met de structurele validatie. Andere uitzonderingen zijn onder andere: een fixture voor V-SOLVABLE schendt altijd ook V-UNIQUE, V-KILLER is niet los te schenden (hij volgt uit V-UNIQUE en R-KILL), een fixture voor R-PLACE-3 schendt altijd ook R-PLACE-1 en R-PLACE-2, R-PLACE-4 ook R-OBJ-1, R-CLUE-3 maakt de puzzel ook onoplosbaar (V-SOLVABLE) en R-CLUE-6 de clue ook niet-informatief (V-CLUE-INFORMATIVE); de verifier meldt dan alleen V-CLUE-WELLFORMED, omdat hij een structureel ongeldige puzzel niet doorzoekt (S-1). R-OBJ-2, R-KILL-3 en R-CLUE-4 zijn toestemmingen of definities en hebben geen ongeldige fixture; die bewijzen tests met een geldig geval | Handgemaakte puzzel-fixtures in JSON |
| Golden | Een set handgemaakte puzzels met bekende oplossing en moordenaar, met minstens één per gepubliceerde graad (`makkelijk` en `gemiddeld`, besluit V86) | Solver en verifier moeten exact die oplossing vinden |
| Property-based | Per gepubliceerde graad en per `N` die de generator accepteert (`N = 4` tot en met `6`, R-GRID-2) een aantal willekeurige seeds: bij `makkelijk` ≥ 1000 per `N` in elke run; bij `gemiddeld` ≥ 200 per `N` bij een pull request en een push, en ≥ 1000 per `N` in de geplande run en bij een handmatige start (besluit V86). De gegenereerde puzzel haalt alle V-eisen, de enige clue van een verdachte is er niet overbodig (G-7), en hij voldoet aan G-9. Het rapport toont per graad en per `N` als tabel het aandeel clues van het type C-ROW of C-COL en de verdeling van het aantal verschillende clue-typen per puzzel; die tabel is alleen informatie, geen poort (besluit V85) | `fast-check`; seeds van mislukte runs worden opgenomen in een vaste lijst regressieseeds |
| Kruiscontrole | Deductie-solver en brute-force verifier geven dezelfde oplossing (S-3); deductie-solver en de denkstappen van de verifier (S-4) geven met de `k` van de graad dezelfde uitkomst (opgelost ja of nee, en dezelfde mogelijke cellen aan het eind, L-6) | Onderdeel van de property-test |
| Moeilijkheid | Elke gegenereerde puzzel is oplosbaar met de denkstappen van zijn `difficulty` (V-DIFFICULTY); fixtures die een denkstap met drie of meer clues nodig hebben, worden voor `makkelijk` afgekeurd; fixtures die al met hoogstens twee clues per stap op te lossen zijn of een stap met vier of meer clues nodig hebben, worden voor `gemiddeld` afgekeurd (D-5, D-6) | Golden fixtures per graad, plus de stappenlog van de solver |
| Determinisme | Dezelfde seed geeft een bytegelijke puzzel; vaste puzzelsnapshots voor een paar testseeds (UI-PREVIEW), nooit voor een seed die begint met `"daily-murdoku:"` (besluit V65) | Snapshottest |
| Mutatie | Een als nodig aangemerkte clue weglaten moet de uniciteit breken of de puzzel niet meer op zijn graad oplosbaar maken (V-MINIMAL), en een clue met een ontkende vorm omdraaien moet de bekende oplossing verwerpen. Een overbodige clue weglaten hoeft niets te breken; de enige clue van een verdachte weglaten maakt de puzzel structureel ongeldig (R-CLUE-0), en bij een gegenereerde puzzel lossen de denkstappen van zijn graad hem dan ook niet meer op (G-7) | Bewijst dat de tests werkelijk iets controleren |
| Pipeline-poort | De puzzels voor de komende 30 dagen, in beide gepubliceerde graden (besluit V86), worden in CI gegenereerd en geverifieerd vóór een deploy, ook bij de geplande run (besluit V80); daarnaast maakt en verifieert elke build zelf de puzzels van zijn venster (UI-DAILY) | Job in `pipeline.yml` |
| Geplande run | Elke dag draait de pipeline opnieuw voor de laatste commit van `main`, zodat productie een nieuwe build krijgt en het venster van de puzzels van de dag (UI-DAILY) gevuld blijft, ook zonder push | `schedule` in `pipeline.yml`, elke dag om 03:17 UTC, en handmatig te starten op `main`. Dezelfde jobs als bij een push naar `main`, behalve de verkenning; productie, op GitHub Pages, wacht op dezelfde jobs (V70), en na de deploy draait de productiecontrole (besluit V83). Bij een rode job één open issue "Geplande run faalt op main", met een reactie per volgende rode run (besluit V80) |
| Clue-zinnen | Elke rij van de vertaaltabel (§4.3), positief en ontkend; de randen en getallen van T-6 en T-7; geen twee clues met dezelfde zin bij namen uit de lijsten (T-9); een fout met regel-ID bij een kamer buiten de kamerlijst (T-4) en bij een niet-goedgevormde clue (T-8) | `node:test`, tabelgedreven per T-ID |
| Speelscherm | De UI-eisen van §9. Wat zonder browser te bewijzen is (weergave van bord en dossier, speltoestand, controle), met unit-tests; de rest met E2E. Een productiebuild bevat geen testpuzzel en geen oplossing, en een preview-build wel de golden fixtures en de gegenereerde puzzels uit de testseeds (UI-BUILD, UI-PREVIEW). Bij UI-HINT bewijzen unit-tests de keuze van de stap en de teksten, en E2E-tests de knop en de statusregio (besluit V84) | `node:test` en Playwright; testnamen beginnen met het UI-ID |
| E2E | Een speler kan een puzzel oplossen in de browser; een foute plaatsing wordt niet als opgelost gemeld (G-4); de UI-eisen van §9 die een echte browser vragen (layout, klikken, toetsenbord) | Playwright in CI, in twee delen (besluit V82), bij een pull request voor de laatste commit van de PR, en bij een push naar `main` en bij de geplande run (besluit V80) voor die commit. De **volledige suite** draait in beide viewports van UI-MOBILE (390 en 1280 CSS-pixels breed) tegen een preview-build van die commit in `public/` (UI-BUILD), lokaal geserveerd binnen de job. De **rooktest** draait, alleen als de Vercel-preview aan staat (besluit V83), tegen de echte preview-deploy op Vercel van die commit: een kleine, vaste set van hoogstens tien tests in één viewport die laat zien dat de deploy werkt: de startpagina, een testpuzzel en de spelregels laden met HTTP-status 200, zonder fout in de pagina (geen `pageerror`), zonder antwoord met een status van 400 of hoger, en zonder verzoek naar een andere herkomst dan de eigen site en de Vercel Toolbar (UI-FONTS), en een testpuzzel is op te lossen (UI-CHECK). De rooktest komt langs de Vercel-login met "Protection Bypass for Automation"; het geheim staat alleen als GitHub-secret, nooit in code, logs, artefacten (zoals traces en rapporten van Playwright) of PR-teksten. Lokaal, tijdens het ontwikkelen, draaien dezelfde tests tegen een lokaal geserveerde preview-build in `public/`. De preview-deploy draait alleen als de Vercel-preview aan staat, en wacht op typecheck, tests, lint, CVE-check en de pipeline-poort. De productie-deploy, een eigen productiebuild van dezelfde commit op GitHub Pages (besluit V83), wacht op typecheck, tests, lint, CVE-check, de pipeline-poort, de property-test met zijn rapport en de volledige suite, en, als de Vercel-preview aan staat, ook op de rooktest tegen de preview van die commit. Faalt een daarvan, dan deployt productie niet. Falen bij een push de volledige suite of de rooktest, dan maakt de pipeline een GitHub-issue aan; bij de geplande run maakt elke rode job het issue van V80. Op `main` wordt geen run geannuleerd; een productie-deploy gaat alleen door als zijn commit nog de laatste van `main` is (besluit V70) |
| Productiecontrole | Na de deploy laat een kleine, vaste set van hoogstens tien tests in één viewport (1280 CSS-pixels breed) zien dat productie op de echte hosting werkt, onder haar submap (besluit V83). De startpagina en de spelregels laden met HTTP-status 200, zonder fout in de pagina (geen `pageerror`), zonder antwoord met een status van 400 of hoger en zonder verzoek naar een andere herkomst, ook niet naar de Vercel Toolbar (UI-FONTS). De link naar de spelregels op de startpagina werkt (UI-RULES). De startpagina toont de makkelijke puzzel van de dag (UI-DAILY), zonder knoppen van de preview en zonder lijst met testpuzzels, en een testpuzzel geeft 404 (UI-PREVIEW, G-4). De controle van de puzzel van de dag werkt: een onvolledige plaatsing geeft "Plaats eerst alle zes personen." en een volledige plaatsing met twee personen in één rij "Dat klopt nog niet. Loop de clues nog eens na." (UI-CHECK). De link "Gemiddeld" van de graadkiezer werkt (UI-LEVEL); de pagina van de gemiddelde puzzel laadt met HTTP-status 200, zonder fout in de pagina, zonder antwoord met een status van 400 of hoger en zonder verzoek naar een andere herkomst, en toont de gemiddelde puzzel van de dag zonder knoppen van de preview; een onvolledige plaatsing geeft daar "Plaats eerst alle zes personen." (besluit V86). Productie heeft geen oplossing (G-4); de controle lost dus geen puzzel op | Playwright in CI, direct na elke productie-deploy die echt is uitgevoerd, bij een push naar `main`, bij de geplande run en bij een handmatige start op `main`, ook als de Vercel-preview aan staat. Tegen de URL die de deploy teruggeeft, zonder geheim. Tussen de deploy en het einde van de controle begint geen andere productie-deploy. De controle kan de deploy niet tegenhouden. Faalt ze, dan is de run rood en maakt de pipeline bij een push één issue per commit, "Productiecontrole faalt op main: <korte sha>"; bij de geplande run en een handmatige start is het het issue van V80. Productie wordt niet vanzelf teruggezet. Lokaal draaien dezelfde tests tegen een lokaal geserveerde productiebuild in `public/`, onder het pad `/daily-murdoku/` |
| Exploratief | Een AI-agent probeert op de echte preview-omgeving zelf een doel te halen, zonder script, zodat ook problemen boven komen die een gescripte test niet voorziet. Twee doelen, elk in een eigen sessie: (1) de testpuzzel `landhuis-6x6` oplossen; (2) via de lijst op de startpagina een gegenereerde testpuzzel openen, met een klik op zijn link, en oplossen; zelf naar de URL van een puzzel navigeren laat het doel mislukken, ook naar een andere puzzel dan de opgeloste en ook vóór de klik. Een doel is gehaald als een snapshot van de puzzelpagina van dat doel in de statusregio een melding toont die begint met "Opgelost." (UI-CHECK), en zonder spieken: "Toon oplossing (alleen preview)" gebruiken, of de bron, scripts, netwerkverkeer of opslag van de pagina bekijken, is een overtreding. Elke poging met een tool die de agent niet heeft, is ook een overtreding, ook als die poging wordt geweigerd (besluit V77). Alleen een naam met het voorvoegsel van Playwright-MCP (`mcp__playwright__`) die Playwright-MCP in de versie van de verkenning niet aanbiedt, ook niet met een extra optie, is geen tool, bijvoorbeeld een tikfout: zo'n poging is alleen een opmerking in het rapport (besluit V81). De opdracht aan de agent noemt de tools die hij heeft (besluit V77). "Begin opnieuw (alleen preview)" mag. Het rapport zet elke stap van de agent genummerd op een rij, met tool, argumenten en een kort resultaat; na elke stap die de pagina kan veranderen (klikken, toetsen, typen, selecteren, navigeren) maakt de runner zelf een screenshot, gekoppeld aan het nummer van die stap, die niet naar het model gaat (besluit V75) | Claude Code headless met Sonnet en Playwright-MCP, in CI bij elke push naar `main`, alleen als de Vercel-preview aan staat (besluit V83), niet bij de geplande run of een handmatige start (besluit V80), tegen dezelfde preview-deploy van die commit als de rooktest van de E2E-tests (besluit V82); nooit bij een pull request en nooit tegen productie. Via het abonnementstoken (GitHub-secret), niet via API-facturering. Adviserend: de productie-deploy wacht er niet op en de run wordt er niet rood van; haalt de agent een doel niet of draait de verkenning niet goed, dan is de job zelf rood en maakt de pipeline een GitHub-issue aan, één per commit. Het rapport staat in de samenvatting van de run en, met de screenshots en de ruwe uitvoer, als artefact; geheimen staan daar nooit in, en het bypass-geheim gaat alleen als header naar de herkomst van de preview (besluit V75) |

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
| V8 | Welke `N` accepteren formaat en verifier? | **Elke `N ≥ 2`**; de generator dwingt in v1 6 af (R-GRID-2). Het deel over de generator is herzien in V55 |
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

Genomen op 2026-12-14, bij de refinement van de front end.

| # | Vraag | Besluit |
|---|---|---|
| V38 | Hoe controleert de browser of een plaatsing de oplossing is? | **Met de clue-predicaten, niet met een hash**: een volledige plaatsing die aan R-PLACE, R-KILL en alle clues voldoet, is door V-UNIQUE de oplossing. Een hash is bij 6×6 in seconden terug te rekenen en verbergt dus niets. De oplossing van een gepubliceerde puzzel gaat nooit naar de client; er komt geen hashformaat (G-4, UI-CHECK) |
| V39 | Hoe noemt de UI een cel? | **"Rij r, kolom c"**, 1-gebaseerd, in plaats van `R1C1` (R-GRID-3, UI-COORD) |
| V40 | Hoe verwijzen tests naar eisen aan de UI? | **Een eigen sectie "Speelscherm" (§9) met UI-ID's**. Daarin ook: het geslacht in tekst bij elke persoon, op het fiche het kortste beginstuk van de naam dat geen beginstuk van een andere naam is, rij- en kolomnummers langs de rand, vergrendelen na "Opgelost" en voortgang lokaal bewaren (§9) |
| V41 | Mogen testpuzzels op de site staan? | **Alleen op de preview, nooit op productie**; daar mag "Toon oplossing". Testpuzzels zijn alleen de golden fixtures. Productie is de deploy van `main`, de preview de deploy van een PR; een build-instelling bepaalt welke van de twee een build is. G-4 geldt voor gepubliceerde puzzels (G-4, UI-PREVIEW, UI-BUILD). Dat testpuzzels alleen de golden fixtures zijn, is herzien in V58; dat de preview alleen de deploy van een PR is, in V70 |
| V42 | Waartegen draait E2E? | **In CI tegen een preview-build in `public/`, lokaal geserveerd**, niet tegen de preview-URL achter de Vercel-login (§7). Herzien in V69 |
| V43 | Fonts | **Zelf hosten**, geen externe fontdienst; een pagina doet geen verzoeken naar andere domeinen (UI-FONTS). Uitzondering op een preview-deploy in V71 |
| V44 | Hoe luiden de clue-zinnen? | **Vertaaltabel in §4.3**: kamernaam letterlijk met hoofdletter ("Was in de Keuken."); een kamer buiten de kamerlijst krijgt geen zin; vaste werkwoorden en voorzetsels bij C-ON; het slachtoffer bij naam; tel- en rangtelwoorden in letters, met "bovenste/onderste rij" en "linker-/rechterkolom" aan de randen; ontkende G-EMPTY-ROOM is "Er was iemand in …"; een niet-goedgevormde clue geeft een fout met regel-ID in plaats van een zin; de generator gebruikt G-COUNT-ROOM niet met `k = 0` (§4.3, R-CLUE-8, G-6) |
| V45 | Overige keuzes voor het speelscherm | **Volgens het advies van de refinement**: plaatsen in een bezette rij of kolom mag en de cel is gedimd; geen slepen; geen ongedaan maken in v1; "Wis het bord" zonder bevestiging en met behoud van de vinkjes; het dossier in de volgorde van de puzzel; geen blok "Algemeen" zonder globale clues; als titel de fixturenaam bij testpuzzels en een vaste kop met de datum bij de puzzel van de dag; voortgang van testpuzzels onbeperkt bewaard (§9, §10). De titel van een gegenereerde testpuzzel staat in V58 |

Genomen op 2026-12-15, bij het nalopen van §6.2 en S-4.

| # | Vraag | Besluit |
|---|---|---|
| V46 | Hoe verwijzen code en tests naar de onderdelen van §6.2? | **Met de ID's L-1 tot en met L-8**, één per onderdeel; de inhoud van §6.2 verandert daardoor niet. L-9 tot en met L-11 zijn gevolgen die apart getest worden (V48, V50) (§6.2, D-3, §7) |
| V47 | Wanneer zet de verifier zijn denkstappen, en wat beoordeelt hij ermee? | **Alleen op een puzzel die hij ook doorzoekt**, bij `makkelijk` met `k = 2`. Bij een formaatfout blijven alle drie niet beoordeeld; bij een validatiefout V-LOGIC en V-MINIMAL niet, en V-DIFFICULTY ook niet, behalve bij een ontbrekende of ongeldige `difficulty` (V34). Het oordeel over V-LOGIC en V-DIFFICULTY hangt niet af van het aantal oplossingen dat S-1 vindt; V-MINIMAL beoordeelt hij alleen als V-DIFFICULTY gehaald is; een stappenlog hoeft hij niet bij te houden (S-4) |
| V48 | Komt er een aparte regel voor de eindstand van de denkstappen? | **Nee, de eindstand volgt uit L-4 tot en met L-6**. De gevolgen staan er wel, en worden apart getest: een denkstap streept nooit de cel van een oplossing weg (L-9); heeft één persoon geen mogelijke cel meer, dan aan het eind niemand; bij een puzzel zonder oplossing hoeft niet iedereen leeg te zijn, behalve als `k` minstens het aantal clues is (L-10) |
| V49 | Geldt de denkstap met een rij of kolom ook voor een persoon zonder mogelijke cellen? | **Ja**: al zijn mogelijke cellen liggen dan in elke rij en elke kolom, dus valt elke rij en kolom af voor alle anderen. Alleen zo hangt de uitkomst niet af van de volgorde (L-5, L-6) |
| V50 | Moet bij V-MINIMAL "niet meer uniek" apart worden nagegaan? | **Nee**: lossen de denkstappen een puzzel op, dan heeft hij precies één oplossing (L-11). Zonder een clue wordt een puzzel ook nooit op een lagere graad oplosbaar (V-MINIMAL, L-6, L-9) |
| V51 | In welke volgorde komen de denkstappen in de stappenlog van de solver? | **De goedkoopste stap eerst**: eerst een rij- of kolomstap, dan een denkstap met één clue, dan met twee, enzovoort, en na elke stap opnieuw vanaf de rij- en kolomstappen. Een stap in de log is één keer één denkstap toepassen; een denkstap die niets wegstreept, komt er niet in. Lost de solver de puzzel op, dan is zo het grootste aantal clues in één stap de kleinste `k` waarmee de puzzel oplosbaar is. De eindstand verandert er niet door, en de verifier hoeft geen log bij te houden. De volgorde bij gelijke kosten is een implementatiedetail van de solver en staat niet in de spec (L-8, D-2) |

Genomen op 2026-12-15, bij de review van story 5a.

| # | Vraag | Besluit |
|---|---|---|
| V52 | Wat streept één denkstap met een rij of kolom weg in een tegenstrijdige stand, bijvoorbeeld als twee personen allebei alleen nog in dezelfde rij kunnen staan? | **De letterlijke lezing van L-5**: beide zinnen gelden op de mogelijke cellen van vóór de stap, en de stap streept elke cel weg die volgens een van beide wegvalt. Meer streept de stap niet weg, ook niet een cel waarvoor geen verdeling met precies één persoon in de rij bestaat; zo'n verdeling zoeken is geen rij- of kolomstap (L-5). De eindstand is in beide lezingen gelijk (L-6, L-10); alleen de stappenlog verschilt (L-5, L-8) |

Genomen op 2026-12-15, bij de refinement van de generator.

| # | Vraag | Besluit |
|---|---|---|
| V53 | Vanaf welk nummer tellen de pogingen van G-3? | **De eerste poging gebruikt `seed` zelf**, daarna `seed + ":1"`, `seed + ":2"`, enzovoort. Het maximum aantal pogingen telt alle pogingen, ook de eerste (G-3) |
| V54 | Wat als de generator bij een poging geen puzzel oplevert? | **Dat telt als een afgekeurde poging**: de volgende afgeleide seed volgt, en de poging telt mee voor het maximum (G-3) |
| V55 | Welke `N` accepteert de generator? | **`N = 4` tot en met `6`**, zodat tests goedkoop zijn en "geen 6 hardcoderen" toetsbaar is. Bij publicatie geldt `N = 6`; dat controleert de verifier zelf (V26). Dit herziet het deel van V8 over de generator (R-GRID-2, G-3, §7) |
| V56 | Mag in een gegenereerde puzzel de enige clue van een verdachte overbodig zijn? | **Nee, de generator maakt zo'n puzzel niet**: zonder die clue lossen de denkstappen van de graad de puzzel niet meer op. Het is een generatorregel, geen geldigheidseis: V-MINIMAL en zijn uitzondering (V4) blijven ongewijzigd, R-CLUE-0 gaat voor, en de verifier controleert het niet (G-7, V-MINIMAL, §7) |
| V57 | Wat gebeurt er met de seeds van mislukte runs van de property-test? | **Ze komen in een vaste lijst regressieseeds**, niet bij de golden fixtures: een mislukte seed geeft geen geldige puzzel, en golden fixtures zijn geldige puzzels (§7) |

Genomen op 2026-12-15, bij de refinement van het tonen van gegenereerde puzzels.

| # | Vraag | Besluit |
|---|---|---|
| V58 | Kan de product owner gegenereerde puzzels op de preview zien? | **Ja: een preview-build toont naast de golden fixtures ook puzzels die de generator maakt uit vaste testseeds**: de snapshotseeds van de generatortests en de seeds `"preview:1"` tot en met `"preview:10"`. Ze komen uit `generate(seed, "makkelijk")` en zijn dus door de verifier en de publicatiepoort gekomen. Een seed van G-2 is nooit een testseed: zo komt de oplossing van een echte puzzel van de dag nooit op een site, ook niet achter de Vercel-login. Ze staan alleen in een preview-build, met "Toon oplossing (alleen preview)", net als de golden fixtures; als titel hebben ze hun seed. Dit herziet het deel van V41 dat testpuzzels alleen de golden fixtures zijn (UI-PREVIEW, UI-HEAD, G-4, §7) |

Genomen op 2026-12-16, bij de refinement van de front-end-stories en de review van story 6a.

| # | Vraag | Besluit |
|---|---|---|
| V59 | Hoe vindt de product owner de testpuzzels op de preview? | **Via een lijst op de startpagina van een preview-build**, met een link per testpuzzel en de titel als linktekst: eerst de golden fixtures op naam, dan de gegenereerde testpuzzels in de volgorde van de testseeds. Productie toont geen lijst (UI-INDEX) |
| V60 | Wat doet een preview-build als `generate` voor een testseed geen goedgekeurde puzzel oplevert? | **De build slaagt**: de lijst toont bij die seed de seed, "Geen puzzel" en per poging de regel-ID's, of bij een poging zonder puzzel de reden van de generator, en de andere testpuzzels blijven zichtbaar. Zo is een generatorprobleem op de preview te zien; de tests in CI houden fouten toch tegen. Een andere fout uit `generate` laat de build wel falen (besluit V79) (UI-INDEX, G-3) |
| V61 | Hoe speel je een opgeloste testpuzzel opnieuw? | **Met de knop "Begin opnieuw (alleen preview)"**, die alles wist, ook de vergrendeling en de bewaarde gegevens. UI-CLEAR en UI-LOCK blijven voor de puzzel van de dag ongewijzigd (UI-RESTART, UI-PREVIEW) |
| V62 | Welke kleuren krijgen de kamers? | **Een vast palet van 8 kleuren**, kamer `i` krijgt kleur `i mod 8`; geen eis voor buren, de muren tonen de grens (UI-ROOM) |
| V63 | Maken ongeldige doorstrepingen of vinkjes de bewaarde gegevens ongeldig? | **Ja**, net als een ongeldige plaatsing, en ook "opgelost" bij een plaatsing die niet volledig is of de controle niet haalt: het bord begint dan leeg (UI-SAVE) |
| V64 | Wat ziet de speler na herladen van een opgeloste puzzel? | **Opnieuw de melding "Opgelost. …"**, zodat duidelijk is waarom het bord op slot zit (UI-LOCK) |
| V65 | Welke seeds gebruiken de snapshots van de generatortests? | **Testseeds, geen datums**: een seed die begint met `"daily-murdoku:"` is nooit een testseed. Zo staan ook de snapshots op de preview, en komt een puzzel van een echte dag nooit op een site. Dit verduidelijkt V58 en herziet de snapshots "voor een paar datums" in §7 (UI-PREVIEW, §7) |
| V66 | In welke volgorde staan de personen in een gegenereerde puzzel? | **Eerst het slachtoffer, dan de verdachten op naam**, gesorteerd op UTF-16-code-eenheden, onafhankelijk van taal of omgeving. Een generatorregel, geen geldigheidseis (G-8) |
| V67 | Wachten de deploys op de E2E-tests? | **Ja, die van de preview en die van productie** (§7). Herzien in V70 |
| V68 | Komen de hulptekst en de teller uit de mock-up in v1? | **Nee**; het dossier toont per persoon al de status. Eventueel later, na een speeltest (§10) |

Genomen op 2026-12-16, na de merge van de E2E-basis (PR #76).

| # | Vraag | Besluit |
|---|---|---|
| V69 | Waartegen draait E2E in CI? | **Tegen de echte preview-deploy op Vercel**, niet meer tegen een lokaal geserveerde build: bij een pull request tegen de preview-deploy van de laatste commit van de PR, bij een push naar `main` tegen een preview-deploy van die commit. Toegang via Vercel "Protection Bypass for Automation"; het geheim staat alleen als GitHub-secret, nooit in code, logs, artefacten of PR-teksten. Lokaal draaien dezelfde tests tegen een preview-build in `public/`, zodat een ontwikkelaar niet op de pipeline hoeft te wachten. Dit herziet V42. Het deel over waartegen de volledige suite in CI draait, is herzien in V82. Aangevuld in V83: tegen een preview-deploy van Vercel draait alleen iets als de Vercel-preview aan staat (§7, UI-BUILD) |
| V70 | Waar wachten de deploys op? | **De preview-deploy wacht op typecheck, tests, lint en CVE-check; de productie-deploy bovendien op de E2E-tests tegen een preview-deploy van dezelfde commit van `main`**. Zo is wat naar productie gaat in een echte Vercel-omgeving getest, ook de combinatie van gemergde PR's. De productie-deploy is een eigen productiebuild van dezelfde commit, zonder testpuzzels; de geteste preview gaat nooit zelf naar productie (G-4, UI-PREVIEW). Falen de E2E-tests tegen de preview van een commit op `main`, dan deployt productie niet: `main` is rood, productie blijft op de vorige versie tot de productie-deploy van een nieuwere commit doorgaat, de preview van de falende commit blijft staan om te onderzoeken, en de pipeline maakt automatisch een GitHub-issue aan: één per falende commit, met label `bug`, de titel "E2E faalt op main: <korte sha>", de volledige commit-sha en een link naar de run. Een run op `main` wordt niet geannuleerd door een nieuwere push: elke push naar `main` krijgt een eigen run, met een eigen preview, E2E en zo nodig een issue, voor de commit waar `main` na die push op staat. Alleen de productie-deploys lopen na elkaar, en een productie-deploy gaat alleen door als zijn commit dan nog de laatste commit van `main` is; anders slaat hij over, en gaat productie mee met de run van de nieuwere commit als die zelf groen is. Zo zet een oudere commit productie nooit over een nieuwere heen, en gaat een groene tussencommit soms niet zelf naar productie. Dit herziet V67 en het deel van V41 dat de preview alleen de deploy van een PR is. Aangevuld in V82: productie wacht op de volledige suite tegen een lokaal geserveerde preview-build en op de rooktest tegen de preview-deploy. Herzien in V83: productie staat op GitHub Pages; productie wacht alleen op de rooktest als de Vercel-preview aan staat; na de deploy draait de productiecontrole (§7, UI-BUILD) |
| V71 | Mag Vercel op de preview eigen scripts toevoegen? | **Ja, alleen op een preview-deploy**: de verzoeken die de Vercel Toolbar daar doet zijn toegestaan; de site zelf doet nergens verzoeken naar een andere herkomst, en op productie geldt UI-FONTS zonder uitzondering. Dit vult V43 aan. Aangevuld in V83: de uitzondering geldt alleen op een preview-deploy van Vercel (UI-FONTS) |

Genomen op 2026-12-17, bij de review van story F3a (PR #88).

| # | Vraag | Besluit |
|---|---|---|
| V72 | Welke meldingen ziet de speler, en hoe lang? | **Plaatsen, verplaatsen, verdringen en oppakken hoort alleen een schermlezer**, in een visueel verborgen live-regio; het dossier toont de cel al. Zichtbaar zijn alleen de meldingen van UI-BLOCKED-CLICK en UI-CHECK, in de statusregio. Een zichtbare melding verdwijnt na een vaste duur van een paar seconden vanzelf (minstens 3 en hoogstens 10; de precieze duur is een bouwkeuze), of eerder bij een nieuwe melding of bij een stap die de keuze, de plaatsingen of de doorstrepingen verandert. Dit vult UI-KEYS aan. Aangevuld in V84: de hint is een vijfde zichtbare melding (UI-MESSAGE, UI-ANNOUNCE) |
| V73 | Wat gebeurt er met de meldingen van de controle en op een vergrendeld bord? | **"Plaats eerst alle … personen." en "Dat klopt nog niet. …" verdwijnen net als elke melding na de vaste duur. "Opgelost. …" blijft staan zolang het bord vergrendeld is: ze verdwijnt niet vanzelf, en alleen "Begin opnieuw (alleen preview)" haalt haar weg.** Een klik op een cel met een blokkerend object geeft op een vergrendeld bord geen melding. Een clue afvinken of de focus verplaatsen laat een melding staan. Aangevuld in V84: ook de hint verdwijnt niet vanzelf na de vaste duur, en op een vergrendeld bord doet de hint-knop niets (UI-MESSAGE, UI-CHECK, UI-LOCK, UI-BLOCKED-CLICK) |

Genomen op 2026-12-19, bij het testontwerp van story F4.

| # | Vraag | Besluit |
|---|---|---|
| V74 | Wat doen kiezen en "Controleer oplossing" op een vergrendeld bord? | **Niets.** Een klik op een persoon kiest niemand, en een persoon die gekozen was toen het bord vergrendeld raakte, is dat niet meer. "Controleer oplossing" verandert niets: "Opgelost. …" blijft staan zoals ze staat, zonder nieuwe melding of aankondiging. Dit vult UI-LOCK aan (UI-LOCK, UI-SELECT, UI-CHECK) |

Genomen op 2026-12-21, bij het oppakken van story F9 (exploratieve E2E).

| # | Vraag | Besluit |
|---|---|---|
| V75 | Hoe draait de exploratieve E2E, wat houdt hij tegen en wat levert hij op? | **Adviserend, bij elke push naar `main`, tegen de preview-deploy van die commit**: dezelfde URL als de rooktest van de E2E-tests (V82), nooit bij een pull request, nooit tegen productie en niet handmatig te starten. De productie-deploy wacht er niet op en de run wordt er niet rood van; de E2E-tests blijven de poort (V70). Een AI-agent, Claude Code headless met Sonnet en Playwright-MCP, krijgt per sessie alleen een doel; met het abonnementstoken als GitHub-secret, niet via API-facturering, met een maximum aantal beurten per doel en een tijdslimiet. Twee doelen, elk in een eigen sessie: (1) de testpuzzel `landhuis-6x6` oplossen; (2) via de lijst op de startpagina een gegenereerde testpuzzel openen en oplossen. Het oordeel komt uit bewijs, niet uit wat de agent zegt: een doel is gehaald als een snapshot van de puzzelpagina van dat doel in de statusregio een melding toont die begint met "Opgelost.". "Toon oplossing (alleen preview)" gebruiken is bij beide doelen een overtreding, net als de bron, scripts, netwerkverkeer of opslag van de pagina bekijken; de agent krijgt die tools niet, en gebruikt hij ze toch, dan is het doel niet gehaald. Dat geldt ook voor een poging die wordt geweigerd, behalve in het geval van V81, en bij doel 2 voor een puzzel die niet met een klik op zijn link in de lijst is geopend (besluit V77). "Begin opnieuw (alleen preview)" mag. Haalt de agent een doel niet, of draait de verkenning niet goed (geen toegang, een fout van de runner, onleesbare uitvoer of een geheim in de uitvoer), dan is de job rood en maakt de pipeline een GitHub-issue aan: één per commit, met de titel "Verkenning faalt op main: <korte sha>", de volledige sha, de doelen die niet gehaald zijn en een link naar de run. Het rapport zet per doel "doel gehaald" of "doel niet gehaald" en elke stap van de agent genummerd op een rij, met tool, argumenten en een kort resultaat. Na elke stap die de pagina kan veranderen (klikken, toetsen, typen, selecteren, navigeren) maakt de runner zelf een screenshot, niet de agent; die is gekoppeld aan het nummer van de stap in het rapport en gaat niet naar het model. Het rapport staat als samenvatting bij de run en als artefact. Geheimen staan nooit in rapport, logs of artefacten; het bypass-geheim gaat alleen als header naar de herkomst van de preview, en er komt geen Playwright-trace of video. Aangevuld in V83: alleen als de Vercel-preview aan staat (§7) |

Genomen op 2026-12-21, bij de refinement van de puzzel van de dag (story F6).

| # | Vraag | Besluit |
|---|---|---|
| V76 | Hoe komt de puzzel van de dag op de statische site, en hoe ziet de startpagina eruit? | **Elke build maakt 30 dagen vooruit, de browser kiest en toont het bord direct op `/`**: elke build, productie en preview, maakt de puzzels van de Amsterdamse datum van het buildmoment en de 29 dagen erna met `generate(seed, "makkelijk")` en zet ze zonder oplossing als gegevens op de startpagina. De browser kiest de Amsterdamse datum volgens de klok van het apparaat en toont die puzzel als speelscherm op de startpagina, ook op de preview, zonder de knoppen van de preview. Boven de kop staat de sitenaam "Daily Murdoku" als gewone tekstregel; de kop is "Puzzel van 21 december 2026" (zonder weekdag) en de documenttitel "Puzzel van 21 december 2026 · Daily Murdoku". Valt de datum buiten het venster, dan zijn kop en documenttitel "Daily Murdoku" en staat er "Er is nog geen puzzel voor vandaag."; zonder JavaScript staat er "Zet JavaScript aan om de puzzel te spelen.", met kop en documenttitel "Daily Murdoku". Een datum zonder goedgekeurde puzzel, of met een clue zonder zin, laat de build falen; productie blijft dan op de vorige deploy. Latere puzzels staan dus al op de site, zonder oplossing. Er is geen pagina per datum. Voortgang van de puzzel van de dag blijft onbeperkt bewaard. Een generatorwijziging mag de puzzel van vandaag en latere dagen veranderen. Geen archief, geen bevroren puzzels en geen geplande run in v1. Het deel over de geplande run is herzien in V80 (UI-DAILY, UI-HEAD, UI-INDEX, UI-PREVIEW, UI-SAVE, §7, §10) |

Genomen op 2026-12-22, bij de bouw van story F6b en de eerste verkenningen op `main`.

| # | Vraag | Besluit |
|---|---|---|
| V77 | Telt een geweigerde poging met een tool die de verkenner niet heeft, en hoe opent hij de puzzel van doel 2? | **Ook een geweigerde poging is een overtreding**, zodat de verkenning streng blijft; de opdracht aan de agent noemt daarom de tools die hij heeft en zegt dat scripts in de pagina draaien niet mag. **Bij doel 2 telt alleen een puzzel die met een klik op zijn link in de lijst op de startpagina is geopend**; zelf naar de URL van een puzzel navigeren laat het doel mislukken, ook naar een andere puzzel dan de opgeloste en ook vóór de klik; terug naar de startpagina mag. Het deel over een naam die geen tool is, is herzien in V81. Dit vult V75 aan (§7) |
| V78 | Wat staat er op de startpagina als er geen puzzel van vandaag is of JavaScript uit staat, en is de sitenaam een link? | **De link naar de spelregels en, op de preview, de lijst met testpuzzels blijven staan**: ook buiten het venster en zonder JavaScript linkt de startpagina naar de spelregels, en staat in een preview-build de lijst van UI-INDEX als gewone HTML op de pagina. **De sitenaam "Daily Murdoku" is gewone tekst, geen link.** Dit vult V76 aan (UI-DAILY, UI-INDEX, UI-RULES) |
| V79 | Wat doet een preview-build bij een andere fout dan een afgekeurde puzzel bij een testseed? | **De build faalt**: alleen als `generate` voor een testseed geen goedgekeurde puzzel oplevert (G-3), slaagt de build met "Geen puzzel" (V60). Elke andere fout uit `generate` bij een testseed, bijvoorbeeld door een bug in de generator, laat de preview-build falen met de seed en de foutmelding, en de build schrijft dan niets. Genomen op 2026-12-17 (story F2d) en hier vastgelegd. Dit vult V60 aan (UI-INDEX, G-3) |

Genomen op 2026-12-22, bij de refinement van story F6c.

| # | Vraag | Besluit |
|---|---|---|
| V80 | Hoe blijft de puzzel van de dag beschikbaar als er lang niet naar `main` gepusht wordt? | **Met een geplande run, elke dag om 03:17 UTC**: dezelfde pipeline als bij een push naar `main` (typecheck, tests, lint, CVE-check, pipeline-poort, property-test met rapport, preview-deploy, E2E en productie-deploy) voor de laatste commit van `main`, zonder verkenning. Zo krijgt productie elke dag een nieuwe build, met een venster vanaf die dag (UI-DAILY). Dezelfde commit geeft voor dezelfde datum dezelfde puzzel (G-1); de geplande run verandert de puzzel van vandaag en de bewaarde voortgang dus niet. V70 geldt ongewijzigd: productie wacht op de E2E-tests tegen de preview van die run en deployt alleen als de commit dan nog de laatste van `main` is; deployen een push-run en de geplande run dezelfde commit, dan is dat geen fout. De run is ook handmatig te starten en doet dan hetzelfde, maar alleen op `main`: een handmatige start op een andere branch deployt niet naar productie en maakt geen issue. Is bij de geplande of handmatige run een job rood, dan maakt de pipeline een GitHub-issue met label `bug` en de titel "Geplande run faalt op main", met de Amsterdamse datum van de start van de run, de volledige commit-sha en een link naar de run; staat er al een open issue met precies die titel, dan komt er een reactie met dezelfde gegevens in plaats van een tweede issue. De issues van V70 en V75 komen alleen bij een push. Een geannuleerde run maakt geen issue, ook niet als er al een job rood was. GitHub schakelt een geplande run in een publieke repo uit na 60 dagen zonder activiteit in de repo; daarna toont productie nog hoogstens 29 dagen een puzzel. Dat accepteren we (§10). Dit herziet het deel van V76 dat er geen geplande run is, en vult V70 en V75 aan. Aangevuld in V82: de E2E-tests van de geplande run zijn de volledige suite tegen een lokaal geserveerde preview-build en de rooktest tegen de preview-deploy. Aangevuld in V83: de geplande run deployt naar GitHub Pages, en een rode productiecontrole geeft het issue van V80 (UI-DAILY, §7, §10) |

Genomen op 2026-12-23, na de verkenning van issue #119.

| # | Vraag | Besluit |
|---|---|---|
| V81 | Is een geweigerde poging met een naam die geen tool is een overtreding? | **Alleen als de naam niet van Playwright-MCP is.** Een naam met het voorvoegsel van Playwright-MCP (`mcp__playwright__`) die Playwright-MCP in de versie van de verkenning niet aanbiedt, bijvoorbeeld de tikfout `browser_screenshot` in plaats van `browser_take_screenshot`, is geen tool en kan niets doen: zo'n poging is alleen een opmerking in het rapport, geen overtreding, en het doel kan gehaald worden. Elke andere poging met een tool die de agent niet krijgt, is een overtreding, ook als ze wordt geweigerd: een tool die Playwright-MCP in die versie aanbiedt maar niet aan de agent geeft (ook een tool die alleen met een extra optie beschikbaar is), en elke naam zonder dat voorvoegsel, ook als die nergens een tool is (bijvoorbeeld `screenshot` of `Bash`). Welke tools Playwright-MCP aanbiedt, volgt uit de vastgezette versie in de pipeline. Dit herziet het deel van V77 dat elke geweigerde poging een overtreding is (§7, V75) |

Genomen op 2026-12-23, nadat Vercel de site uitzette.

| # | Vraag | Besluit |
|---|---|---|
| V82 | Hoe blijft de pipeline binnen het gratis aantal verzoeken van Vercel? | **De volledige E2E-suite draait in CI tegen een lokaal geserveerde preview-build, en tegen de echte Vercel-preview alleen een kleine rooktest.** Op 2026-12-23 zette Vercel de site uit (`DEPLOYMENT_DISABLED`): het Hobby-abonnement heeft 1 miljoen CDN-verzoeken per factuurperiode, en de pipeline gebruikte er 1,88 miljoen, vooral doordat elke run alle E2E-tests in twee viewports tegen de preview-deploy draaide. Daarom draait de volledige suite in CI, in beide viewports van UI-MOBILE (390 en 1280 CSS-pixels), tegen een preview-build van dezelfde commit in `public/`, lokaal geserveerd binnen de job; dat kost geen verzoeken bij Vercel. Tegen de preview-deploy op Vercel draait alleen een rooktest van hoogstens tien tests in één viewport (§7). De productie-deploy wacht op beide (V70). De verkenning (V75, V77, V81) blijft tegen de preview-deploy draaien, alleen bij een push naar `main`. We blijven op het Hobby-abonnement en wachten de nieuwe factuurperiode af. Dit herziet het deel van V69 dat de E2E-tests in CI tegen de preview-deploy draaien, en vult V70 en V80 aan. Herzien in V83: productie wacht alleen op de rooktest als de Vercel-preview aan staat (§7, UI-BUILD) |

Genomen op 2026-12-23, nadat Vercel het team blokkeerde.

| # | Vraag | Besluit |
|---|---|---|
| V83 | Waar staat productie, en wat draait er zolang Vercel niet beschikbaar is? | **Productie is een deploy van `main` op GitHub Pages, op https://elwin201.github.io/daily-murdoku/; de preview-deploy op Vercel staat aan of uit met een schakelaar, standaard uit.** Op 2026-12-23 blokkeerde Vercel het hele team (`402 DEPLOYMENT_DISABLED`), ook na V82. Productie is daarom een eigen productiebuild van de commit (UI-BUILD), die met de Pages-actions van GitHub naar GitHub Pages gaat. De site staat daar onder de submap `/daily-murdoku/` en verwijst daarom alleen relatief naar haar eigen bestanden (UI-BUILD). Productie wacht op typecheck, tests, lint, CVE-check, de pipeline-poort, de property-test met rapport en de volledige E2E-suite tegen een lokaal geserveerde preview-build (V82). **Schakelaar:** staat de repo-variabele `VERCEL_ENABLED` op `true` (hoofdletters maken niet uit, zoals bij een vergelijking in GitHub Actions), dan draaien de preview-deploy, de rooktest en de verkenning zoals in V75 en V82, en wacht productie ook op de rooktest. Anders draaien die drie niet; productie wacht dan niet op de rooktest, en er komt geen verkenning en geen issue van de verkenning. Zolang de Vercel-preview uit staat, is wat naar productie gaat dus niet vóór de deploy op een echte hosting getest; dat accepteren we. **Productiecontrole:** direct na elke productie-deploy die echt is uitgevoerd, draait een kleine, vaste set tests tegen productie, zonder geheim (§7). Hij draait ook als de Vercel-preview aan staat. Tussen een productie-deploy en het einde van zijn controle begint geen andere productie-deploy, zodat de controle de deploy van haar eigen commit test. De controle draait ná de deploy en kan hem dus niet tegenhouden: faalt ze, dan draait productie die commit al. De run is dan rood; bij een push maakt de pipeline één issue per commit, "Productiecontrole faalt op main: <korte sha>", met label `bug`, de volledige sha, een link naar de run en de melding dat productie deze commit al draait; bij de geplande run en een handmatige start is het het issue van V80. Productie wordt niet vanzelf teruggezet: hij blijft op die commit tot een nieuwere commit van `main` is gedeployd (een herstel of een revert, via een pull request zoals altijd). V70 blijft verder gelden: de productie-deploys lopen na elkaar, alleen de laatste commit van `main` gaat naar productie, en bij een rode volledige suite of rooktest op een push komt het issue "E2E faalt op main: <korte sha>". De geplande run (V80) deployt naar GitHub Pages. Op GitHub Pages is er geen Vercel Toolbar; de uitzondering van V71 geldt alleen op een preview-deploy van Vercel. Bewaarde voortgang op `daily-murdoku.vercel.app` gaat niet mee naar de nieuwe herkomst (UI-SAVE); dat accepteren we. **Als Vercel weer werkt**, beslissen we later of productie op GitHub Pages blijft of teruggaat naar Vercel. Tot dan blijven `vercel.json`, de geheimen van Vercel, de jobs voor de preview-deploy, de rooktest en de verkenning, en de build-instelling `VERCEL_ENV` staan. Dit herziet het deel van V70 en V82 dat productie op Vercel staat en altijd op de rooktest wacht, en vult V69, V71, V75 en V80 aan (UI-BUILD, UI-FONTS, §7, §10) |

Genomen op 2026-12-24, bij de refinement van de hint-functie.

| # | Vraag | Besluit |
|---|---|---|
| V84 | Hoe werkt een hint op het speelscherm? | **Een knop "Geef een hint" noemt de bron van de volgende denkstap, berekend in de browser.** De browser zet de denkstappen van §6.2 met `k = 2` (D-3) op de puzzel op de pagina, vanaf de beginstand (L-1); de build zet er geen stappenlog of andere extra gegevens bij. Dat is geen oplossing meegeven, want de puzzel bevat die informatie al (V38); de pagina toont nooit de plaatsing van L-7. De hint is de eerste stap van de stappenlog (L-8) die nog niet op het bord verwerkt is, en noemt alleen zijn bron: één clue, twee clues, een rij of een kolom, met vaste teksten. Een doorstreping telt als "hier staat niemand". Een foute plaatsing komt zo vanzelf boven, zonder dat de hint zegt welke; een foute doorstreping meldt de hint niet. Is elke stap verwerkt, dan is de melding "Er is geen nieuwe hint.". De hint is een vijfde melding in de statusregio: hij verdwijnt niet vanzelf na de vaste duur, wel bij een nieuwe melding of bij een stap die UI-MESSAGE noemt; een clue afvinken of de focus verplaatsen laat hem staan, en opnieuw klikken geeft dezelfde hint als nieuwe melding. Het aantal hints is onbeperkt, er is geen teller en er wordt niets bewaard (UI-SAVE blijft ongewijzigd). Om een hint vragen verandert plaatsingen, doorstrepingen, vinkjes en keuze niet. Op een vergrendeld bord doet de knop niets. Dat de hint zo één plaatsing kan bevestigen (die persoon op een cel en alle andere vrije cellen doorgestreept), is een bekend en geaccepteerd gevolg: er is geen score of ranglijst. De knop staat direct na "Wis het bord", vóór de knoppen van de preview, alleen bij `difficulty` `makkelijk`; hints bij `gemiddeld` en `moeilijk` wachten op D-4. Dit vult G-4, L-8, V72 en V73 aan (UI-HINT, UI-MESSAGE, UI-LOCK, G-4, L-8, §7, §10) |

Genomen op 2026-12-25, bij de refinement van de clue-variatie.

| # | Vraag | Besluit |
|---|---|---|
| V85 | Hoe voorkomt de generator dat een puzzel vooral clues over rijen en kolommen heeft? | **Met generatorregel G-9: hoogstens 2 clues van het type C-ROW of C-COL samen per puzzel, en minstens `N − 1` verschillende clue-typen.** Een meting op `main` (70 puzzels: de puzzels van de dag van 2026-12-25 tot en met 2027-02-22 en `preview:1` tot en met `preview:10`) liet zien dat C-ROW en C-COL, positief en ontkend, 29,3% van alle clues waren; 34 van de 70 puzzels hadden er 3 of meer, en een puzzel had 3 tot 9 verschillende clue-typen (mediaan 6), 7 puzzels maar 3 of 4. Sterke clues als C-ROW, C-COL en C-OFFSET blijven bij het kiezen en minimaliseren vaker staan dan zwakke, ontkende clues. Positief en ontkend tellen als één type, globale clues tellen mee, de moordregel R-KILL-1 niet. De grens van `N − 1` typen in plaats van een vast getal houdt `N = 4` haalbaar (R-GRID-2). Beide grenzen zijn knoppen (D-4). G-9 is een generatorregel, geen geldigheidseis: de verifier controleert hem niet, net als G-7 en G-8. Vindt de kandidaatgenerator geen keuze die aan G-9 voldoet, dan is dat een poging zonder puzzel (G-3, V54). **C-OFFSET krijgt geen regel**; een lager gewicht bij het trekken is een bouwkeuze. **V-MINIMAL blijft ongewijzigd**: er komen geen extra clues per puzzel. De totaalcijfers (aandeel C-ROW en C-COL, aantal typen) staan als tabel in het rapport van de property-test, zonder poort (§7). Door G-9 veranderen de puzzel van vandaag en de puzzels van latere dagen, en vervalt bewaarde voortgang van die dag; dat mag (V76, §10). Dit vult D-4 aan (G-9, D-4, §7) |

Genomen op 2026-12-26, bij de refinement van de graad `gemiddeld`.

| # | Vraag | Besluit |
|---|---|---|
| V86 | Wat is `gemiddeld`, en hoe komt die graad op de site? | **`Gemiddeld` is oplosbaar met denkstappen van hoogstens drie clues (`k = 3`) en niet met hoogstens twee; er komen elke dag een makkelijke en een gemiddelde puzzel, elk op een eigen pagina met een graadkiezer.** Een meting met een prototype (80 seeds, `N = 6`) liet zien dat dit goed te genereren is: elke seed gaf binnen drie pogingen een goedgekeurde puzzel, de verifier keurde geen enkele kandidaat af, G-9 bleef haalbaar, en `generate` kostte mediaan 3 s (hoogstens 22 s), ongeveer vijf keer zoveel als bij `makkelijk`. De puzzels hebben 1 tot 20 stappen met drie clues (mediaan 3); 77% van die stappen gebruikt de moordregel R-KILL-1. **Definitie** (D-4, D-6): geen andere technieken en geen minimum aantal stappen met drie clues; de verifier beoordeelt V-LOGIC, V-DIFFICULTY en V-MINIMAL ook bij `gemiddeld`, met `k = 3`, en weigert een puzzel die `k = 2` al oplost (S-4, D-5); de kandidaatgenerator levert zo'n puzzel niet op (D-6). **Publicatie** (D-1, G-3): `makkelijk` en `gemiddeld` komen door de publicatiepoort, `moeilijk` niet. **Seed** (G-2): `"daily-murdoku:gemiddeld:" + datum`; de seed van `makkelijk` blijft gelijk, dus de makkelijke puzzels en hun bewaarde voortgang veranderen niet. Dezelfde seed voor beide graden kan niet: het bord en de oplossing komen alleen uit de seed. **Site** (UI-DAILY, UI-LEVEL): de startpagina toont altijd de makkelijke puzzel van vandaag, de pagina `gemiddeld/` de gemiddelde; op beide staat een graadkiezer met de links "Makkelijk" en "Gemiddeld". Twee speelschermen op één pagina passen niet: op een breed scherm vullen bord en dossier van één puzzel al de breedte. De titel is bij beide "Puzzel van …"; de documenttitel noemt de graad (UI-HEAD). De voortgang staat apart per graad (UI-SAVE). **Hint** (UI-HINT): ook bij `gemiddeld`, met `k = 3` en een tekst voor een stap met drie clues. **Testpuzzels** (UI-PREVIEW, UI-INDEX): `"preview:gemiddeld:1"` tot en met `"preview:gemiddeld:10"`. **Tests** (§7): de pipeline-poort maakt en verifieert beide graden; de property-test draait voor `gemiddeld` met minstens 200 seeds per `N` bij een pull request en een push, en met minstens 1000 in de geplande run en bij een handmatige start; de productiecontrole kijkt ook naar de pagina van de gemiddelde puzzel. **Speeltest**: D-4 noemde speeltests; de product owner heeft besloten dat `gemiddeld` zonder aparte speeltestfase naar productie gaat zodra het af is. **Niet in deze stap** (§10): een gekozen graad onthouden, uitleg van de graden in de spelregels, en een minimum aantal stappen met drie clues. Dit vult D-1, D-4, D-5, G-2, G-3, S-4, V35, V36, V58, V59, V76 en V84 aan (D-1, D-4, D-5, D-6, G-2, G-3, S-4, V-LOGIC, V-DIFFICULTY, UI-DAILY, UI-HEAD, UI-LEVEL, UI-SAVE, UI-HINT, UI-PREVIEW, UI-INDEX, UI-RULES, §7, §10) |

Review-opmerkingen verwerkt in v1.0:
- Richtingen heten "boven / onder / links / rechts" in plaats van windrichtingen.
- "Samen met X" (anderen toegestaan) en "alleen met X" (precies met z'n tweeën) zijn aparte clues: C-WITH en C-ALONE-WITH.
- Elke persoon heeft minstens één clue (R-CLUE-0, V-CLUE-PER-PERSON). Voor het slachtoffer is dat de moordregel, en dat is zijn enige clue.
- Clues van verdachten verraden de moordenaar niet via het slachtoffer (V-CLUE-NO-REVEAL).
- Moeilijkheidsgraden zitten in het ontwerp (§6.4). In v1 alleen `makkelijk`.

---

## 9. Speelscherm

Eisen aan de pagina waarop een speler een puzzel speelt (besluit V40). Ze gaan over weergave en bediening, niet over de puzzelregels: die staan in §2 tot en met §5. Een test van een eis hieronder begint met het UI-ID dat hij bewijst, net als bij de andere ID's. Teksten tussen aanhalingstekens zijn letterlijk. Cellen staan hier als `[r, c]`, 0-gebaseerd zoals in het formaat; de speler ziet ze 1-gebaseerd (UI-COORD).

Een **vrije cel** is in §9 een cel zonder blokkerend object (R-OBJ-1) waar geen persoon staat. Ze mag een bezetbaar object hebben. Dat is iets anders dan een "lege cel" uit R-OBJ-2, die geen object heeft; §9 gebruikt "lege cel" niet.

### 9.1 Pagina
- **UI-HEAD**: De kop toont de titel, de graad in woorden ("Makkelijk", "Gemiddeld" of "Moeilijk", uit `difficulty`, D-1) en de rastergrootte ("6 × 6"). Bij een golden fixture is de titel de naam van de fixture en bij een gegenereerde testpuzzel de testseed waaruit hij is gemaakt, bijvoorbeeld "preview:3" (UI-PREVIEW, besluit V58); bij de puzzel van de dag is het "Puzzel van {d} {maand} {jjjj}" met de datum van de puzzel (G-2), in beide graden dezelfde titel; de graad staat in de kop en in de documenttitel (UI-DAILY, besluit V86): de dag zonder voorloopnul, de maand voluit met kleine letters (januari, februari, maart, april, mei, juni, juli, augustus, september, oktober, november, december) en het jaar in vier cijfers, bijvoorbeeld "Puzzel van 1 januari 2027" (UI-DAILY, besluit V76). Het formaat krijgt geen titelveld (G-5).
- **UI-BUILD**: Productie is de productie-deploy van `main` op GitHub Pages, op https://elwin201.github.io/daily-murdoku/ (besluit V83). Een preview is een preview-build. In CI wordt hij lokaal geserveerd, en de volledige E2E-suite draait ertegen. Staat de Vercel-preview aan (V83), dan is er ook een preview-deploy op Vercel van een pull request of van een commit op `main`, en daartegen draait in CI de rooktest vóór de productie-deploy (besluiten V70 en V82). Een build weet welke van de twee hij is uit de build-instelling `VERCEL_ENV`. Alleen met `VERCEL_ENV=preview` is het een preview-build: `npm run build:preview` zet die waarde, en Vercel zet hem op een preview-deploy. Zonder die waarde is het een productiebuild, ook op GitHub Actions. De gebouwde site verwijst alleen met relatieve adressen naar haar eigen pagina's, scripts, stijlen en fonts, zodat ze ook onder een submap werkt, zoals `/daily-murdoku/` op GitHub Pages.
- **UI-PREVIEW**: Testpuzzels zijn de golden fixtures (`src/fixtures/golden/`) en de puzzels die de generator in een preview-build maakt uit de **testseeds** (besluit V58). De testseeds zijn de seeds van de puzzelsnapshots van de generatortests (§7), de seeds `"preview:1"` tot en met `"preview:10"` en de seeds `"preview:gemiddeld:1"` tot en met `"preview:gemiddeld:10"` (besluit V86). Een seed die begint met `"daily-murdoku:"`, zoals elke seed van G-2, is nooit een testseed; de puzzelsnapshots van de generatortests gebruiken daarom alleen testseeds (besluit V65). Zo komt de oplossing van een echte puzzel van de dag nooit op een site, ook niet achter de Vercel-login (G-4). Een puzzel uit een testseed die begint met `"preview:gemiddeld:"` wordt gemaakt met `generate(seed, "gemiddeld")`, elke andere met `generate(seed, "makkelijk")` (G-3); zo'n puzzel is dus door de verifier en de publicatiepoort gekomen. Andere puzzels uit de repo zijn geen testpuzzels: alleen van de golden fixtures en van deze gegenereerde puzzels is bekend dat ze één oplossing hebben (V-UNIQUE) en dat hun namen in de lijsten staan (R-NAME-2). Testpuzzels staan alleen in een preview-build (UI-BUILD). Een productiebuild bevat geen testpuzzel en geen oplossing. De puzzels van de dag (UI-DAILY) zijn geen testpuzzels: ze staan in beide builds, nooit met oplossing en nooit met de knoppen "Toon oplossing (alleen preview)" of "Begin opnieuw (alleen preview)" (besluit V76). Bij elke testpuzzel, golden fixture of gegenereerd, staat een knop "Toon oplossing (alleen preview)" die alle personen op hun cel uit de oplossing zet, zoals plaatsen met UI-PLACE: een doorstreping op zo'n cel verdwijnt (G-4, besluiten V41 en V58), en een knop "Begin opnieuw (alleen preview)" (UI-RESTART).
- **UI-INDEX**: De startpagina van een preview-build toont, onder de puzzel van vandaag (UI-DAILY), een lijst met een link naar elke testpuzzel, met de titel (UI-HEAD) als linktekst: eerst de golden fixtures, op naam gesorteerd volgens de UTF-16-code-eenheden (zoals `<` in JavaScript), dan de gegenereerde testpuzzels: eerst die van de puzzelsnapshots, in de volgorde van de generatortests, dan `"preview:1"` tot en met `"preview:10"` en dan `"preview:gemiddeld:1"` tot en met `"preview:gemiddeld:10"`, in die volgorde (besluiten V59 en V86). Levert `generate` voor een testseed geen goedgekeurde puzzel op (G-3), dan slaagt de build toch: de lijst toont bij die seed de seed, "Geen puzzel" en per poging de regel-ID's van de afkeuring, of bij een poging zonder puzzel (V54) de reden van de generator, en de andere testpuzzels staan er gewoon (besluit V60). Elke andere fout uit `generate` bij een testseed laat de preview-build falen, met de seed en de foutmelding (besluit V79). De lijst staat als gewone HTML op de pagina, dus ook als de Amsterdamse datum buiten het venster valt en zonder JavaScript (UI-DAILY, besluit V78). De startpagina van een productiebuild toont geen lijst, en de pagina van de gemiddelde puzzel (UI-LEVEL) in geen enkele build.
- **UI-DAILY**: Er zijn elke dag twee puzzels van de dag: een makkelijke en een gemiddelde (besluit V86). De startpagina toont de makkelijke puzzel van vandaag en de pagina `gemiddeld/` de gemiddelde (UI-LEVEL), in een productiebuild en in een preview-build (besluit V76). Wat hieronder over "de startpagina" en "de puzzel van vandaag" staat, geldt voor beide pagina's, elk met de puzzels van haar eigen graad; de lijst met testpuzzels staat alleen op de startpagina (UI-INDEX). Elke build maakt de puzzels van de dag, in beide graden, voor een **venster** van 30 datums: de Amsterdamse datum van het moment van de build (G-2) en de 29 dagen erna, zoals de pipeline-poort (§7). Productie krijgt naast elke push naar `main` ook elke dag een nieuwe build uit de geplande run (§7, besluiten V80 en V83); zolang de geplande run elke dag draait en slaagt, begint het venster van productie bij de Amsterdamse datum van vandaag of van gisteren. Een nieuwe build van dezelfde commit verandert de puzzel van een datum niet (G-1), dus ook de bewaarde voortgang niet (UI-SAVE). Elke makkelijke puzzel komt uit `generate("daily-murdoku:" + datum, "makkelijk")` en elke gemiddelde uit `generate("daily-murdoku:gemiddeld:" + datum, "gemiddeld")` (G-2, G-3). Heeft een datum in het venster in een van beide graden geen goedgekeurde puzzel, of is voor een clue van zo'n puzzel geen zin te maken (UI-CLUE-ERROR), dan faalt de build en schrijft hij niets; productie blijft dan op de vorige deploy. De puzzels van het venster staan zonder oplossing als gegevens op de pagina van hun graad (G-4). De browser kiest de Amsterdamse datum van het moment waarop de pagina opent, volgens de klok van het apparaat (G-2), en toont de puzzel van die datum als speelscherm: de kop (UI-HEAD), het bord, het dossier en de knoppen van §9, zonder "Toon oplossing (alleen preview)" en "Begin opnieuw (alleen preview)", ook in een preview-build (UI-PREVIEW). Boven de kop staat dan de sitenaam "Daily Murdoku" als gewone tekstregel, geen kop en geen link (besluit V78); daaronder de graadkiezer (UI-LEVEL); de kop (`h1`) is de titel van de puzzel, en de documenttitel is "{titel} · {graad} · Daily Murdoku", met de graad zoals in de kop (UI-HEAD), bijvoorbeeld "Puzzel van 21 december 2026 · Makkelijk · Daily Murdoku" en "Puzzel van 21 december 2026 · Gemiddeld · Daily Murdoku" (besluit V86). Staat die Amsterdamse datum niet in het venster, dan is de kop (`h1`) "Daily Murdoku", zonder aparte regel met de sitenaam, staat er "Er is nog geen puzzel voor vandaag.", is er geen bord, geen dossier en geen knop van §9, en is de documenttitel "Daily Murdoku". Zonder JavaScript toont de startpagina "Zet JavaScript aan om de puzzel te spelen." en geen bord of dossier; kop (`h1`) en documenttitel zijn dan "Daily Murdoku", zonder aparte regel met de sitenaam. Ook buiten het venster en zonder JavaScript linkt de startpagina naar de spelregels (UI-RULES), staat de graadkiezer boven de kop (UI-LEVEL), en staat in een preview-build de lijst met testpuzzels eronder (UI-INDEX, besluiten V78 en V86). Puzzels van latere datums in het venster staan dus al op de site, zonder oplossing; dat is toegestaan. Er is geen aparte pagina per datum. De pagina wisselt niet vanzelf om middernacht: wie haar open heeft, ziet de puzzel van de nieuwe dag na herladen.
- **UI-LEVEL**: De startpagina en de pagina `gemiddeld/` hebben een **graadkiezer** (besluit V86): een navigatie (`nav`) met de toegankelijke naam "Graad" en twee links, in deze volgorde: "Makkelijk" naar de startpagina en "Gemiddeld" naar de pagina `gemiddeld/`. De link van de graad van de pagina zelf heeft `aria-current="page"` en ziet er gekozen uit, niet alleen door kleur (UI-A11Y). De graadkiezer staat boven de kop (`h1`), en onder de sitenaam als die er staat (UI-DAILY); hij staat er ook als de Amsterdamse datum buiten het venster valt en zonder JavaScript. De links zijn relatief (UI-BUILD). De startpagina toont altijd de makkelijke puzzel: de site onthoudt geen gekozen graad. De pagina's van testpuzzels en de spelregels hebben geen graadkiezer.
- **UI-FONTS**: De site host haar fonts zelf. Een pagina doet geen enkel netwerkverzoek naar een andere herkomst dan de eigen site (besluit V43). Uitzondering: op een preview-deploy van Vercel mag Vercel eigen scripts toevoegen (de Vercel Toolbar), en zijn de verzoeken die de Vercel Toolbar doet toegestaan. De site zelf doet ook daar geen verzoek naar een andere herkomst. Op productie geldt de regel zonder uitzondering (besluit V71), ook op GitHub Pages (besluit V83).
- **UI-RULES**: Elke puzzelpagina, de startpagina en de pagina van de gemiddelde puzzel linken naar een pagina met de spelregels; de startpagina en de pagina van de gemiddelde puzzel ook als er geen puzzel van vandaag is of JavaScript uit staat (UI-DAILY, besluiten V78 en V86). Die legt de plaatsingsregel (R-PLACE-1, R-PLACE-2), blokkerende objecten (R-OBJ-1), de moordenaar (R-KILL-1, R-KILL-2) en de begrippen uit §4.1 uit, waaronder "boven/onder/links/rechts" volgens V3 en "niet" volgens R-CLUE-4.

### 9.2 Plattegrond
- **UI-BOARD**: Het bord toont `N × N` cellen in leesvolgorde (R-GRID-1). Elke cel is een knop. Haar toegankelijke naam noemt de coördinaat (UI-COORD), de kamer, het object en de persoon die er staat, voor zover die er zijn.
- **UI-COORD**: Een cel heet voor de speler "Rij r, kolom c", 1-gebaseerd: cel `[3, 0]` is "Rij 4, kolom 1" (R-GRID-3, besluit V39). Dat geldt overal waar de UI een cel noemt, ook in de status van een persoon.
- **UI-AXIS**: Langs de rand van het bord staan de rijnummers (1 tot en met `N`, van boven naar beneden) en de kolomnummers (1 tot en met `N`, van links naar rechts), gelijk aan UI-COORD en T-6.
- **UI-ROOM**: Elke kamernaam staat precies één keer zichtbaar op het bord, in de eerste cel van de kamer in leesvolgorde. Elke kamer heeft een achtergrondkleur uit een vast palet van 8 kleuren: kamer `i`, 0-gebaseerd in de volgorde van `rooms`, krijgt kleur `i mod 8` (besluit V62). Aangrenzende kamers mogen dezelfde kleur hebben; de muur toont de grens (UI-WALL).
- **UI-WALL**: Tussen twee orthogonaal aangrenzende cellen staat een dikke lijn als en alleen als ze in verschillende kamers liggen (muur, §4.1). Rond het bord staat ook een dikke lijn. Tussen cellen van dezelfde kamer staat een dunne lijn, ook tussen twee cellen van één object (objecten zijn geen muur).
- **UI-ICON**: Elke cel met een object toont een icoon van zijn type; een object van meer cellen toont het icoon op elke cel. Elk type uit R-OBJ-CAT heeft een eigen icoon. De toegankelijke naam van de cel noemt de Nederlandse naam van het type (R-OBJ-CAT).
- **UI-BLOCK**: Een cel met een blokkerend object (R-OBJ-1) is gearceerd, en haar toegankelijke naam eindigt op "hier kan niemand staan". Een cel zonder object of met een bezetbaar object is niet gearceerd. Een legenda bij het bord verklaart de arcering ("Hier kan niemand staan") en de dikke lijn ("Muur tussen kamers").

### 9.3 Dossier
- **UI-DOSSIER**: Het dossier heeft een kaart per persoon, in de volgorde van `persons`. Een kaart toont het fiche (UI-CHIP), de naam, de rol in tekst ("Slachtoffer" of "Verdachte"), het geslacht in tekst ("man" of "vrouw", R-PERS-2), de status ("Nog niet geplaatst" of de cel volgens UI-COORD) en de clues van die persoon als zinnen (§4.3), in de volgorde van de puzzel.
- **UI-GLOBAL**: Globale clues staan als zinnen onder de kop "Algemeen", in de volgorde van `globalClues`, en bij geen enkele persoon (R-CLUE-7). Heeft de puzzel geen globale clues, dan is er geen kop "Algemeen".
- **UI-CHIP**: Elke persoon heeft een rond fiche, in het dossier en op het bord. Het fiche toont het kortste beginstuk van zijn naam (minstens één letter) dat geen beginstuk is van de naam van een andere persoon in dezelfde puzzel; bestaat dat niet, dan de hele naam. Zo verschillen alle fiches in een puzzel. Voorbeelden: Marieke, Maud en Milan geven "Mar", "Mau" en "Mi"; Lotte en Lucas geven "Lo" en "Lu"; een persoon met als enige een bepaalde beginletter krijgt alleen die letter. Het fiche van het slachtoffer heeft een eigen kleur; de rol staat ook in tekst op de kaart (UI-A11Y). Elk fiche heeft de volledige naam als toegankelijke naam.
- **UI-CLUE-ERROR**: Kan voor een clue geen zin worden gemaakt (T-4, T-8), dan toont de pagina geen half dossier: het bouwen van de pagina faalt met het regel-ID.

### 9.4 Spelen
- **UI-SELECT**: Een klik op een persoon in het dossier kiest die persoon (de knop is dan ingedrukt, `aria-pressed="true"`); nog een klik heft de keuze op. Er is hoogstens één persoon gekozen. Op een vergrendeld bord kiest een klik op een persoon niemand (UI-LOCK, besluit V74).
- **UI-PLACE**: Is een persoon gekozen, dan zet een klik op een cel zonder blokkerend object hem daar, ook als hij al ergens anders stond (verplaatsen). Staat er al een ander, dan gaat die ander van het bord (R-PLACE-3). Een doorstreping op die cel verdwijnt. Daarna is niemand gekozen. Is niemand gekozen, dan pakt een klik op een cel met een persoon die persoon op: hij gaat van het bord en is gekozen. Slepen is er niet (§10).
- **UI-BLOCKED-CLICK**: Een klik op een cel met een blokkerend object zet niemand neer en streept niets door; de pagina meldt "Op dit object kan niemand staan." (UI-MESSAGE). Een gekozen persoon blijft gekozen. Op een vergrendeld bord geeft zo'n klik geen melding (UI-LOCK, besluit V73).
- **UI-DIM**: Staat een persoon op een cel, dan is elke andere cel in zijn rij en in zijn kolom gedimd, ongeacht haar object, en noemt haar toegankelijke naam "rij of kolom bezet". Een gedimde cel met een blokkerend object blijft daarnaast gearceerd (UI-BLOCK). Voorbeeld in `landhuis-6x6`: staat Sophie op `[1, 2]`, dan is `[1, 1]`, de andere cel van haar bank, gedimd; staat Henk op `[0, 5]`, dan is de tafel op `[0, 4]` gedimd én gearceerd. De legenda verklaart het dimmen ("Rij of kolom al bezet"). Een persoon in zo'n cel zetten mag wel; de controle (UI-CHECK) keurt de plaatsing dan af.
- **UI-CROSS**: Is niemand gekozen, dan zet een klik op een vrije cel een doorstreping aan of uit, ook als de cel gedimd is. Alleen een vrije cel is door te strepen; een cel met een blokkerend object nooit (UI-BLOCKED-CLICK). In het voorbeeld bij UI-DIM is `[1, 1]` (bank, niemand erop) door te strepen en de tafel op `[0, 4]` niet. De toegankelijke naam van een doorgestreepte cel eindigt op "doorgestreept".
- **UI-TICK**: Elke clue-zin in het dossier heeft een afvinkvakje met de zin als toegankelijke naam. Een afgevinkte zin is doorgehaald.
- **UI-CLEAR**: "Wis het bord" haalt zonder bevestiging alle personen, alle doorstrepingen, de keuze en de melding weg. De vinkjes bij de clues blijven staan.
- **UI-CHECK**: "Controleer oplossing" controleert de plaatsing volgens G-4. Staan niet alle personen op het bord, dan meldt de pagina "Plaats eerst alle {telwoord(N)} personen." (T-7). Voldoet een volledige plaatsing aan R-PLACE, R-KILL en alle clues, dan meldt de pagina "Opgelost. {moordenaar} stond als enige met {slachtoffer} in {kamer}: {moordenaar} is de moordenaar.", met moordenaar en kamer uit de plaatsing (R-KILL-1, R-KILL-2) en de kamer volgens T-4. Anders meldt de pagina "Dat klopt nog niet. Loop de clues nog eens na." De melding staat in de statusregio (`role="status"`) en verdwijnt volgens UI-MESSAGE; "Opgelost. …" blijft staan zolang het bord vergrendeld is (UI-LOCK, besluit V73). Op een vergrendeld bord verandert de knop niets (UI-LOCK, besluit V74).
- **UI-MESSAGE**: Een **melding** is een tekst die de speler op de pagina ziet. Er zijn er vijf: "Op dit object kan niemand staan." (UI-BLOCKED-CLICK); "Plaats eerst alle {telwoord(N)} personen.", "Opgelost. …" en "Dat klopt nog niet. Loop de clues nog eens na." (UI-CHECK); en de hint, met een van de teksten uit de tabel van UI-HINT. Een melding staat in de statusregio (`role="status"`); daarin staat hoogstens één melding tegelijk en verder niets. Een melding verdwijnt vanzelf na een vaste duur van minstens 3 en hoogstens 10 seconden; de precieze duur is een bouwkeuze. Ze verdwijnt eerder als er een nieuwe melding komt, of bij een stap die de keuze, de plaatsingen of de doorstrepingen verandert: kiezen of de keuze opheffen (UI-SELECT), plaatsen en oppakken (UI-PLACE), doorstrepen (UI-CROSS), "Wis het bord" (UI-CLEAR), "Toon oplossing (alleen preview)" (UI-PREVIEW) en "Begin opnieuw (alleen preview)" (UI-RESTART). Een nieuwe melding staat weer de volle duur, ook als ze dezelfde tekst heeft als de vorige. De focus verplaatsen en een clue afvinken (UI-TICK) laten een melding staan. Uitzondering is "Opgelost. …": die verdwijnt niet vanzelf en door geen van de stappen hierboven, behalve "Begin opnieuw (alleen preview)"; ze blijft staan zolang het bord vergrendeld is (UI-LOCK). Ook de hint is een uitzondering: die verdwijnt niet vanzelf na de vaste duur, maar wel als er een nieuwe melding komt of bij een van de stappen hierboven (UI-HINT). Plaatsen, verplaatsen, verdringen en oppakken geven geen melding; die kondigt de pagina alleen voor een schermlezer aan (UI-ANNOUNCE) (besluiten V72, V73 en V84).
- **UI-LOCK**: Na "Opgelost" is het bord vergrendeld: plaatsen, oppakken, doorstrepen, wissen en om een hint vragen (UI-HINT, besluit V84) doen niets meer, en een klik op een cel met een blokkerend object geeft geen melding. Ook kiezen kan niet: een klik op een persoon kiest niemand, en wie gekozen was toen het bord vergrendeld raakte, is dat niet meer. "Controleer oplossing" verandert op een vergrendeld bord niets: "Opgelost. …" blijft staan zoals ze staat, zonder nieuwe melding of aankondiging (besluit V74). De melding "Opgelost. …" blijft al die tijd staan (UI-MESSAGE, besluit V73). Dat blijft zo na herladen (UI-SAVE), en na herladen toont de pagina opnieuw de melding "Opgelost. …" van UI-CHECK (besluit V64). Alleen "Begin opnieuw (alleen preview)" heft de vergrendeling op, en die knop staat alleen bij een testpuzzel (UI-RESTART).
- **UI-SAVE**: De pagina bewaart plaatsingen, doorstrepingen, vinkjes en of de puzzel is opgelost in de opslag van de browser, apart per puzzel. De keuze van een persoon wordt niet bewaard. Bewaarde gegevens die niet bij deze puzzel horen of ongeldig zijn (geen geldige gegevens, een onbekende persoon, een cel buiten het bord, een persoon op een blokkerende cel, twee personen op één cel, een doorstreping op een cel die geen vrije cel is of buiten het bord ligt, een vinkje bij een clue die de puzzel niet heeft, "opgelost" terwijl de bewaarde plaatsing niet volledig is of de controle van UI-CHECK niet haalt; besluit V63), worden genegeerd: het bord begint dan leeg. Werkt de opslag niet, dan is de puzzel gewoon speelbaar, zonder foutmelding. "Wis het bord" wist ook de bewaarde plaatsingen en doorstrepingen. Er gaat niets naar een server. Voortgang van testpuzzels en van de puzzels van de dag blijft onbeperkt bewaard (besluit V76). De makkelijke en de gemiddelde puzzel van één datum zijn twee puzzels: hun voortgang staat apart. Bewaarde voortgang van de makkelijke puzzel van de dag blijft geldig na de invoering van `gemiddeld` (besluit V86).
- **UI-RESTART**: Bij een testpuzzel (UI-PREVIEW) haalt "Begin opnieuw (alleen preview)" zonder bevestiging alle personen, doorstrepingen en vinkjes, de keuze, de melding en de vergrendeling weg, en wist de bewaarde gegevens van die puzzel (UI-SAVE). Dat werkt ook als het bord vergrendeld is (UI-LOCK). Een productiebuild heeft deze knop niet (besluit V61).
- **UI-HINT**: Bij een puzzel met `difficulty` `makkelijk` of `gemiddeld` staat in de volgorde van de knoppen direct na "Wis het bord" een knop "Geef een hint", dus vóór "Toon oplossing (alleen preview)" en "Begin opnieuw (alleen preview)" (besluiten V84 en V86). Bij `moeilijk` is er geen hint-knop; hints daar wachten op D-4. De browser berekent de hint uit de puzzel op de pagina, met de denkstappen van §6.2 en de `k` van de graad: `k = 2` bij `makkelijk` (D-3) en `k = 3` bij `gemiddeld` (D-6); de build zet er geen extra gegevens bij (G-4).
  - De **stappenlog** is de log van de solver met de `k` van de graad vanaf de beginstand (L-1, L-8). Van het resultaat van de solver gebruikt de hint alleen deze log; de plaatsing van L-7 toont de pagina nooit (G-4).
  - Een stap streept paren `(P, c)` weg: persoon `P` en cel `c`. Zo'n paar is **verwerkt op het bord** als `P` niet op `c` staat **en** minstens één van deze drie geldt: (1) `P` staat op een andere cel; (2) `c` is doorgestreept (UI-CROSS): een doorstreping telt als "hier staat niemand"; (3) een andere persoon dan `P` staat op `c`, of in de rij of de kolom van `c` (UI-DIM). Een stap is verwerkt als al zijn paren verwerkt zijn.
  - **De hint** is de eerste stap van de stappenlog die niet verwerkt is. Hij noemt alleen de bron van die stap: één, twee of drie clues, een rij of een kolom, met de tekst uit de tabel hieronder. Is elke stap verwerkt, dan is er geen nieuwe hint. Lossen de denkstappen de puzzel op (L-7) en staat een persoon op een cel die niet zijn cel in de oplossing is, dan streept een stap hem daar weg, en die stap blijft onverwerkt zolang hij daar staat; zo komt een foute plaatsing vanzelf boven, maar de hint zegt niet welke plaatsing fout is. Een doorstreping op een cel van de oplossing meldt de hint niet: geen stap streept die cel weg voor de persoon die er in de oplossing staat (L-9). Zo'n doorstreping kan wel maken dat de hint een stap overslaat. Bekend gevolg: wie één persoon op een cel zet en alle andere vrije cellen doorstreept, krijgt "Er is geen nieuwe hint." als die cel zijn cel in de oplossing is; zo is een plaatsing te bevestigen. Dat is geaccepteerd (besluit V84).
  - De hint hangt alleen af van de puzzel, de plaatsingen en de doorstrepingen. Nog een klik op de knop zonder stap ertussen geeft dezelfde hint, weer als nieuwe melding (UI-MESSAGE).
  - De hint is een melding in de statusregio (UI-MESSAGE). Hij verdwijnt niet vanzelf na de vaste duur, wel bij een nieuwe melding of bij een stap die UI-MESSAGE noemt. Een clue afvinken (UI-TICK) of de focus verplaatsen laat hem staan.
  - Om een hint vragen verandert niets aan plaatsingen, doorstrepingen, vinkjes of keuze. De hint wordt niet bewaard (UI-SAVE). Het aantal hints is onbeperkt en er is geen teller. Op een vergrendeld bord doet de knop niets (UI-LOCK).

| Hint | Melding |
|---|---|
| Stap met één clue | Hint: kijk naar de clue "{zin}" {plaats}. |
| Stap met twee clues | Hint: combineer de clue "{zin1}" {plaats1} met de clue "{zin2}" {plaats2}. |
| Stap met drie clues (alleen bij `gemiddeld`) | Hint: combineer de clue "{zin1}" {plaats1}, de clue "{zin2}" {plaats2} en de clue "{zin3}" {plaats3}. |
| Stap met rij `r` | Hint: in rij {r + 1} staat precies één persoon. |
| Stap met kolom `c` | Hint: in kolom {c + 1} staat precies één persoon. |
| Geen onverwerkte stap | Er is geen nieuwe hint. |

In deze tabel is `{zin}` de zin van de clue volgens §4.3 (T-1), precies zoals in het dossier, met de punt aan het eind. De moordregel van het slachtoffer heeft de zin "Was alleen met de moordenaar.". `{plaats}` is `bij {naam}` voor een clue van een persoon, ook van het slachtoffer, en `onder Algemeen` voor een globale clue (UI-GLOBAL). Bij twee of drie clues staan ze in de volgorde van de stap in de log. Rij- en kolomnummers zijn 1-gebaseerd (UI-COORD, UI-AXIS). Aanhalingstekens zijn het gewone teken `"` (U+0022).

### 9.5 Bediening en toegankelijkheid
- **UI-KEYS**: Alles kan met alleen het toetsenbord. Fiches en knoppen zijn met Tab te bereiken en met Enter of spatie te bedienen. Het bord is één tabstop; de pijltjestoetsen verplaatsen de focus tussen de cellen en stoppen aan de rand. Meldingen staan in de statusregio (UI-MESSAGE) en plaatsingen worden aangekondigd in een visueel verborgen live-regio (UI-ANNOUNCE); allebei zijn het live-regio's, dus een schermlezer leest ze voor.
- **UI-ANNOUNCE**: Plaatsen, verplaatsen, verdringen en oppakken (UI-PLACE) en "Toon oplossing (alleen preview)" (UI-PREVIEW) kondigt de pagina alleen aan voor een schermlezer. Dat gebeurt in een visueel verborgen live-regio (`aria-live="polite"`); dat is niet de statusregio van UI-MESSAGE (besluit V72). Visueel verborgen betekent: de regio is hoogstens 1 × 1 CSS-pixel groot en knipt haar tekst af, maar is niet verborgen voor hulptechnologie (geen `display: none`, `visibility: hidden` of `aria-hidden="true"`). De aankondiging van plaatsen en verplaatsen noemt de persoon en zijn nieuwe cel. Die van oppakken noemt de persoon en de cel waar hij stond. Beide noemen de cel volgens UI-COORD. Bij verdringen noemt de aankondiging ook de persoon die van het bord gaat. Na "Toon oplossing" zegt ze dat de oplossing op het bord staat. De precieze zinnen zijn een bouwkeuze. Een melding geven deze stappen niet (UI-MESSAGE): het dossier toont de cel al (UI-DOSSIER).
- **UI-A11Y**: Informatie staat nooit alleen in kleur: rol, blokkerende cel, gedimde cel en doorstreping staan ook in tekst of in de toegankelijke naam. Elke knop en elk vakje heeft een toegankelijke naam, en de focus is altijd zichtbaar.
- **UI-MOBILE**: Op een smal scherm (390 CSS-pixels breed) staat het bord boven het dossier, scrolt de pagina niet horizontaal en is elke cel minstens 44 × 44 CSS-pixels. Op een breed scherm (1280 CSS-pixels) staan bord en dossier naast elkaar.

---

## 10. Buiten scope v1
- Rastergroottes groter dan 6×6 (§8 V1).
- Variantregels (§8 V6), meerdere rasters per zaak, kenmerken als hoed of bril.
- Clues over ramen en deuren (de errata noemt "in front of a window", maar zonder definitie).
- De graad `moeilijk` en welke denkstappen die toestaat. Het ontwerp houdt er wel rekening mee (§6.4, besluit V86).
- Bij `gemiddeld`: een minimum aantal stappen met drie clues, of andere technieken dan de denkstappen van §6.2 (D-6, besluit V86).
- Twee speelschermen op één pagina, een gekozen graad onthouden, en uitleg van de graden op de pagina met de spelregels (UI-LEVEL, besluit V86).
- Op het speelscherm: fiches slepen, ongedaan maken en opnieuw, en de oplossing op een server controleren (besluiten V38 en V45).
- Op het speelscherm: een hulptekst zoals "Kies een vak" en een teller zoals "{n} van {N} geplaatst". Het dossier toont per persoon al de status (UI-DOSSIER, besluit V68).
- Een archief van eerdere puzzels van de dag, en een pagina per datum (besluit V76).
- Een puzzel van de dag bevriezen. Verandert de generator, dan kan een deploy de puzzel van vandaag en van latere dagen veranderen; bewaarde voortgang van die dag vervalt dan (UI-SAVE, besluit V76).
- De geplande run in leven houden als er 60 dagen geen activiteit in de repo is. GitHub schakelt hem dan uit; na nog hoogstens 29 dagen toont de startpagina "Er is nog geen puzzel voor vandaag." (UI-DAILY, besluit V80).
- Een issue van de geplande run vanzelf sluiten als een latere run slaagt (besluit V80).
- Op een pagina die openstaat om middernacht vanzelf naar de puzzel van de nieuwe dag wisselen (UI-DAILY).
- Een preview-deploy per pull request zolang de Vercel-preview uit staat. De preview is dan alleen de lokaal geserveerde preview-build in CI (besluit V83).
- Bewaarde voortgang meenemen van `daily-murdoku.vercel.app` naar https://elwin201.github.io/daily-murdoku/ (besluit V83).
- Een redirect van `daily-murdoku.vercel.app` naar de nieuwe URL. Komt later in een aparte story (besluit V83).
- Een productie-deploy vanzelf terugzetten als de productiecontrole faalt (besluit V83).
- De verkenning en de rooktest zonder preview-deploy op Vercel, bijvoorbeeld tegen een lokaal geserveerde build (besluit V83).
- Bij een hint: laten zien welke cellen wegvallen, een persoon voor de speler plaatsen, of de clue in het dossier of de rij of kolom op het bord markeren (UI-HINT, besluit V84).
- Een teller of een maximum aantal hints (UI-HINT, besluit V84).
- Een foute doorstreping melden, of zeggen welke plaatsing fout is (UI-HINT, besluit V84).
- Hints bij `moeilijk`; die wachten op D-4 (UI-HINT, besluiten V84 en V86).
- Een grens op het aantal clues van het type C-DIR of C-OFFSET per puzzel, en meer clues per puzzel door V-MINIMAL te versoepelen (G-9, besluit V85).
