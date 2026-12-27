# Golden fixture `villa-6x6`

Een 6×6-puzzel met zes kamers, met vooral clues over kamers en over wie bij wie in de kamer was. Dit is de fixture
voor de graad `gemiddeld` (D-6): er is precies één stap met drie clues nodig, aan het eind. Het bord en de clues komen
uit een kandidaat van een prototype van de generator. De deductie, de denkstappen en de alternatieve oplossing hieronder
zijn uitgeschreven aan de hand van de stappenlog en de uitkomsten van dat prototype, en daarna stap voor stap nagelopen;
ze zijn dus niet los van de solver uitgewerkt. Cellen staan als `[r, c]`, vanaf 0 geteld (R-GRID-3). De zinnen bij de
clues zijn een leeshulp; de clue zelf staat in `villa-6x6.puzzle.json`.

## Plattegrond

`Z` = Balzaal, `E` = Eetkamer, `H` = Hal, `W` = Washok, `S` = Serre, `J` = Biljartkamer.
`s` = stoel van twee cellen, `b` = bank van twee cellen, `f` = fauteuil van twee cellen (alle drie bezetbaar),
`c` = cactus, `h` = haard (allebei blokkerend).

```
       c0  c1  c2  c3  c4  c5
  r0    Z   Z   Z   E   E   E
  r1    Hs  Hs  Zb  W   W   E
  r2    Hf  Hf  Zb  S   W   Ec
  r3    Z   Z   Z   S   S   E
  r4    Jh  Z   Z   J   S   E
  r5    J   J   J   J   J   J
```

## Personen en clues

| Persoon | Geslacht | Rol | Clues |
|---|---|---|---|
| Anna | v | slachtoffer | "Was alleen met de moordenaar." (R-KILL-1) |
| Esther | v | verdachte | 0: "Was in de Eetkamer." (C-ROOM) · 1: "Stond niet rechts van Lars." (C-DIR `rechts`, Lars, ontkend) |
| Lars | m | verdachte | 0: "Stond in de tweede rij." (C-ROW `k = 1`) |
| Noor | v | verdachte | 0: "Zat op een bank." (C-ON `sofa`) · 1: "Was niet samen met een man." (C-WITH-GENDER `m`, ontkend) |
| Sem | m | verdachte | 0: "Stond niet in een hoek van de kamer." (C-ROOM-CORNER, ontkend) |
| Thijs | m | verdachte | 0: "Was niet alleen met Esther." (C-ALONE-WITH Esther, ontkend) |

Globale clues:

| # | Clue |
|---|---|
| 0 | "Er was iemand in het Washok." (G-EMPTY-ROOM, ontkend) |

Bij R-CLUE-9: behalve Noor zijn er drie mannen (Lars, Sem en Thijs).

## Oplossing

Esther `[0, 3]`, Lars `[1, 4]`, Noor `[2, 2]`, Sem `[3, 5]`, Anna `[4, 1]`, Thijs `[5, 0]`.
**Moordenaar: Noor.**

```
       c0      c1      c2      c3      c4      c5
  r0    .       .       .     Esther    .       .
  r1    .       .       .       .     Lars      .
  r2    .       .     Noor      .       .       c
  r3    .       .       .       .       .      Sem
  r4    h     Anna      .       .       .       .
  r5  Thijs     .       .       .       .       .
```

## Deductie

1. **Lars staat in rij 1, Noor op `[2, 2]`.** De bank ligt op `[1, 2]` en `[2, 2]`, en rij 1 is van Lars.
2. **Lars staat in het Washok, op `[1, 3]` of `[1, 4]`.** Er was iemand in het Washok: op `[1, 3]`, `[1, 4]` of
   `[2, 4]`. Rij 2 is van Noor, dus het is iemand in rij 1: Lars.
3. **Esther staat op `[0, 3]`, Lars op `[1, 4]`.** Esther stond niet rechts van Lars, dus links van hem (R-CLUE-4): in
   kolom 3 of verder naar links. De Eetkamer heeft daar alleen `[0, 3]`. Lars staat dan in kolom 4.
4. **Voor Anna, Sem en Thijs zijn de rijen 3, 4 en 5 en de kolommen 0, 1 en 5 over.** Vrij zijn `[3, 0]`, `[3, 1]` en
   `[4, 1]` (Balzaal), `[3, 5]` en `[4, 5]` (Eetkamer) en `[5, 0]`, `[5, 1]` en `[5, 5]` (Biljartkamer). Op `[4, 0]`
   staat de haard.
5. **Sem staat op `[3, 5]` of `[5, 1]`.** Noor was niet samen met een man, dus Sem en Thijs staan niet in de Balzaal.
   Sem staat niet in een hoek. `[4, 5]`, `[5, 0]` en `[5, 5]` zijn hoeken; `[3, 5]` (alleen links een muur en rechts de
   rand) en `[5, 1]` (alleen boven een muur en onder de rand) niet.
6. **Anna staat niet in rij 5.** Van de Biljartkamer zijn alleen cellen in rij 5 over, dus ze zou er alleen zijn
   (R-KILL-1).
7. **Sem staat op `[3, 5]`.** Stel dat Sem op `[5, 1]` staat. Dan zijn voor Anna en Thijs de rijen 3 en 4 en de kolommen
   0 en 5 over. In rij 4 kan alleen `[4, 5]`, want op `[4, 0]` staat de haard; in rij 3 blijft `[3, 0]` over. Thijs staat
   niet in de Balzaal, dus hij staat op `[4, 5]`, alleen met Esther in de Eetkamer. Dat mag niet.
8. **Anna staat op `[4, 1]`, Thijs op `[5, 0]`.** Over zijn de rijen 4 en 5 en de kolommen 0 en 1. In rij 4 kan alleen
   `[4, 1]`; Thijs staat niet in de Balzaal, dus daar staat Anna.
9. **Noor is de moordenaar.** In de Balzaal staan precies Anna en Noor (R-KILL-1, R-KILL-2).

Elke stap was gedwongen, dus de oplossing is uniek.

## Denkstappen (k = 3)

Dit zijn de denkstappen van spec §6.2 waarmee de verifier V-LOGIC en V-DIFFICULTY beoordeelt (S-4). Bij elke stap
staan de gebruikte clues (hoogstens drie, D-6), of de ene rij of kolom die hij gebruikt. In een stap met clues geldt
R-PLACE alleen tussen de personen die de gekozen clues noemen.

1. **Clue 0 van Esther** ("in de Eetkamer"). Esther: `[0, 3]`, `[0, 4]`, `[0, 5]`, `[1, 5]`, `[3, 5]` of `[4, 5]`.
2. **Clue 1 van Esther** ("niet rechts van Lars"). De clue noemt Esther en Lars, dus Esther staat links van Lars. Esther
   staat minstens in kolom 3, dus Lars in kolom 4 of 5 en Esther in kolom 3 of 4: `[0, 3]` of `[0, 4]`.
3. **Rij 0.** Alle cellen van Esther liggen in rij 0, dus rij 0 valt af voor alle anderen.
4. **Clue 0 van Lars** ("in de tweede rij"). Lars: `[1, 4]` of `[1, 5]`.
5. **Rij 1.** Alle cellen van Lars liggen in rij 1, dus rij 1 valt af voor alle anderen.
6. **Clue 0 van Noor** ("op een bank"). Noor: `[2, 2]`.
7. **Rij 2** en **kolom 2.** Noor staat daar, dus die rij en kolom vallen af voor alle anderen.
8. **Clue 1 van Noor** ("niet samen met een man"). Noor staat in de Balzaal, dus `[3, 0]`, `[3, 1]` en `[4, 1]` vallen af
   voor Sem en Thijs.
9. **Clue 0 van Sem** ("niet in een hoek"). Sem: `[3, 5]`, `[5, 1]`, `[5, 3]` of `[5, 4]`.
10. **Globale clue 0** ("iemand in het Washok"). Alleen Lars kan nog in het Washok staan, dus Lars: `[1, 4]`.
11. **Kolom 4.** Lars staat daar, dus Esther: `[0, 3]`, en `[5, 4]` valt af voor Sem.
12. **Kolom 3.** Esther staat daar, dus Sem: `[3, 5]` of `[5, 1]`. Voor Anna zijn `[3, 0]`, `[3, 1]`, `[3, 5]`, `[4, 1]`,
    `[4, 5]`, `[5, 0]`, `[5, 1]` en `[5, 5]` over, voor Thijs `[3, 5]`, `[4, 5]`, `[5, 0]`, `[5, 1]` en `[5, 5]`.
13. **De moordregel en clue 0 van Sem**, samen. De clues noemen Anna en Sem. Op `[3, 1]` staat Anna in de rij van
    `[3, 5]` en de kolom van `[5, 1]`, en op `[5, 5]` in de kolom van `[3, 5]` en de rij van `[5, 1]`: allebei vallen af
    voor Anna.
14. **De moordregel en clue 0 van Thijs** ("niet alleen met Esther"), samen. De clues noemen Anna, Thijs en Esther.
    Staat Anna in rij 5, dan staat Thijs op `[3, 5]` of `[4, 5]`, bij Esther. Daar moet dan nog iemand bij, en dat kan
    alleen Sem zijn. Maar dan staat Anna alleen in de Biljartkamer. Dus `[5, 0]` en `[5, 1]` vallen af voor Anna.
15. **Clue 0 van Sem en clue 0 van Thijs**, samen. De clues noemen Sem, Thijs en Esther. Op `[5, 5]` staat Thijs in de
    kolom van `[3, 5]` en de rij van `[5, 1]`, dus `[5, 5]` valt af voor Thijs.

Daarna streept geen rij, geen kolom en geen keuze van één of twee clues nog iets weg. Als `makkelijk` (`k = 2`) loopt
de puzzel dus hier vast (D-5). De mogelijke cellen zijn dan:

| Persoon | Mogelijke cellen |
|---|---|
| Anna | `[3, 0]` `[3, 5]` `[4, 1]` `[4, 5]` |
| Esther | `[0, 3]` |
| Lars | `[1, 4]` |
| Noor | `[2, 2]` |
| Sem | `[3, 5]` `[5, 1]` |
| Thijs | `[3, 5]` `[4, 5]` `[5, 0]` `[5, 1]` |

De test in `src/verifier/golden.test.ts` vergelijkt deze tabel met de uitkomst van de verifier.

16. **De moordregel, clue 0 van Sem en clue 0 van Thijs**, samen: de stap met drie clues. De clues noemen Anna, Sem,
    Thijs en Esther, dus die staan in verschillende rijen en kolommen.
    - Stel dat Sem op `[5, 1]` staat. Dan staat Thijs niet in rij 5, dus op `[3, 5]` of `[4, 5]`, bij Esther in de
      Eetkamer. Hij was niet alleen met haar, dus Anna staat er ook. Maar in de Eetkamer kan Anna alleen nog in kolom 5
      staan, de kolom van Thijs. Dus Sem staat op `[3, 5]`.
    - Thijs en Anna staan dan niet in rij 3 of kolom 5. Voor Anna blijft `[4, 1]` over, en voor Thijs `[5, 0]`: op
      `[5, 1]` staat hij in de kolom van Anna.

Elk tweetal van deze drie clues mist iets. Zonder de moordregel is Anna geen genoemde persoon en mag ze in de kolom van
Thijs staan. Zonder de clue van Sem is Sem dat niet, en mag hij in de rij of de kolom van Anna of Thijs staan. Zonder de
clue van Thijs mag Thijs alleen met Esther zijn.

## Nodige clue

**Clue 1 van Noor: "Was niet samen met een man."** Zonder die clue blijven de stappen 1 tot en met 4 en stap 6 van de
deductie staan. In stap 5 mogen Sem en Thijs dan ook in de Balzaal staan. Voor Sem komt `[3, 1]` erbij (`[3, 0]` en
`[4, 1]` zijn hoeken). Staat Sem daar, dan zijn de rijen 4 en 5 en de kolommen 0 en 5 over. In rij 4 kan alleen `[4, 5]`,
en Anna staat niet in rij 5. Dus Anna staat op `[4, 5]`, alleen met Esther, en Thijs op `[5, 0]`.

Alternatieve oplossing: Esther `[0, 3]`, Lars `[1, 4]`, Noor `[2, 2]`, Sem `[3, 1]`, Anna `[4, 5]`, Thijs `[5, 0]`.
Moordenaar: Esther.

```
       c0      c1      c2      c3      c4      c5
  r0    .       .       .     Esther    .       .
  r1    .       .       .       .     Lars      .
  r2    .       .     Noor      .       .       c
  r3    .      Sem      .       .       .       .
  r4    h       .       .       .       .     Anna
  r5  Thijs     .       .       .       .       .
```

Controle van de overgebleven clues: Esther staat in de Eetkamer en links van Lars; Lars staat in de tweede rij, in het
Washok; Noor zit op de bank; Sem staat niet in een hoek; Thijs staat in de Biljartkamer, niet bij Esther; Anna is alleen
met Esther in de Eetkamer. In de puzzel zelf keurt alleen clue 1 van Noor deze plaatsing af: Sem staat bij haar in de
Balzaal.

Er is nog een derde oplossing zonder deze clue: dezelfde, met Thijs op `[3, 0]` en Sem op `[5, 1]`.

## Omgedraaide clue

**Clue 0 van Lars** wordt "Stond niet in de tweede rij." De bekende oplossing schendt die clue. Bij het narekenen met de
verifier heeft de puzzel dan meer dan één oplossing.
